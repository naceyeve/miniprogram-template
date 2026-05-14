// 类别与历史记录同步模块
// 设计思路：
// - 本地存储是"事实来源"（离线可用）
// - 所有写操作先落本地，再写入"待同步队列"
// - 同步流程：syncNow() = pushQueue() + pullChanges()
// - 冲突策略：Last-Write-Wins（按 clientUpdatedAt 比较；服务端用 LWW 合并）

const CLOUD_FN = "quickstartFunctions";

// ====== Storage Keys ======
const SK_OPENID = "user_openid";
const SK_LAST_SYNC = "sync_last_at"; // 服务端时间（毫秒）
const SK_QUEUE = "sync_queue";
const SK_CATEGORIES = "local_categories"; // [{ id, name, deleted, clientUpdatedAt }]
const SK_RECORDS = "local_records"; // 全量历史 [{ id, ts, time, amount, expr, category, deleted, clientUpdatedAt }]
const SK_CATEGORIES_LEGACY = "categories"; // 老 key，迁移用
const SK_RECORDS_LEGACY = "keep_records"; // 老 key，迁移用

// ====== Utils ======
function safeGet(key, fallback) {
  try {
    const v = wx.getStorageSync(key);
    return v == null || v === "" ? fallback : v;
  } catch (e) {
    return fallback;
  }
}

function safeSet(key, value) {
  try {
    wx.setStorageSync(key, value);
  } catch (e) {
    // ignore
  }
}

function uid() {
  return `${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function isOnline() {
  return new Promise((resolve) => {
    try {
      wx.getNetworkType({
        success: (r) => resolve(!!r && r.networkType && r.networkType !== "none"),
        fail: () => resolve(false),
      });
    } catch (e) {
      resolve(false);
    }
  });
}

// ====== 本地数据迁移：老 key -> 新 key ======
function migrateLegacy() {
  try {
    if (!safeGet(SK_CATEGORIES, null)) {
      const old = safeGet(SK_CATEGORIES_LEGACY, null);
      if (Array.isArray(old) && old.length) {
        const now = Date.now();
        safeSet(
          SK_CATEGORIES,
          old.map((c) => ({
            id: c.id,
            name: c.name,
            deleted: false,
            clientUpdatedAt: now,
          }))
        );
      }
    }
    if (!safeGet(SK_RECORDS, null)) {
      const old = safeGet(SK_RECORDS_LEGACY, null);
      if (Array.isArray(old) && old.length) {
        const now = Date.now();
        safeSet(
          SK_RECORDS,
          old.map((r) => ({
            id: r.id,
            ts: r.ts,
            time: r.time,
            amount: r.amount,
            expr: r.expr,
            category: r.category,
            deleted: false,
            clientUpdatedAt: now,
          }))
        );
      }
    }
  } catch (e) {
    // ignore
  }
}

// ====== 本地集合读写 ======
function getLocalCategories() {
  const v = safeGet(SK_CATEGORIES, []);
  return Array.isArray(v) ? v : [];
}
function setLocalCategories(arr) {
  safeSet(SK_CATEGORIES, Array.isArray(arr) ? arr : []);
}
function getLocalRecords() {
  const v = safeGet(SK_RECORDS, []);
  return Array.isArray(v) ? v : [];
}
function setLocalRecords(arr) {
  safeSet(SK_RECORDS, Array.isArray(arr) ? arr : []);
}

// ====== 队列 ======
function getQueue() {
  const v = safeGet(SK_QUEUE, []);
  return Array.isArray(v) ? v : [];
}
function setQueue(arr) {
  safeSet(SK_QUEUE, Array.isArray(arr) ? arr : []);
}

/**
 * 入队一个操作。同实体多次操作只保留最后一次（按 (type 主体, entityId) 合并）。
 * op: { type: 'upsertCategory'|'deleteCategory'|'upsertRecord'|'deleteRecord', data: {...} }
 */
function enqueueOp(op) {
  if (!op || !op.type || !op.data) return;
  const entityKey =
    op.type.indexOf("Category") >= 0 ? `cat:${op.data.id}` : `rec:${op.data.id}`;

  const queue = getQueue();
  // 去掉已存在的同实体操作
  const dedup = queue.filter((x) => x._entityKey !== entityKey);
  dedup.push({
    opId: uid(),
    type: op.type,
    data: { ...op.data, clientUpdatedAt: op.data.clientUpdatedAt || Date.now() },
    _entityKey: entityKey,
    enqueuedAt: Date.now(),
  });
  setQueue(dedup);
}

// ====== 登录 ======
let _loginPromise = null;
function ensureLogin() {
  const cached = safeGet(SK_OPENID, "");
  if (cached) return Promise.resolve(cached);
  if (_loginPromise) return _loginPromise;
  _loginPromise = new Promise((resolve) => {
    wx.cloud.callFunction({
      name: CLOUD_FN,
      data: { type: "login" },
      success: (res) => {
        const openid = res && res.result && res.result.openid;
        if (openid) safeSet(SK_OPENID, openid);
        resolve(openid || "");
      },
      fail: () => resolve(""),
    });
  }).then((v) => {
    _loginPromise = null;
    return v;
  });
  return _loginPromise;
}

// ====== Push ======
async function pushQueue() {
  const queue = getQueue();
  if (!queue.length) return { pushed: 0 };

  const openid = await ensureLogin();
  if (!openid) return { pushed: 0, skipped: "no openid" };

  // 按批推送，每批最多 50 条，避免单次包过大
  const batchSize = 50;
  let pushed = 0;
  for (let i = 0; i < queue.length; i += batchSize) {
    const batch = queue.slice(i, i + batchSize).map((x) => ({
      opId: x.opId,
      type: x.type,
      data: x.data,
    }));
    const res = await new Promise((resolve) => {
      wx.cloud.callFunction({
        name: CLOUD_FN,
        data: { type: "syncPush", ops: batch },
        success: (r) => resolve(r && r.result),
        fail: (err) => resolve({ success: false, errMsg: String(err && err.errMsg || err) }),
      });
    });
    if (!res || !res.success) {
      // 整批失败，停止本次推送，等下次重试
      break;
    }
    const okIds = new Set(
      (res.results || []).filter((r) => r && r.success).map((r) => r.opId)
    );
    // 把已成功的 opId 从队列中移除
    const remaining = getQueue().filter((x) => !okIds.has(x.opId));
    setQueue(remaining);
    pushed += okIds.size;
  }
  return { pushed };
}

// ====== Pull ======
async function pullChanges() {
  const openid = await ensureLogin();
  if (!openid) return { pulled: 0, skipped: "no openid" };

  const since = Number(safeGet(SK_LAST_SYNC, 0)) || 0;
  const res = await new Promise((resolve) => {
    wx.cloud.callFunction({
      name: CLOUD_FN,
      data: { type: "syncPull", since },
      success: (r) => resolve(r && r.result),
      fail: (err) => resolve({ success: false, errMsg: String(err && err.errMsg || err) }),
    });
  });

  if (!res || !res.success) return { pulled: 0, error: res && res.errMsg };

  const localCats = getLocalCategories();
  const localRecs = getLocalRecords();

  const mergedCats = mergeByLww(
    localCats,
    (res.categories || []).map((d) => ({
      id: d.categoryId,
      name: d.name || "",
      deleted: !!d.deleted,
      clientUpdatedAt: Number(d.clientUpdatedAt) || Number(d.updatedAt) || 0,
    }))
  );
  const mergedRecs = mergeByLww(
    localRecs,
    (res.records || []).map((d) => ({
      id: d.recordId,
      ts: Number(d.ts) || 0,
      time: String(d.time || ""),
      amount: Number(d.amount) || 0,
      expr: String(d.expr || ""),
      category: String(d.category || ""),
      deleted: !!d.deleted,
      clientUpdatedAt: Number(d.clientUpdatedAt) || Number(d.updatedAt) || 0,
    }))
  );

  setLocalCategories(mergedCats);
  setLocalRecords(mergedRecs);

  if (res.serverNow) safeSet(SK_LAST_SYNC, Number(res.serverNow));

  return {
    pulled: (res.categories || []).length + (res.records || []).length,
  };
}

// 合并：以 id 为主键，clientUpdatedAt 较大者胜出；保留软删
function mergeByLww(localArr, remoteArr) {
  const map = new Map();
  for (const it of localArr) {
    if (it && it.id) map.set(it.id, it);
  }
  for (const it of remoteArr) {
    if (!it || !it.id) continue;
    const exist = map.get(it.id);
    if (!exist) {
      map.set(it.id, it);
      continue;
    }
    const a = Number(exist.clientUpdatedAt) || 0;
    const b = Number(it.clientUpdatedAt) || 0;
    if (b >= a) map.set(it.id, it);
  }
  return Array.from(map.values());
}

// ====== syncNow（节流） ======
let _syncing = false;
let _pendingSync = false;
let _lastSyncRunAt = 0;
const SYNC_MIN_INTERVAL = 1500; // 最小间隔 1.5s

async function syncNow(force) {
  const online = await isOnline();
  if (!online) return { skipped: "offline" };

  const now = Date.now();
  if (!force && now - _lastSyncRunAt < SYNC_MIN_INTERVAL) {
    _pendingSync = true;
    return { skipped: "throttle" };
  }
  if (_syncing) {
    _pendingSync = true;
    return { skipped: "syncing" };
  }
  _syncing = true;
  _lastSyncRunAt = now;
  try {
    await pushQueue();
    await pullChanges();
  } catch (e) {
    // ignore，等下次触发
  } finally {
    _syncing = false;
    if (_pendingSync) {
      _pendingSync = false;
      setTimeout(() => syncNow(false), SYNC_MIN_INTERVAL);
    }
  }
  return { ok: true };
}

// ====== 业务 API：类别 ======
function listCategories(includeDeleted) {
  const arr = getLocalCategories();
  return includeDeleted ? arr : arr.filter((c) => !c.deleted);
}

function upsertCategory(category) {
  if (!category || !category.id || !category.name) return;
  const now = Date.now();
  const next = { id: category.id, name: category.name, deleted: false, clientUpdatedAt: now };
  const arr = getLocalCategories();
  const idx = arr.findIndex((c) => c.id === next.id);
  if (idx >= 0) arr[idx] = { ...arr[idx], ...next };
  else arr.push(next);
  setLocalCategories(arr);
  enqueueOp({
    type: "upsertCategory",
    data: { id: next.id, name: next.name, clientUpdatedAt: now },
  });
  syncNow(false);
}

function deleteCategory(id) {
  if (!id) return;
  const now = Date.now();
  const arr = getLocalCategories();
  const idx = arr.findIndex((c) => c.id === id);
  if (idx >= 0) {
    arr[idx] = { ...arr[idx], deleted: true, clientUpdatedAt: now };
    setLocalCategories(arr);
  }
  enqueueOp({
    type: "deleteCategory",
    data: { id, clientUpdatedAt: now },
  });
  syncNow(false);
}

// 全量替换类别（用于类别页面整体保存场景），自动 diff 出 upsert/delete
function replaceCategories(nextList) {
  const list = Array.isArray(nextList) ? nextList : [];
  const now = Date.now();
  const old = getLocalCategories();
  const oldMap = new Map(old.map((c) => [c.id, c]));
  const nextMap = new Map(list.map((c) => [c.id, c]));

  const merged = [];
  for (const n of list) {
    const o = oldMap.get(n.id);
    if (!o || o.deleted || o.name !== n.name) {
      merged.push({ id: n.id, name: n.name, deleted: false, clientUpdatedAt: now });
      enqueueOp({
        type: "upsertCategory",
        data: { id: n.id, name: n.name, clientUpdatedAt: now },
      });
    } else {
      merged.push(o);
    }
  }
  for (const o of old) {
    if (!nextMap.has(o.id) && !o.deleted) {
      merged.push({ ...o, deleted: true, clientUpdatedAt: now });
      enqueueOp({
        type: "deleteCategory",
        data: { id: o.id, clientUpdatedAt: now },
      });
    } else if (!nextMap.has(o.id)) {
      merged.push(o);
    }
  }
  setLocalCategories(merged);
  syncNow(false);
}

// ====== 业务 API：记录 ======
function listRecords(options) {
  const opt = options || {};
  const arr = getLocalRecords().filter((r) => opt.includeDeleted || !r.deleted);
  arr.sort((a, b) => Number(b?.ts || 0) - Number(a?.ts || 0));
  if (typeof opt.limit === "number" && opt.limit > 0) return arr.slice(0, opt.limit);
  return arr;
}

function upsertRecord(record) {
  if (!record || !record.id) return;
  const now = Date.now();
  const next = {
    id: record.id,
    ts: Number(record.ts) || now,
    time: String(record.time || ""),
    amount: Number(record.amount) || 0,
    expr: String(record.expr || ""),
    category: String(record.category || ""),
    deleted: false,
    clientUpdatedAt: now,
  };
  const arr = getLocalRecords();
  const idx = arr.findIndex((r) => r.id === next.id);
  if (idx >= 0) arr[idx] = { ...arr[idx], ...next };
  else arr.push(next);
  setLocalRecords(arr);
  enqueueOp({
    type: "upsertRecord",
    data: { ...next, clientUpdatedAt: now },
  });
  syncNow(false);
}

function deleteRecord(id) {
  if (!id) return;
  const now = Date.now();
  const arr = getLocalRecords();
  const idx = arr.findIndex((r) => r.id === id);
  if (idx >= 0) {
    arr[idx] = { ...arr[idx], deleted: true, clientUpdatedAt: now };
    setLocalRecords(arr);
  }
  enqueueOp({
    type: "deleteRecord",
    data: { id, clientUpdatedAt: now },
  });
  syncNow(false);
}

// ====== 网络监听 ======
function bindNetworkListener() {
  try {
    wx.onNetworkStatusChange((res) => {
      if (res && res.isConnected) syncNow(false);
    });
  } catch (e) {
    // ignore
  }
}

module.exports = {
  // 初始化
  migrateLegacy,
  ensureLogin,
  bindNetworkListener,

  // 同步
  syncNow,
  pushQueue,
  pullChanges,

  // 类别
  listCategories,
  upsertCategory,
  deleteCategory,
  replaceCategories,

  // 记录
  listRecords,
  upsertRecord,
  deleteRecord,
};

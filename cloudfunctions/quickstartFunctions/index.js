const cloud = require("wx-server-sdk");
cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
});

const db = cloud.database();
const _ = db.command;

const COLLECTION_CATEGORIES = "user_categories";
const COLLECTION_RECORDS = "user_records";
const COLLECTION_FEEDBACK = "user_feedback";

const ensureCollection = async (name) => {
  try {
    await db.createCollection(name);
  } catch (e) {
    // 已存在或并发创建，忽略
  }
};

// 获取openid
const getOpenId = async () => {
  // 获取基础信息
  const wxContext = cloud.getWXContext();
  return {
    openid: wxContext.OPENID,
    appid: wxContext.APPID,
    unionid: wxContext.UNIONID,
  };
};

// 登录：返回 openid，并确保两个业务集合存在
const login = async () => {
  const wxContext = cloud.getWXContext();
  await ensureCollection(COLLECTION_CATEGORIES);
  await ensureCollection(COLLECTION_RECORDS);
  return {
    success: true,
    openid: wxContext.OPENID,
    appid: wxContext.APPID,
    unionid: wxContext.UNIONID,
  };
};

// 工具：把 Date/可解析字符串转为毫秒时间戳，无法解析则返回 0
const toMillis = (v) => {
  if (!v) return 0;
  if (typeof v === "number") return v;
  if (v instanceof Date) return v.getTime();
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : 0;
};

// 软删：若存在只更新 deleted/时间戳，不覆盖其它字段；若不存在则创建占位文档
const softDeleteOne = async ({ collection, openid, keyField, keyValue, clientUpdatedAt, createPayload }) => {
  const coll = db.collection(collection);
  const found = await coll
    .where({ openid, [keyField]: keyValue })
    .limit(1)
    .get();
  const now = Date.now();
  const cMs = toMillis(clientUpdatedAt) || now;

  if (!found.data || !found.data.length) {
    await coll.add({
      data: {
        openid,
        [keyField]: keyValue,
        ...(createPayload || {}),
        deleted: true,
        createdAt: db.serverDate(),
        updatedAt: db.serverDate(),
        clientUpdatedAt: cMs,
      },
    });
    return { action: "insert" };
  }

  const doc = found.data[0];
  const serverMs = toMillis(doc.updatedAt);
  if (cMs >= serverMs) {
    await coll.doc(doc._id).update({
      data: {
        deleted: true,
        updatedAt: db.serverDate(),
        clientUpdatedAt: cMs,
      },
    });
    return { action: "update" };
  }
  return { action: "skip" };
};

// upsert：以 (openid, keyField=keyValue) 定位，按 LWW 合并
const upsertOne = async ({ collection, openid, keyField, keyValue, payload, clientUpdatedAt, deleted }) => {
  const coll = db.collection(collection);
  const found = await coll
    .where({ openid, [keyField]: keyValue })
    .limit(1)
    .get();
  const now = Date.now();
  const cMs = toMillis(clientUpdatedAt) || now;

  if (!found.data || !found.data.length) {
    await coll.add({
      data: {
        openid,
        [keyField]: keyValue,
        ...payload,
        deleted: !!deleted,
        createdAt: db.serverDate(),
        updatedAt: db.serverDate(),
        clientUpdatedAt: cMs,
      },
    });
    return { action: "insert" };
  }

  const doc = found.data[0];
  const serverMs = toMillis(doc.updatedAt);
  // LWW：客户端时间更新才覆盖；相等也覆盖以同步可能的删除标记
  if (cMs >= serverMs) {
    await coll.doc(doc._id).update({
      data: {
        ...payload,
        deleted: !!deleted,
        updatedAt: db.serverDate(),
        clientUpdatedAt: cMs,
      },
    });
    return { action: "update" };
  }
  return { action: "skip" };
};

// 推送一批操作
const syncPush = async (event) => {
  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID;
  if (!openid) return { success: false, errMsg: "missing openid" };

  const ops = Array.isArray(event.ops) ? event.ops : [];
  const results = [];

  for (const op of ops) {
    try {
      if (!op || !op.type) {
        results.push({ opId: op && op.opId, success: false, errMsg: "invalid op" });
        continue;
      }
      if (op.type === "upsertCategory" || op.type === "deleteCategory") {
        const data = op.data || {};
        const keyValue = data.categoryId || data.id;
        if (!keyValue) {
          results.push({ opId: op.opId, success: false, errMsg: "missing categoryId" });
          continue;
        }
        const isDelete = op.type === "deleteCategory" || !!data.deleted;
        const r = isDelete
          ? await softDeleteOne({
              collection: COLLECTION_CATEGORIES,
              openid,
              keyField: "categoryId",
              keyValue,
              clientUpdatedAt: data.clientUpdatedAt,
              createPayload: { name: data.name || "（已删除）" },
            })
          : await upsertOne({
              collection: COLLECTION_CATEGORIES,
              openid,
              keyField: "categoryId",
              keyValue,
              payload: { name: data.name || "" },
              clientUpdatedAt: data.clientUpdatedAt,
              deleted: false,
            });
        results.push({ opId: op.opId, success: true, action: r.action });
      } else if (op.type === "upsertRecord" || op.type === "deleteRecord") {
        const data = op.data || {};
        const keyValue = data.recordId || data.id;
        if (!keyValue) {
          results.push({ opId: op.opId, success: false, errMsg: "missing recordId" });
          continue;
        }
        const isDelete = op.type === "deleteRecord" || !!data.deleted;
        const r = isDelete
          ? await softDeleteOne({
              collection: COLLECTION_RECORDS,
              openid,
              keyField: "recordId",
              keyValue,
              clientUpdatedAt: data.clientUpdatedAt,
              createPayload: {
                ts: Number(data.ts) || 0,
                time: String(data.time || ""),
                amount: Number(data.amount) || 0,
                expr: String(data.expr || ""),
                category: String(data.category || ""),
              },
            })
          : await upsertOne({
              collection: COLLECTION_RECORDS,
              openid,
              keyField: "recordId",
              keyValue,
              payload: {
                ts: Number(data.ts) || 0,
                time: String(data.time || ""),
                amount: Number(data.amount) || 0,
                expr: String(data.expr || ""),
                category: String(data.category || ""),
              },
              clientUpdatedAt: data.clientUpdatedAt,
              deleted: false,
            });
        results.push({ opId: op.opId, success: true, action: r.action });
      } else {
        results.push({ opId: op.opId, success: false, errMsg: "unknown op type" });
      }
    } catch (e) {
      results.push({ opId: op && op.opId, success: false, errMsg: String(e && e.message || e) });
    }
  }

  return { success: true, results, serverNow: Date.now() };
};

// 增量拉取：返回 updatedAt > since 的全部数据；分页防止超限
const fetchSince = async ({ collection, openid, since, limit = 100 }) => {
  const coll = db.collection(collection);
  const sinceDate = since ? new Date(Number(since) || 0) : new Date(0);
  let all = [];
  let skip = 0;
  // 简单分页循环；每页 limit 条
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const res = await coll
      .where({ openid, updatedAt: _.gt(sinceDate) })
      .orderBy("updatedAt", "asc")
      .skip(skip)
      .limit(limit)
      .get();
    const data = res.data || [];
    all = all.concat(data);
    if (data.length < limit) break;
    skip += data.length;
    if (skip >= 5000) break; // 安全上限
  }
  return all;
};

const submitFeedback = async (event) => {
  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID;
  if (!openid) return { success: false, errMsg: "missing openid" };

  const content = String((event && event.content) || "").trim().slice(0, 2000);
  let fileIDs = Array.isArray(event && event.fileIDs) ? event.fileIDs : [];
  fileIDs = fileIDs.filter((id) => typeof id === "string" && id.indexOf("cloud://") === 0).slice(0, 9);

  if (!content && !fileIDs.length) {
    return { success: false, errMsg: "请填写描述或上传图片" };
  }

  await ensureCollection(COLLECTION_FEEDBACK);
  await db.collection(COLLECTION_FEEDBACK).add({
    data: {
      openid,
      content,
      imageFileIds: fileIDs,
      createdAt: db.serverDate(),
    },
  });

  return { success: true };
};

const syncPull = async (event) => {
  const wxContext = cloud.getWXContext();
  const openid = wxContext.OPENID;
  if (!openid) return { success: false, errMsg: "missing openid" };

  const since = Number(event && event.since) || 0;
  const [categories, records] = await Promise.all([
    fetchSince({ collection: COLLECTION_CATEGORIES, openid, since }),
    fetchSince({ collection: COLLECTION_RECORDS, openid, since }),
  ]);

  const normalize = (arr) =>
    arr.map((d) => ({
      ...d,
      updatedAt: toMillis(d.updatedAt),
      createdAt: toMillis(d.createdAt),
    }));

  return {
    success: true,
    serverNow: Date.now(),
    categories: normalize(categories),
    records: normalize(records),
  };
};

// 获取小程序二维码
const getMiniProgramCode = async () => {
  // 获取小程序二维码的buffer
  const resp = await cloud.openapi.wxacode.get({
    path: "pages/index/index",
  });
  const { buffer } = resp;
  // 将图片上传云存储空间
  const upload = await cloud.uploadFile({
    cloudPath: "code.png",
    fileContent: buffer,
  });
  return upload.fileID;
};

// 创建集合
const createCollection = async () => {
  try {
    // 创建集合
    await db.createCollection("sales");
    await db.collection("sales").add({
      // data 字段表示需新增的 JSON 数据
      data: {
        region: "华东",
        city: "上海",
        sales: 11,
      },
    });
    await db.collection("sales").add({
      // data 字段表示需新增的 JSON 数据
      data: {
        region: "华东",
        city: "南京",
        sales: 11,
      },
    });
    await db.collection("sales").add({
      // data 字段表示需新增的 JSON 数据
      data: {
        region: "华南",
        city: "广州",
        sales: 22,
      },
    });
    await db.collection("sales").add({
      // data 字段表示需新增的 JSON 数据
      data: {
        region: "华南",
        city: "深圳",
        sales: 22,
      },
    });
    return {
      success: true,
    };
  } catch (e) {
    // 这里catch到的是该collection已经存在，从业务逻辑上来说是运行成功的，所以catch返回success给前端，避免工具在前端抛出异常
    return {
      success: true,
      data: "create collection success",
    };
  }
};

// 查询数据
const selectRecord = async () => {
  // 返回数据库查询结果
  return await db.collection("sales").get();
};

// 更新数据
const updateRecord = async (event) => {
  try {
    // 遍历修改数据库信息
    for (let i = 0; i < event.data.length; i++) {
      await db
        .collection("sales")
        .where({
          _id: event.data[i]._id,
        })
        .update({
          data: {
            sales: event.data[i].sales,
          },
        });
    }
    return {
      success: true,
      data: event.data,
    };
  } catch (e) {
    return {
      success: false,
      errMsg: e,
    };
  }
};

// 新增数据
const insertRecord = async (event) => {
  try {
    const insertRecord = event.data;
    // 插入数据
    await db.collection("sales").add({
      data: {
        region: insertRecord.region,
        city: insertRecord.city,
        sales: Number(insertRecord.sales),
      },
    });
    return {
      success: true,
      data: event.data,
    };
  } catch (e) {
    return {
      success: false,
      errMsg: e,
    };
  }
};

// 删除数据
const deleteRecord = async (event) => {
  try {
    await db
      .collection("sales")
      .where({
        _id: event.data._id,
      })
      .remove();
    return {
      success: true,
    };
  } catch (e) {
    return {
      success: false,
      errMsg: e,
    };
  }
};

// const getOpenId = require('./getOpenId/index');
// const getMiniProgramCode = require('./getMiniProgramCode/index');
// const createCollection = require('./createCollection/index');
// const selectRecord = require('./selectRecord/index');
// const updateRecord = require('./updateRecord/index');
// const fetchGoodsList = require('./fetchGoodsList/index');
// const genMpQrcode = require('./genMpQrcode/index');
// 云函数入口函数
exports.main = async (event, context) => {
  switch (event.type) {
    case "getOpenId":
      return await getOpenId();
    case "getMiniProgramCode":
      return await getMiniProgramCode();
    case "createCollection":
      return await createCollection();
    case "selectRecord":
      return await selectRecord();
    case "updateRecord":
      return await updateRecord(event);
    case "insertRecord":
      return await insertRecord(event);
    case "deleteRecord":
      return await deleteRecord(event);
    case "login":
      return await login();
    case "syncPush":
      return await syncPush(event);
    case "syncPull":
      return await syncPull(event);
    case "submitFeedback":
      return await submitFeedback(event);
  }
};

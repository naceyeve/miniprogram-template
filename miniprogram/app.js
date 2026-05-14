// app.js
const sync = require("./services/sync.js");

App({
  onLaunch: function () {
    this.globalData = {
      // env 参数说明：
      // env 参数决定接下来小程序发起的云开发调用（wx.cloud.xxx）会请求到哪个云环境的资源
      // 此处请填入环境 ID, 环境 ID 可在微信开发者工具右上顶部工具栏点击云开发按钮打开获取
      env: "naceyeve-d5g6wcyj3384151bc",
    };
    if (!wx.cloud) {
      console.error("请使用 2.2.3 或以上的基础库以使用云能力");
    } else {
      wx.cloud.init({
        env: this.globalData.env,
        traceUser: true,
      });
    }

    // 同步初始化：旧 storage 迁移、登录预热、网络监听、首次同步
    try {
      sync.migrateLegacy();
      sync.bindNetworkListener();
      sync.ensureLogin().then(() => sync.syncNow(true));
    } catch (e) {
      console.error("[sync init]", e);
    }
  },

  onShow: function () {
    try {
      sync.syncNow(false);
    } catch (e) {
      // ignore
    }
  },
});

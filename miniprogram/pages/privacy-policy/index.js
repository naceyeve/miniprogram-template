const PRIVACY_TEXT = require("../../assets/privacy-text.js");

Page({
  data: {
    text: "",
  },

  onLoad() {
    // 直接显示 assets/privacy.md 对应文本（经 privacy-text.js 导出）
    this.setData({ text: String(PRIVACY_TEXT || "") });
  },
});


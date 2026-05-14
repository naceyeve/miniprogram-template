function getMiniProgramVersion() {
  try {
    const info = wx.getAccountInfoSync();
    const v = info && info.miniProgram && info.miniProgram.version;
    return v || "0.0.0";
  } catch (e) {
    return "0.0.0";
  }
}

Page({
  data: {
    version: "0.0.0",
    showAboutRow: false,
  },

  onLoad() {
    this.setData({ version: getMiniProgramVersion() });
  },

  onTapAbout() {
    wx.showToast({ title: "关于：待完善", icon: "none" });
  },

  onTapPrivacy() {
    wx.navigateTo({ url: "/pages/privacy-policy/index" });
  },

  onTapFeedback() {
    wx.navigateTo({ url: "/pages/feedback/index" });
  },
});


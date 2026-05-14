const MAX_BYTES = 5 * 1024 * 1024;
const MAX_IMAGES = 9;
const CLOUD_FN = "quickstartFunctions";

function uid() {
  return `${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

function extFromPath(p) {
  const m = String(p || "").match(/\.([a-zA-Z0-9]+)$/);
  const e = m ? m[1].toLowerCase() : "jpg";
  if (e === "jpeg") return "jpg";
  if (e === "bmp" || e === "png" || e === "jpg") return e;
  return "jpg";
}

Page({
  data: {
    content: "",
    images: [],
    maxCount: MAX_IMAGES,
    submitting: false,
  },

  onContentInput(e) {
    this.setData({ content: (e.detail && e.detail.value) || "" });
  },

  onRemoveImage(e) {
    const id = e.currentTarget.dataset.id;
    const images = (this.data.images || []).filter((x) => x.id !== id);
    this.setData({ images });
  },

  onChooseImage() {
    const remain = MAX_IMAGES - (this.data.images || []).length;
    if (remain <= 0) return;

    wx.chooseMedia({
      count: remain,
      mediaType: ["image"],
      sourceType: ["album", "camera"],
      sizeType: ["compressed"],
      success: async (res) => {
        const files = (res.tempFiles || []).slice(0, remain);
        const next = [...this.data.images];
        for (const f of files) {
          const size = Number(f.size) || 0;
          if (size > MAX_BYTES) {
            wx.showToast({ title: "单张图片需小于 5MB", icon: "none" });
            continue;
          }
          const path = f.tempFilePath;
          try {
            const info = await new Promise((resolve, reject) => {
              wx.getFileInfo({
                filePath: path,
                success: resolve,
                fail: reject,
              });
            });
            if (info.size > MAX_BYTES) {
              wx.showToast({ title: "单张图片需小于 5MB", icon: "none" });
              continue;
            }
          } catch (err) {
            // 部分基础库无 size 时 getFileInfo 兜底
          }
          next.push({ id: uid(), path });
        }
        this.setData({ images: next });
      },
    });
  },

  async onSubmit() {
    const content = String(this.data.content || "").trim();
    const images = this.data.images || [];
    if (!content && !images.length) {
      wx.showToast({ title: "请填写描述或上传图片", icon: "none" });
      return;
    }
    if (!wx.cloud) {
      wx.showToast({ title: "当前版本不支持云能力", icon: "none" });
      return;
    }

    this.setData({ submitting: true });
    try {
      const fileIDs = [];
      for (let i = 0; i < images.length; i++) {
        const item = images[i];
        const cloudPath = `feedback/${uid()}_${i}.${extFromPath(item.path)}`;
        const up = await wx.cloud.uploadFile({
          cloudPath,
          filePath: item.path,
        });
        if (up && up.fileID) fileIDs.push(up.fileID);
      }

      const call = await new Promise((resolve, reject) => {
        wx.cloud.callFunction({
          name: CLOUD_FN,
          data: {
            type: "submitFeedback",
            content,
            fileIDs,
          },
          success: resolve,
          fail: reject,
        });
      });

      const result = call.result || {};
      if (!result.success) {
        throw new Error(result.errMsg || "提交失败");
      }

      wx.showToast({ title: "已提交", icon: "success" });
      this.setData({ content: "", images: [] });
      setTimeout(() => wx.navigateBack(), 1500);
    } catch (e) {
      const msg = (e && e.errMsg) || (e && e.message) || String(e);
      wx.showToast({ title: msg.length > 20 ? "提交失败，请稍后重试" : msg, icon: "none" });
    } finally {
      this.setData({ submitting: false });
    }
  },
});

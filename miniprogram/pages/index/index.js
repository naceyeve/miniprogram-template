function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

Page({
  data: {
    drawerWidth: 0,
    drawerOffset: 0,
    dragging: false,
    _touchStartX: 0,
    _touchStartY: 0,
    _touchStartOffset: 0,
    _gestureLocked: false,
    _gestureHorizontal: false,
    _lockedClose: false,
  },

  onLoad() {
    const { windowWidth } = wx.getSystemInfoSync();
    const drawerWidth = Math.round(windowWidth * 0.7);
    this.setData({ drawerWidth });
  },

  _setDrawerOffset(offset, dragging) {
    const drawerOffset = clamp(offset, 0, this.data.drawerWidth);
    this.setData({ drawerOffset, dragging: !!dragging });
  },

  onToggleDrawer() {
    const open = this.data.drawerOffset > 0;
    this._setDrawerOffset(open ? 0 : this.data.drawerWidth, false);
  },

  onTouchStart(e) {
    if (!e.touches || !e.touches.length) return;
    const x = e.touches[0].clientX;
    const y = e.touches[0].clientY;
    this.setData({
      _touchStartX: x,
      _touchStartY: y,
      _touchStartOffset: this.data.drawerOffset,
      dragging: false,
      _gestureLocked: false,
      _gestureHorizontal: false,
      _lockedClose: false,
    });
  },

  onTouchMove(e) {
    if (!e.touches || !e.touches.length) return;
    const x = e.touches[0].clientX;
    const y = e.touches[0].clientY;
    const dx = x - this.data._touchStartX;
    const dy = y - this.data._touchStartY;

    if (!this.data._gestureLocked) {
      const adx = Math.abs(dx);
      const ady = Math.abs(dy);
      if (adx + ady < 10) return;
      const horizontal = adx > ady;
      this.setData({ _gestureLocked: true, _gestureHorizontal: horizontal, dragging: horizontal });
      if (!horizontal) return;
    }

    if (!this.data._gestureHorizontal) return;

    if (
      !this.data._lockedClose &&
      this.data._touchStartOffset >= this.data.drawerWidth &&
      dx < 0 &&
      Math.abs(dx) > this.data.drawerWidth / 3
    ) {
      this.setData({ _lockedClose: true });
      this._setDrawerOffset(0, false);
      return;
    }

    if (this.data._lockedClose) return;
    this._setDrawerOffset(this.data._touchStartOffset + dx, true);
  },

  onTouchEnd() {
    if (this.data._lockedClose) {
      this._setDrawerOffset(0, false);
      this.setData({ _gestureLocked: false, _gestureHorizontal: false, _lockedClose: false });
      return;
    }

    if (!this.data._gestureHorizontal) {
      this.setData({ dragging: false });
      return;
    }
    const threshold = this.data.drawerWidth * 0.35;
    const shouldOpen = this.data.drawerOffset > threshold;
    this._setDrawerOffset(shouldOpen ? this.data.drawerWidth : 0, false);
    this.setData({ _gestureLocked: false, _gestureHorizontal: false });
  },

  onTapCategory() {
    wx.navigateTo({ url: "/pages/category-manage/index" });
  },

  onTapDrawerSetting() {
    wx.navigateTo({ url: "/pages/setting/index" });
  },
});

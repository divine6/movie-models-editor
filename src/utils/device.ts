/** 触屏/手机设备：无法可靠预加载视频，需首帧占位 + 手动播放 */
export function isCoarsePointerDevice() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(pointer: coarse)").matches ||
    window.matchMedia("(hover: none)").matches ||
    /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
  );
}

/** 窄屏展示（含电脑端 390 竖屏模拟）：短边手机宽或宽度 ≤768 */
export function isNarrowPresentationViewport() {
  if (typeof window === "undefined") return false;
  const w = window.innerWidth || 0;
  const h = window.innerHeight || 0;
  return w <= 768 || Math.min(w, h) <= 520;
}

/** 真机触屏展示页：应用手机渲染档（降 DPR / 半分辨率 AO），避免按桌面 2x+GTAO 发热卡顿 */
export function isMobilePresentationDevice() {
  return isCoarsePointerDevice();
}

/** 媒体片段 URL，部分移动端可借此展示首帧 */
export function withVideoPosterFragment(src: string) {
  if (!src) return src;
  const base = src.split("#")[0];
  return `${base}#t=0.001`;
}

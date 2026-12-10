import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";

export const PIP_DEFAULT_WIDTH = 200;
export const PIP_MIN_WIDTH = 140;
export const PIP_MAX_WIDTH_RATIO = 0.75;

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

type PipBounds = {
  minLeft: number;
  maxLeft: number;
  minTop: number;
  maxTop: number;
};

export interface UseVideoPipOptions {
  getViewportEl: () => HTMLElement | undefined;
  getViewOnly: () => boolean;
  getIsPreviewMode: () => boolean;
  getHasVideo: () => boolean;
  /** 当前动画 id：切换时按该动画单独存储的尺寸落位 */
  getActiveAnimationId?: () => string | null | undefined;
  /** @deprecated 兼容旧调用；优先用 getActiveAnimationId */
  getActiveVideoId?: () => string | null | undefined;
  getVideoDisplayWidth: () => number;
  getVideoDisplayWidthRatio: () => number | undefined;
  getVideoDisplayLeft: () => number | undefined;
  getVideoDisplayTop: () => number | undefined;
  getVideoDisplayXRatio: () => number | undefined;
  getVideoDisplayYRatio: () => number | undefined;
  getVideoDisplayViewportWidth: () => number | undefined;
  getVideoDisplayViewportHeight: () => number | undefined;
  setVideoDisplayWidth: (width: number) => void;
  setVideoDisplayWidthRatio: (ratio: number) => void;
  setVideoDisplayPosition: (left: number, top: number) => void;
  setVideoDisplayPositionRatio: (xRatio: number, yRatio: number) => void;
  setVideoDisplayViewportSize: (width: number, height: number) => void;
}

export function useVideoPip({
  getViewportEl,
  getViewOnly,
  getIsPreviewMode,
  getHasVideo,
  getActiveAnimationId,
  getActiveVideoId,
  getVideoDisplayWidth,
  getVideoDisplayWidthRatio,
  getVideoDisplayLeft,
  getVideoDisplayTop,
  getVideoDisplayXRatio,
  getVideoDisplayYRatio,
  getVideoDisplayViewportWidth,
  getVideoDisplayViewportHeight,
  setVideoDisplayWidth,
  setVideoDisplayWidthRatio,
  setVideoDisplayPosition,
  setVideoDisplayPositionRatio,
  setVideoDisplayViewportSize
}: UseVideoPipOptions) {
  const pipGroupRef = ref<HTMLElement | null>(null);
  const pipWidth = ref(PIP_DEFAULT_WIDTH);
  const pipLeft = ref(10);
  const pipTop = ref(10);
  const pipDragging = ref(false);
  const pipResizing = ref(false);
  /** 首次按存储布局落位前隐藏，避免闪到默认角再跳过去 */
  const pipLayoutReady = ref(false);

  /** 手机/触屏：不做视频框大小适配同步，也不回写尺寸 */
  function isMobileViewport() {
    if (typeof window === "undefined") return false;
    const coarse = window.matchMedia?.("(pointer: coarse)")?.matches ?? false;
    return coarse || window.innerWidth <= 768;
  }

  /**
   * 一次动画切换内复用的视口度量缓存。
   * 旧实现每切一次动画要读 offsetHeight / getComputedStyle / clientWidth 十几次，
   * 每次都是强制同步布局（reflow），叠加 Vue 的 DOM 补丁会攒出 60–120ms 的 longtask。
   * 这里按「视口尺寸 + 布局来源 + 当前章节」做 key：同一帧内只读一次真实布局。
   * 章节 id 进 key 是因为 PIP 位置/宽度按动画单独存储，切章后必须重新按新章落位。
   */
  type PipMetrics = {
    key: string;
    frameKey: string;
    width: number;
    height: number;
    boxHeight: number;
    groupHeight: number;
    maxWidth: number;
    presentation: boolean;
    mobile: boolean;
    topbarH: number;
  };
  let metricsCache: PipMetrics | null = null;

  function readPipMetrics(viewport: HTMLElement, force = false): PipMetrics {
    const presentation = getViewOnly() || getIsPreviewMode();
    const mobile = isMobileViewport();
    // 关键：命中缓存时绝不能读 clientWidth/offsetHeight —— 那些读本身就是强制同步布局。
    // 同帧内的多次调用必须完全走内存；跨帧才重新量一次真实布局。
    const frame = Math.round(performance.now() / 16.7);
    const frameKey = `${presentation ? "p" : "e"}|${mobile ? "m" : "d"}|${frame}`;
    if (!force && metricsCache && metricsCache.frameKey === frameKey) return metricsCache;

    const width = viewport.clientWidth;
    const height = viewport.clientHeight;
    const key = `${width}x${height}|${frameKey}`;
    if (!force && metricsCache && metricsCache.key === key) return metricsCache;

    const videoH = getPipVideoHeight();
    const groupH = getPipGroupHeight();
    const boxHeight = videoH || groupH || 0;
    const maxWidth = Math.max(PIP_MIN_WIDTH, width * PIP_MAX_WIDTH_RATIO);

    // 手机展示/预览的顶栏高度同样只量一次
    let topbarH = 48;
    if (mobile) {
      const topbar = document.querySelector(".editor-topbar") as HTMLElement | null;
      if (topbar) {
        const h = topbar.getBoundingClientRect().height;
        if (Number.isFinite(h) && h > 0) topbarH = h;
      } else {
        const root = document.querySelector(".movie-editor") as HTMLElement | null;
        if (root) {
          const n = parseFloat(getComputedStyle(root).getPropertyValue("--preview-topbar-height").trim());
          if (Number.isFinite(n) && n > 0) topbarH = n;
        }
      }
    }

    metricsCache = { key, frameKey, width, height, boxHeight, groupHeight: groupH || boxHeight, maxWidth, presentation, mobile, topbarH };
    return metricsCache;
  }

  /** 视口尺寸变化（窗口/抽屉/预览切换）后必须让缓存失效 */
  function invalidatePipMetrics() {
    metricsCache = null;
  }

  const pipStyle = computed(() => {
    const style: Record<string, string> = {
      width: `${pipWidth.value}px`,
      left: `${pipLeft.value}px`,
      top: `${pipTop.value}px`
    };
    if (!pipLayoutReady.value) {
      style.opacity = "0";
      style.pointerEvents = "none";
    }
    return style;
  });

  /** 用视频画面高度算坐标，信息栏显隐不影响编辑↔预览换算 */
  function getPipVideoHeight() {
    const group = pipGroupRef.value;
    if (!group) return 0;
    const videoBox = group.querySelector(".video-pip") as HTMLElement | null;
    if (videoBox && videoBox.offsetHeight > 0) return videoBox.offsetHeight;
    return group.offsetHeight;
  }

  function getPipGroupHeight() {
    return pipGroupRef.value?.offsetHeight || 0;
  }

  function resolveStorageBoundsFromMetrics(m: PipMetrics): PipBounds {
    return {
      minLeft: 0,
      maxLeft: Math.max(0, m.width - pipWidth.value),
      minTop: 0,
      maxTop: Math.max(0, m.height - m.boxHeight)
    };
  }

  function resolveStorageBounds(viewport: HTMLElement, boxHeight: number): PipBounds {
    return resolveStorageBoundsFromMetrics(readPipMetrics(viewport));
  }

  function clampPipBounds() {
    const viewport = getViewportEl();
    if (!viewport) return;
    const m = readPipMetrics(viewport);
    pipWidth.value = clamp(pipWidth.value, PIP_MIN_WIDTH, m.maxWidth);
    // 拖拽可活动范围仍按整组高度，避免信息栏拖出屏幕
    const bounds = {
      minLeft: 0,
      maxLeft: Math.max(0, m.width - pipWidth.value),
      minTop: 0,
      maxTop: Math.max(0, m.height - m.groupHeight)
    };
    pipLeft.value = clamp(pipLeft.value, bounds.minLeft, bounds.maxLeft);
    pipTop.value = clamp(pipTop.value, bounds.minTop, bounds.maxTop);
  }

  function resolvePipWidth(viewportWidth: number, presentation: boolean) {
    if (presentation) {
      if (viewportWidth <= 480) return Math.min(240, Math.max(168, Math.round(viewportWidth * 0.5)));
      if (viewportWidth <= 768) return Math.min(240, Math.max(180, Math.round(viewportWidth * 0.42)));
      return Math.min(150, Math.max(120, Math.round(viewportWidth * 0.11)));
    }
    if (viewportWidth <= 640) return 160;
    return PIP_DEFAULT_WIDTH;
  }

  function resolveDefaultPipPositionFromMetrics(m: PipMetrics) {
    return { left: Math.max(0, m.width - pipWidth.value), top: 0 };
  }
  function resolveDefaultPipPosition(viewport: HTMLElement) {
    return resolveDefaultPipPositionFromMetrics(readPipMetrics(viewport));
  }

  /** 手机展示/预览：固定右上（避开顶栏），对齐设计标注位，不沿用桌面编辑态坐标 */
  function resolveFixedMobilePipLayoutFromMetrics(m: PipMetrics) {
    const gap = m.width <= 480 ? 16 : 20;
    const right = 16;
    const width = clamp(resolvePipWidth(m.width, true), PIP_MIN_WIDTH, m.maxWidth);
    const left = Math.max(0, m.width - width - right);
    const top = Math.max(0, Math.round(m.topbarH + gap));
    return { width, left, top };
  }
  function resolveFixedMobilePipLayout(viewport: HTMLElement) {
    return resolveFixedMobilePipLayoutFromMetrics(readPipMetrics(viewport));
  }

  /** 当前动画是否已单独设置过视频框（有则用设置，无则默认） */
  function hasStoredPipLayout() {
    const width = getVideoDisplayWidth();
    const widthRatio = getVideoDisplayWidthRatio();
    const xRatio = getVideoDisplayXRatio();
    const yRatio = getVideoDisplayYRatio();
    const left = getVideoDisplayLeft();
    const top = getVideoDisplayTop();
    if (Number.isFinite(widthRatio) && (widthRatio as number) > 0) return true;
    if (typeof width === "number" && width > 0) return true;
    if (Number.isFinite(xRatio) && Number.isFinite(yRatio)) return true;
    if (Number.isFinite(left) && Number.isFinite(top)) return true;
    return false;
  }

  /**
   * 编辑/预览视口尺寸不同：用落盘时记录的视口把像素换算到当前区域。
   * 优先 视口比例；其次 绝对像素 × (当前视口/落盘视口)；最后才用裸像素。
   */
  function resolveConvertedLayout(viewport: HTMLElement) {
    const m = readPipMetrics(viewport);
    const currentW = m.width;
    const maxWidth = m.maxWidth;
    const presentation = m.presentation;

    if (!hasStoredPipLayout()) {
      const width = clamp(resolvePipWidth(currentW, presentation), PIP_MIN_WIDTH, maxWidth);
      pipWidth.value = width;
      const fallback = resolveDefaultPipPositionFromMetrics(m);
      const bounds = resolveStorageBoundsFromMetrics(m);
      return {
        width,
        left: Math.round(clamp(fallback.left, bounds.minLeft, bounds.maxLeft)),
        top: Math.round(clamp(fallback.top, bounds.minTop, bounds.maxTop))
      };
    }

    const storedWidth = getVideoDisplayWidth();
    const storedWidthRatio = getVideoDisplayWidthRatio();
    const storedLeft = getVideoDisplayLeft();
    const storedTop = getVideoDisplayTop();
    const storedXRatio = getVideoDisplayXRatio();
    const storedYRatio = getVideoDisplayYRatio();
    const refW = getVideoDisplayViewportWidth();
    const refH = getVideoDisplayViewportHeight();

    const hasWidthRatio = Number.isFinite(storedWidthRatio) && (storedWidthRatio as number) > 0;
    const hasPosRatio = Number.isFinite(storedXRatio) && Number.isFinite(storedYRatio);
    const hasAbsPos = Number.isFinite(storedLeft) && Number.isFinite(storedTop);
    const hasRefSize =
      Number.isFinite(refW) && (refW as number) > 0 && Number.isFinite(refH) && (refH as number) > 0;

    let width: number;
    if (hasWidthRatio) {
      width = currentW * (storedWidthRatio as number);
    } else if (storedWidth > 0 && hasRefSize) {
      width = storedWidth * (currentW / (refW as number));
    } else if (storedWidth > 0) {
      width = storedWidth;
    } else {
      width = resolvePipWidth(currentW, presentation);
    }
    width = clamp(Math.round(width), PIP_MIN_WIDTH, maxWidth);

    // 先写入宽度，后续边界计算依赖 pipWidth
    pipWidth.value = width;

    const bounds = resolveStorageBoundsFromMetrics(m);
    const xSpan = Math.max(0, bounds.maxLeft - bounds.minLeft);
    const ySpan = Math.max(0, bounds.maxTop - bounds.minTop);

    let left: number;
    let top: number;

    if (hasPosRatio) {
      // 存的是相对「可放区域」的 0~1，在当前视口可放区域里还原
      left = bounds.minLeft + xSpan * clamp(storedXRatio as number, 0, 1);
      top = bounds.minTop + ySpan * clamp(storedYRatio as number, 0, 1);
    } else if (hasAbsPos && hasRefSize) {
      left = (storedLeft as number) * (currentW / (refW as number));
      top = (storedTop as number) * (m.height / (refH as number));
    } else if (hasAbsPos) {
      left = storedLeft as number;
      top = storedTop as number;
    } else {
      const fallback = resolveDefaultPipPositionFromMetrics(m);
      left = fallback.left;
      top = fallback.top;
    }

    return {
      width,
      left: Math.round(clamp(left, bounds.minLeft, bounds.maxLeft)),
      top: Math.round(clamp(top, bounds.minTop, bounds.maxTop))
    };
  }

  function placePipToRight(resetWidth = false, preferStoredPosition = false) {
    const viewport = getViewportEl();
    if (!viewport) return;
    const m = readPipMetrics(viewport);
    const presentation = m.presentation;
    const mobile = m.mobile;

    // 手机端：只用固定/默认布局，不按电脑端存储尺寸做适配同步
    if (mobile) {
      if (presentation) {
        const layout = resolveFixedMobilePipLayoutFromMetrics(m);
        pipWidth.value = layout.width;
        pipLeft.value = layout.left;
        pipTop.value = layout.top;
      } else if (!pipLayoutReady.value || resetWidth) {
        pipWidth.value = clamp(resolvePipWidth(m.width, false), PIP_MIN_WIDTH, m.maxWidth);
        const fallback = resolveDefaultPipPositionFromMetrics(m);
        pipLeft.value = fallback.left;
        pipTop.value = fallback.top;
        clampPipBounds();
      }
      pipLayoutReady.value = true;
      return;
    }

    // 电脑端：按当前动画单独存储的尺寸/比例适配；未设置则默认大小位置
    if (preferStoredPosition || resetWidth) {
      const layout = resolveConvertedLayout(viewport);
      pipWidth.value = layout.width;
      pipLeft.value = layout.left;
      pipTop.value = layout.top;
      clampPipBounds();
      pipLayoutReady.value = true;
      return;
    }

    if (resetWidth) {
      pipWidth.value = clamp(resolvePipWidth(m.width, presentation), PIP_MIN_WIDTH, m.maxWidth);
    }
    const fallback = resolveDefaultPipPositionFromMetrics(m);
    pipLeft.value = fallback.left;
    pipTop.value = fallback.top;
    clampPipBounds();
    pipLayoutReady.value = true;
  }

  function persistCurrentPipPosition() {
    // 手机端不回写尺寸，避免覆盖各场景在电脑端单独存储的视频框大小
    if (isMobileViewport()) return;
    const viewport = getViewportEl();
    const group = pipGroupRef.value;
    if (!viewport || !group) return;

    // 比例用视频画面高度，保证预览隐藏信息栏后仍能还原相对位置/大小
    const bounds = resolveStorageBounds(viewport, getPipVideoHeight() || group.offsetHeight);
    const xSpan = Math.max(0, bounds.maxLeft - bounds.minLeft);
    const ySpan = Math.max(0, bounds.maxTop - bounds.minTop);
    const widthRatio = viewport.clientWidth > 0 ? pipWidth.value / viewport.clientWidth : 0;
    const xRatio = xSpan > 0 ? (pipLeft.value - bounds.minLeft) / xSpan : 1;
    const yRatio = ySpan > 0 ? (pipTop.value - bounds.minTop) / ySpan : 0;

    setVideoDisplayWidth(Math.round(pipWidth.value));
    setVideoDisplayWidthRatio(clamp(widthRatio, 0, PIP_MAX_WIDTH_RATIO));
    setVideoDisplayPosition(Math.round(pipLeft.value), Math.round(pipTop.value));
    setVideoDisplayPositionRatio(clamp(xRatio, 0, 1), clamp(yRatio, 0, 1));
    setVideoDisplayViewportSize(viewport.clientWidth, viewport.clientHeight);
  }

  function onPipDragStart(e: MouseEvent) {
    if (getViewOnly() || getIsPreviewMode()) return;
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest(".video-pip-del, .pip-resize-handle")) return;

    const viewport = getViewportEl();
    const group = pipGroupRef.value;
    if (!viewport || !group) return;

    e.preventDefault();
    pipDragging.value = true;

    const startX = e.clientX;
    const startY = e.clientY;
    const originLeft = pipLeft.value;
    const originTop = pipTop.value;
    // 拖拽起手量一次即可，拖动过程中不再触发强制同步布局
    const dragBounds = resolveStorageBounds(viewport, group.offsetHeight);
    const maxLeft = dragBounds.maxLeft;
    const maxTop = dragBounds.maxTop;

    const onMove = (ev: MouseEvent) => {
      pipLeft.value = clamp(originLeft + ev.clientX - startX, 0, maxLeft);
      pipTop.value = clamp(originTop + ev.clientY - startY, 0, maxTop);
    };

    const onUp = () => {
      pipDragging.value = false;
      persistCurrentPipPosition();
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      document.body.style.removeProperty("user-select");
      document.body.style.removeProperty("cursor");
    };

    document.body.style.userSelect = "none";
    document.body.style.cursor = "move";
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  }

  function onPipResizeStart(e: MouseEvent) {
    if (getViewOnly() || getIsPreviewMode()) return;
    if (e.button !== 0) return;

    const viewport = getViewportEl();
    if (!viewport) return;

    e.preventDefault();
    pipResizing.value = true;

    const startX = e.clientX;
    const originLeft = pipLeft.value;
    const originWidth = pipWidth.value;
    const originRight = originLeft + originWidth;
    const maxWidth = readPipMetrics(viewport).maxWidth;

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      const newLeft = clamp(originLeft + dx, 0, originRight - PIP_MIN_WIDTH);
      const newWidth = clamp(originRight - newLeft, PIP_MIN_WIDTH, maxWidth);
      pipWidth.value = newWidth;
      pipLeft.value = originRight - newWidth;
    };

    const onUp = () => {
      pipResizing.value = false;
      persistCurrentPipPosition();
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      document.body.style.removeProperty("user-select");
      document.body.style.removeProperty("cursor");
    };

    document.body.style.userSelect = "none";
    document.body.style.cursor = "nesw-resize";
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  }

  function applyStoredLayoutSoon() {
    // 立即用现有度量落位（不动布局）；等 DOM 补丁落定后只重新量一次。
    // 旧实现三次都强制失效 → 每次切动画都要 3 轮 clientWidth/offsetHeight 同步布局。
    placePipToRight(true, true);
    nextTick(() => {
      placePipToRight(true, true);
      requestAnimationFrame(() => {
        invalidatePipMetrics();
        placePipToRight(true, true);
      });
    });
  }

  let viewportObserver: ResizeObserver | null = null;

  onMounted(() => {
    pipLayoutReady.value = false;
    applyStoredLayoutSoon();
    const viewport = getViewportEl();
    if (viewport) {
      viewportObserver = new ResizeObserver(() => {
        if (pipDragging.value || pipResizing.value) return;
        invalidatePipMetrics();
        // 视频框大小适配同步仅电脑端；手机端不随视口变化改尺寸
        if (isMobileViewport()) return;
        placePipToRight(true, true);
      });
      viewportObserver.observe(viewport);
    }
  });

  onUnmounted(() => {
    viewportObserver?.disconnect();
  });

  watch(
    () => getHasVideo(),
    value => {
      if (!value) {
        pipLayoutReady.value = false;
        return;
      }
      applyStoredLayoutSoon();
    }
  );

  watch(
    () => getIsPreviewMode(),
    () => {
      if (!getHasVideo()) return;
      pipLayoutReady.value = false;
      applyStoredLayoutSoon();
    }
  );

  watch(
    () => getViewOnly(),
    only => {
      if (!only || !getHasVideo()) return;
      pipLayoutReady.value = false;
      applyStoredLayoutSoon();
    }
  );

  // 每个动画单独存储尺寸：切换动画时按当前动画落位（有设置用设置，无则默认）
  watch(
    () => getActiveAnimationId?.() ?? getActiveVideoId?.() ?? null,
    (id, prev) => {
      if (!id || id === prev || !getHasVideo()) return;
      pipLayoutReady.value = false;
      applyStoredLayoutSoon();
    }
  );

  return {
    pipGroupRef,
    pipStyle,
    pipDragging,
    pipResizing,
    pipLayoutReady,
    placePipToRight,
    onPipDragStart,
    onPipResizeStart
  };
}

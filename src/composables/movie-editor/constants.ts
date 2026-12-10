import * as THREE from "three";

import { SCENE_GRID_DIVISIONS, SCENE_GRID_SIZE, SCENE_VIEWPORT_BG } from "@/utils/three/constants";

/** 色调映射选项（与 Three.js renderer.toneMapping 对应） */
export const TONE_MAPPING_OPTIONS = [
  { value: "NoToneMapping", label: "None" },
  { value: "LinearToneMapping", label: "Linear" },
  { value: "ReinhardToneMapping", label: "Reinhard" },
  { value: "CineonToneMapping", label: "Cineon" },
  { value: "ACESFilmicToneMapping", label: "ACES Filmic" },
  { value: "AgXToneMapping", label: "AgX" },
  { value: "NeutralToneMapping", label: "Neutral" }
] as const;

export const TONE_MAPPING_MAP: Record<string, THREE.ToneMapping> = {
  NoToneMapping: THREE.NoToneMapping,
  LinearToneMapping: THREE.LinearToneMapping,
  ReinhardToneMapping: THREE.ReinhardToneMapping,
  CineonToneMapping: THREE.CineonToneMapping,
  ACESFilmicToneMapping: THREE.ACESFilmicToneMapping,
  AgXToneMapping: THREE.AgXToneMapping,
  NeutralToneMapping: THREE.NeutralToneMapping
};

export const PLAYBACK_RATES = [1, 1.25, 1.5, 2, 0.5] as const;

export const EASING_LIST = ["linear", "easeIn", "easeOut", "easeInOut", "bounce", "elastic"] as const;

export const CURVE_LABELS: Record<string, string> = {
  linear: "线性",
  easeIn: "渐入",
  easeOut: "渐出",
  easeInOut: "渐入渐出",
  bounce: "弹跳",
  elastic: "弹性"
};

export const SCENE_SETTINGS_STORAGE_KEY = "movie-editor-scene-settings";
export const BOUND_SCENE_CODE_STORAGE_KEY = "movie-editor-bound-scene-code";

/** 后处理抗锯齿模式（编辑器走 EffectComposer，MSAA 对最终画面几乎无效） */
export type AntialiasingMode = "none" | "ssaa" | "smaa" | "fxaa";

/** 几何抗锯齿强度：balanced = AO 开启时让出 MSAA；max = 始终占用 MSAA */
export type AntialiasStrength = "balanced" | "max";

export const ANTIALIAS_STRENGTH_OPTIONS: ReadonlyArray<{
  value: AntialiasStrength;
  label: string;
  hint: string;
}> = [
  { value: "balanced", label: "均衡", hint: "AO 开启时让出 MSAA，省显存" },
  { value: "max", label: "最强", hint: "AO 开启时仍强制 MSAA，几何边缘最干净" }
];

/** 按模型集 code 隔离场景面板设置，避免多项目互相覆盖 */
export function getSceneSettingsStorageKey(modelSetCode?: string | null) {
  const code = modelSetCode?.trim();
  return code ? `${SCENE_SETTINGS_STORAGE_KEY}-${code}` : SCENE_SETTINGS_STORAGE_KEY;
}

/** 记住当前项目已绑定的服务端场景 code，刷新后走更新而不是重复创建 */
export function getBoundSceneCodeStorageKey(modelSetCode?: string | null, projectId?: string | null) {
  const ms = modelSetCode?.trim() || "_";
  const pid = projectId?.trim() || "_";
  return `${BOUND_SCENE_CODE_STORAGE_KEY}:${ms}:${pid}`;
}

export const CHAPTER_TIME_EPS = 0.05;
export const CHAPTER_END_EPS = 0.02;
/** 视频下动画节点最小时长（秒）：结束时间至少比开始时间多 1 秒 */
export const MIN_ANIMATION_NODE_DURATION = 1;
/** 新建动画节点默认时长（秒）：默认结束 = 开始 + 1，且不超过视频总时长 */
export const DEFAULT_ANIMATION_NODE_DURATION = 1;
export const SEEK_READY_TIMEOUT_MS = 4000;
export const SEEK_EVENT_TIMEOUT_MS = 280;
export const CHAPTER_CAMERA_SWITCH_EDIT_SEC = 0.15;
export const CHAPTER_CAMERA_SWITCH_PLAYBACK_SEC = 0.18;
export const CHAPTER_CAMERA_SWITCH_MIN_SEC = 0.1;
export const CHAPTER_CAMERA_SWITCH_MAX_SEC = 0.28;

export const TARGET_FPS_OPTIONS = [30, 45, 60] as const;
export type TargetFps = (typeof TARGET_FPS_OPTIONS)[number];

export function normalizeTargetFps(value: unknown): TargetFps {
  const n = Number(value);
  if (n === 30 || n === 45 || n === 60) return n;
  return 30;
}

export const DEFAULT_SCENE_SETTINGS = {
  ambIntensity: 0.4,
  matColor: "#ffffff",
  matAoInt: 1,
  aoDistanceFallOff: 0.51,
  aoRadius: 0.2,
  aoScale: 0.26,
  bloomIntensity: 0,
  bloomThreshold: 0.2,
  bloomRadius: 0.5,
  // 默认曝光度：客户要求将场景曝光度默认值调为 0.7
  ppExposure: 0.7,
  ppContrast: 0,
  ppSaturation: 0,
  toneMapping: "ACESFilmicToneMapping",
  envIntensityVal: 0.95,
  /** 1 = 原始；>1 镜面/玻璃感（清漆 + 低粗糙度）；与环境贴图强度独立 */
  envReflectionIntensity: 0.8,
  envRotation: 56.3,
  envMapUrl: "/models/seaside.hdr",
  envMapIsHdr: true,
  envReflectionSphereVisible: false,
  bgColorVal: SCENE_VIEWPORT_BG,
  fogEnabled: true,
  fogNear: 4,
  fogFar: 32,
  shadowEnabled: false,
  shadowIntensity: 1,
  shadowMapSize: 2048,
  shadowBias: 0.0001,
  shadowNormalBias: 0,
  shadowType: "pcfsoft",
  gridVisible: true,
  gridSize: SCENE_GRID_SIZE,
  gridDivisions: SCENE_GRID_DIVISIONS,
  gridHeight: 0,
  msaaEnabled: true,
  /** none | ssaa | smaa | fxaa */
  antialiasingMode: "fxaa" as AntialiasingMode,
  /**
   * 几何抗锯齿强度（仅当 `msaaEnabled` 且硬件支持时生效）。
   * - "max"（默认）：即使 GTAO 开启也强制 Composer MSAA（桌面 4x / 触屏 2x），几何边缘最干净
   * - "balanced"：GTAO 开启时关闭 Composer MSAA，只靠 SMAA + DPR 抗锯齿（最省显存）
   *
   * 背景：three r184 的 GTAOPass 不再读取 readBuffer.samples，MSAA 与 GTAO 已可共存；
   * 旧版本留下「AO 开启 → samples=0」的兼容分支会让 CAD 高模斜边出现明显阶梯。
   * 实测：桌面开启 MSAA+GTAO 后 renderMax 26.5ms→21.4ms、rAF p95 不变，成本可忽略。
   */
  antialiasStrength: "max" as AntialiasStrength,
  maxPixelRatio: 2,
  targetFps: 30 as TargetFps
};

export const ANTIALIASING_MODE_OPTIONS: ReadonlyArray<{ value: AntialiasingMode; label: string; hint: string }> = [
  { value: "fxaa", label: "FXAA", hint: "边缘平滑，性能友好" },
  { value: "smaa", label: "SMAA", hint: "清晰度高，GPU 占用略高" },
  { value: "ssaa", label: "SSAA 超采样", hint: "配合高采样倍数最清晰" },
  { value: "none", label: "关闭", hint: "无后处理抗锯齿" }
];

/** 渲染采样倍数范围与步进 */
export const ANTIALIAS_RATIO_MIN = 1;
export const ANTIALIAS_RATIO_MAX = 3;
export const ANTIALIAS_RATIO_STEP = 0.5;

/** 渲染像素比上限：编辑器 */
export const RENDER_PIXEL_RATIO_MAX_EDITOR = 3;

export type RenderPixelRatioContext = "editor" | "presentation";
export const ANTIALIAS_RATIO_PRESETS = [
  { value: 1, label: "1x" },
  { value: 1.5, label: "1.5x" },
  { value: 2, label: "2x" },
  { value: 2.5, label: "2.5x" },
  { value: 3, label: "3x" }
] as const;

/** 将采样倍数归一化到 [1, 3] 且对齐 0.5 步进 */
export function normalizeAntialiasRatio(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_SCENE_SETTINGS.maxPixelRatio;
  const clamped = Math.min(ANTIALIAS_RATIO_MAX, Math.max(ANTIALIAS_RATIO_MIN, value));
  return Math.round(clamped / ANTIALIAS_RATIO_STEP) * ANTIALIAS_RATIO_STEP;
}

/** 设备像素比（至少 1） */
export function getDevicePixelRatio(): number {
  if (typeof window === "undefined") return 1;
  return Math.max(window.devicePixelRatio || 1, 1);
}

/** 配置的采样档位（存入场景 / 面板展示，不含 DPR） */
export function getConfiguredRenderSampleRatio(ratio: number): number {
  return normalizeAntialiasRatio(ratio);
}

/** 展示模式像素比上限 */
export const PRESENTATION_PIXEL_RATIO_CAP = 2;

/**
 * 高 DPR 屏上的超采样补充倍数。
 *
 * 背景（Round 10 实测）：抗锯齿强度按「超采样倍率 = 渲染像素比 / 设备 DPR」排列。
 * 在同一机位、同一 CSS 窗口下测强边缘的中间色像素占比（= 抗锯齿生效比例）：
 *
 *   1.0x 超采样（渲染比 = 设备 DPR）  AA ≈ 10%
 *   4x MSAA                          AA ≈ 25%
 *   1.5x 超采样                      AA ≈ 39～65%
 *
 * 也就是说在 200% 缩放的屏幕上，「渲染比刚好等于 DPR」等于**零超采样**，
 * 这是锯齿感最强的配置；而旧公式 `min(dpr, 2)` 恰好总把渲染比压到设备 DPR，
 * 让高 DPR 屏永远拿不到超采样。
 *
 * 这里把用户选择的档位理解为「最低倍率」，在高 DPR 屏上再乘一个上限倍数，
 * 至少保证 1.5x 超采样；总倍率仍受 RENDER_PIXEL_RATIO_MAX_EDITOR 封顶。
 */
export const HIGH_DPI_SUPERSAMPLE_BONUS = 1.5;

/** 编辑器模式：后处理 + 配置档位 */
export function resolveEditorRenderPixelRatio(ratio: number): number {
  const tier = normalizeAntialiasRatio(ratio);
  const dpr = getDevicePixelRatio();
  // 第一项：保留旧行为（低 DPR 屏上档位即超采样倍率，例如 dpr=1 + 2x 档 = 2x 超采样）。
  const legacy = Math.max(tier, Math.min(dpr, 2));
  // 第二项：高 DPR 屏上按设备 DPR 给足 1.5x 超采样，正是旧公式被 min(dpr,2) 抹掉的部分。
  const quality = Math.max(legacy, dpr * HIGH_DPI_SUPERSAMPLE_BONUS);
  return Math.min(quality, RENDER_PIXEL_RATIO_MAX_EDITOR);
}

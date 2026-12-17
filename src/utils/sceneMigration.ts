import type { Chapter, ProjectDetail, SceneAnimationNode, SceneNode, SceneVideoNode, Subtitle } from "@/interface/project";
import { CHAPTER_TAG_COLOR, DEFAULT_CAMERA } from "@/utils/three/constants";

import { getAnimationNodes, getVideoAnimations, getVideoNodes } from "./sceneNodeTree";

const SCHEMA_VERSION = 2;

type VideoPipLayoutLike = {
  videoDisplayWidth?: number;
  videoDisplayWidthRatio?: number;
  videoDisplayLeft?: number;
  videoDisplayTop?: number;
  videoDisplayXRatio?: number;
  videoDisplayYRatio?: number;
  videoDisplayViewportWidth?: number;
  videoDisplayViewportHeight?: number;
};

const VIDEO_PIP_LAYOUT_FIELDS: Array<keyof VideoPipLayoutLike> = [
  "videoDisplayWidth",
  "videoDisplayWidthRatio",
  "videoDisplayLeft",
  "videoDisplayTop",
  "videoDisplayXRatio",
  "videoDisplayYRatio",
  "videoDisplayViewportWidth",
  "videoDisplayViewportHeight"
];

function hasStoredPipLayout(node: VideoPipLayoutLike | null | undefined): boolean {
  if (!node) return false;
  if (typeof node.videoDisplayWidth === "number" && node.videoDisplayWidth > 0) return true;
  if (
    typeof node.videoDisplayWidthRatio === "number" &&
    Number.isFinite(node.videoDisplayWidthRatio) &&
    node.videoDisplayWidthRatio > 0
  ) {
    return true;
  }
  if (Number.isFinite(node.videoDisplayXRatio) && Number.isFinite(node.videoDisplayYRatio)) return true;
  if (Number.isFinite(node.videoDisplayLeft) && Number.isFinite(node.videoDisplayTop)) return true;
  return false;
}

/**
 * 视频框布局统一挂在 video 节点上：同一视频下的所有动画片段共用同一套尺寸和位置。
 * 旧数据里若布局落在动画节点上，迁移时提升到所属 video 节点并清理动画上的冗余字段。
 */
export function normalizeVideoPipLayoutToVideoNodes(nodes: SceneNode[]) {
  if (!Array.isArray(nodes) || !nodes.length) return;
  for (const video of getVideoNodes(nodes)) {
    const animations = getVideoAnimations(nodes, video.id);
    if (!hasStoredPipLayout(video)) {
      const source = animations.find(anim => hasStoredPipLayout(anim));
      if (source) {
        const sourceLayout = source as VideoPipLayoutLike;
        const targetLayout = video as VideoPipLayoutLike;
        for (const field of VIDEO_PIP_LAYOUT_FIELDS) {
          const value = sourceLayout[field];
          if (typeof value === "number" && Number.isFinite(value)) {
            (targetLayout as Record<string, unknown>)[field] = value;
          }
        }
      }
    }
    for (const anim of animations) {
      const animLayout = anim as VideoPipLayoutLike;
      for (const field of VIDEO_PIP_LAYOUT_FIELDS) {
        delete animLayout[field];
      }
    }
  }
}

function legacyChapterToAnimation(ch: Chapter, videoId: string, sortOrder: number): SceneAnimationNode {
  const animation: SceneAnimationNode = {
    id: ch.id,
    projectId: ch.projectId,
    name: ch.name,
    type: "animation",
    parentId: videoId,
    sortOrder,
    subtitle: ch.subtitle || "",
    startTime: ch.startTime,
    endTime: ch.endTime,
    color: ch.color || CHAPTER_TAG_COLOR,
    camera: ch.camera || {
      position: [...DEFAULT_CAMERA.position],
      target: [...DEFAULT_CAMERA.target],
      fov: DEFAULT_CAMERA.fov,
      transitionSec: DEFAULT_CAMERA.transitionSec
    },
    modelConfigs: ch.modelConfigs || {},
    clips: Array.isArray((ch as SceneAnimationNode).clips) ? (ch as SceneAnimationNode).clips : [],
    createdAt: ch.createdAt,
    updatedAt: ch.updatedAt
  };
  // 旧版视频框布局可能挂在 chapter 上，保留给 normalizeVideoPipLayoutToVideoNodes 提升到 video 节点
  const legacyLayout = ch as VideoPipLayoutLike;
  for (const field of VIDEO_PIP_LAYOUT_FIELDS) {
    const value = legacyLayout[field];
    if (typeof value === "number" && Number.isFinite(value)) {
      (animation as VideoPipLayoutLike)[field] = value;
    }
  }
  return animation;
}

/**
 * 将 v1（chapters + 项目级 videoSrc）迁移为 v2 nodes。
 * 旧结构：单视频 + 根/子 chapter 均为动画时间段。
 */
export function migrateProjectToSceneNodesV2(project: ProjectDetail): ProjectDetail {
  if (project.schemaVersion === SCHEMA_VERSION && Array.isArray(project.nodes) && project.nodes.length > 0) {
    return project;
  }

  const now = new Date().toISOString();
  const nodes: SceneNode[] = [];
  const legacyChapters = project.chapters || [];
  const videoId = `vid_migrated_${project.id}`;

  const defaultVideo: SceneVideoNode = {
    id: videoId,
    projectId: project.id,
    name: "默认视频",
    type: "video",
    sortOrder: 0,
    videoSrc: project.videoSrc,
    videoDuration: project.videoDuration || 0,
    videoWidth: project.videoWidth || 0,
    videoHeight: project.videoHeight || 0,
    videoDisplayWidth: project.videoDisplayWidth || 0,
    createdAt: now,
    updatedAt: now
  };
  nodes.push(defaultVideo);

  const rootChapters = legacyChapters.filter(ch => !ch.parentId).sort((a, b) => a.startTime - b.startTime);
  const childChapters = legacyChapters.filter(ch => !!ch.parentId);

  let sortOrder = 0;
  for (const ch of rootChapters) {
    nodes.push(legacyChapterToAnimation(ch, videoId, sortOrder++));
  }
  for (const ch of childChapters) {
    nodes.push(legacyChapterToAnimation(ch, videoId, sortOrder++));
  }
  normalizeVideoPipLayoutToVideoNodes(nodes);

  const subtitles: Subtitle[] = (project.subtitles || []).map(sub => ({
    ...sub,
    parentNodeId: sub.parentNodeId || videoId
  }));

  return {
    ...project,
    schemaVersion: SCHEMA_VERSION,
    nodes,
    subtitles,
    chapters: undefined
  };
}

export function ensureProjectNodes(project: ProjectDetail | null): ProjectDetail | null {
  if (!project) return null;
  const hasNodes = Array.isArray(project.nodes) && project.nodes.length > 0;
  const hasLegacyChapters = Array.isArray(project.chapters) && project.chapters.length > 0;
  if (project.schemaVersion === SCHEMA_VERSION && hasNodes) {
    return project;
  }
  if (hasLegacyChapters) {
    const migrated = migrateProjectToSceneNodesV2(project);
    Object.assign(project, migrated);
    return project;
  }
  if (!Array.isArray(project.nodes)) {
    project.nodes = [];
  }
  project.schemaVersion = SCHEMA_VERSION;
  return project;
}

export function scenePayloadFromProject(project: ProjectDetail) {
  const migrated = ensureProjectNodes(project)!;
  return {
    schemaVersion: SCHEMA_VERSION,
    nodes: migrated.nodes,
    subtitles: migrated.subtitles,
    models: project.models,
    sceneSettings: undefined as unknown
  };
}

export function hasPlayableVideo(nodes: SceneNode[]): boolean {
  return getVideoNodes(nodes).some(v => !!v.videoSrc && v.videoDuration > 0);
}

export function getDefaultVideoNode(nodes: SceneNode[]): SceneVideoNode | null {
  const videos = getVideoNodes(nodes);
  return videos.find(v => !!v.videoSrc) ?? videos[0] ?? null;
}

export function getFirstAnimation(nodes: SceneNode[], videoId?: string): SceneAnimationNode | null {
  const animations = videoId ? getAnimationNodes(nodes).filter(a => a.parentId === videoId) : getAnimationNodes(nodes);
  return animations.sort((a, b) => a.startTime - b.startTime)[0] ?? null;
}

export { SCHEMA_VERSION };

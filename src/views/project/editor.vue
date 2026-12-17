<template>
  <div
    class="movie-editor editor-dark-theme"
    :class="{
      'preview-mode': editor.isPreviewMode,
      'view-only-route': editor.viewOnly,
      'is-initializing': editor.editorInitializing
    }"
    :tabindex="editor.viewOnly ? -1 : 0"
    :inert="editor.editorInitializing"
    :ref="editor.bindRef('rootEl')"
    @keydown="editor.onKey"
  >
    <editor-header />

    <div class="editor-body">
      <!-- 左侧：节点列表 -->
      <aside v-if="editor.showNodePanel" class="panel-left visible editor-body__chapters">
        <editor-chapter-list />
      </aside>

      <!-- 中间：Three.js 实时预览视口 -->
      <div class="editor-body__center">
        <editor-viewport />
      </div>

      <!-- 右侧：参数编辑面板（预览用 CSS 隐藏，避免 v-if 反复销毁导致堆内存爬升） -->
      <!-- view-only 展示页（mode=view）为独立路由、不再切回编辑，直接不挂载，省去 145+ 模型树节点随切章重渲染 -->
      <div v-if="editor.nodes.length > 0 && !editor.viewOnly" class="editor-body__right">
        <editor-config-panel />
      </div>
    </div>

    <editor-overlays />
  </div>

  <Teleport to="body">
    <div
      v-if="editor.editorInitializing"
      class="editor-boot-gate"
      data-testid="editor-boot-loading"
      role="alertdialog"
      aria-modal="true"
      aria-busy="true"
      :aria-label="bootLoadingText"
    >
      <el-icon class="is-loading editor-boot-gate__icon" :size="36"><Loading /></el-icon>
      <span class="editor-boot-gate__text">{{ bootLoadingText }}</span>
      <span v-if="bootLoadingHint" class="editor-boot-gate__hint">{{ bootLoadingHint }}</span>
    </div>
  </Teleport>
</template>

<script setup lang="ts" name="project-editor">
import { Loading } from "@element-plus/icons-vue";
import { computed, provide as vueProvide } from "vue";

import EditorChapterList from "@/components/business/movie-editor/editor-chapter-list.vue";
import EditorConfigPanel from "@/components/business/movie-editor/editor-config-panel.vue";
import EditorHeader from "@/components/business/movie-editor/editor-header.vue";
import EditorOverlays from "@/components/business/movie-editor/editor-overlays.vue";
import EditorViewport from "@/components/business/movie-editor/editor-viewport.vue";
import { MOVIE_EDITOR_KEY, useMovieEditor } from "@/composables/useMovieEditor";
import { providePreviewChapterDrawer } from "@/composables/usePreviewChapterDrawer";

const editor = useMovieEditor();
const bootLoadingText = computed(() => (editor.viewOnly ? "加载中......" : "正在初始化编辑器..."));
const bootLoadingHint = computed(() => (editor.viewOnly ? "" : "场景、模型与视口就绪后可操作"));
vueProvide(MOVIE_EDITOR_KEY, editor);
providePreviewChapterDrawer();

if (import.meta.env.DEV) {
  (window as any).__movieEditorTest = {
    get videoOnlyMode() {
      return editor.videoOnlyMode;
    },
    get viewOnly() {
      return editor.viewOnly;
    },
    get selectedNodeId() {
      return editor.selectedNodeId;
    },
    get selectedChapterId() {
      return editor.selectedChapterId;
    },
    get activeVideoId() {
      return editor.activeVideoId;
    },
    get hasVideo() {
      return editor.hasVideo;
    },
    get currentTime() {
      return editor.currentTime;
    },
    get isPlaying() {
      return editor.isPlaying;
    },
    get presentationUiChapterId() {
      return editor.presentationUiChapterId;
    },
    get presentationNavIndex() {
      return editor.presentationNavIndex;
    },
    get presentationNavChapters() {
      return editor.presentationNavChapters.map(ch => ({
        id: ch.id,
        name: ch.name,
        startTime: ch.startTime,
        endTime: ch.endTime
      }));
    },
    get nodes() {
      return JSON.parse(JSON.stringify(editor.nodes ?? []));
    },
    get chapterSubtitles() {
      return JSON.parse(JSON.stringify(editor.chapterSubtitles ?? []));
    },
    get sceneCode() {
      return editor.sceneCode;
    },
    get isPreviewMode() {
      return editor.isPreviewMode;
    },
    get editorInitializing() {
      return editor.editorInitializing;
    },
    getPresentationNavChapters: () =>
      editor.presentationNavChapters.map(ch => ({
        id: ch.id,
        name: ch.name,
        startTime: ch.startTime,
        endTime: ch.endTime,
        parentId: ch.parentId,
        camera: ch.camera ?? null
      })),
    getActiveChapterIdForUi: () => editor.getActiveChapterIdForUi(),
    prevCh: () => editor.prevCh(),
    nextCh: () => editor.nextCh(),
    togglePlay: () => editor.togglePlay(),
    togglePlus360Look: () => editor.togglePlus360Look(),
    get plus360LookActive() {
      return editor.plus360LookActive;
    },
    togglePreview: () => editor.togglePreview(),
    applyAntialiasingNow: () => (editor as { applyAntialiasingNow?: () => void }).applyAntialiasingNow?.(),
    applyAO: () => (editor as { applyAO?: () => void }).applyAO?.(),
    setGtaoBlendIntensity: (v: number) =>
      (editor as { setGtaoBlendIntensity?: (v: number) => void }).setGtaoBlendIntensity?.(v),
    setGtaoEnabled: (on: boolean) =>
      (editor as { setGtaoEnabled?: (v: boolean) => boolean }).setGtaoEnabled?.(on) ?? false,
    setAntialiasingMode: (mode: string) =>
      (editor as { setAntialiasingMode?: (m: string) => void }).setAntialiasingMode?.(mode),
    setAntialiasStrength: (strength: string) =>
      (editor as { setAntialiasStrength?: (s: string) => void }).setAntialiasStrength?.(strength),
    setMaxPixelRatio: (v: number) => {
      editor.maxPixelRatio = v;
      (editor as { applyAntialiasing?: () => void }).applyAntialiasing?.();
      return editor.maxPixelRatio;
    },
    getRendererState: () => {
      const probe = (editor as { getSceneLookProbe?: () => Record<string, unknown> }).getSceneLookProbe?.() ?? {};
      const r = (editor as { renderer?: { getContext?: () => WebGL2RenderingContext; getPixelRatio?: () => number } })
        .renderer;
      const c = (document.querySelector("canvas.view-canvas") || document.querySelector("canvas")) as HTMLCanvasElement | null;
      const rect = c?.getBoundingClientRect();
      const gl = (c?.getContext("webgl2") || c?.getContext("webgl")) as WebGLRenderingContext | null;
      return {
        composerSamples: (probe as { composerSamples?: number }).composerSamples ?? null,
        pixelRatio: r?.getPixelRatio?.() ?? null,
        antialiasStrength: (probe as { antialiasStrength?: string }).antialiasStrength ?? null,
        gtao: (probe as { gtao?: boolean }).gtao ?? null,
        glSamples: gl ? gl.getParameter(gl.SAMPLES) : null,
        backing: c ? { w: (c as HTMLCanvasElement).width, h: (c as HTMLCanvasElement).height } : null,
        css: rect ? { w: Math.round(rect.width), h: Math.round(rect.height) } : null
      };
    },
    syncRenderPixelRatio: () => (editor as { syncRenderPixelRatio?: () => void }).syncRenderPixelRatio?.(),
    /**
     * QA：注入假的单帧渲染耗时（ms），用于在快显卡上验证展示模式自适应降档链路。
     * 传 0 / 负数关闭。仅在桌面展示模式的自适应判据里生效，不影响真实渲染。
     */
    setQaFakeRenderMs: (v: number) => {
      if (typeof v === "number" && Number.isFinite(v) && v > 0) {
        (window as any).__qaFakeRenderMs = v;
      } else {
        delete (window as any).__qaFakeRenderMs;
      }
      return (window as any).__qaFakeRenderMs ?? null;
    },
    jumpToChapterId: (id: string) => {
      const ch =
        editor.presentationNavChapters.find((c: { id: string }) => c.id === id) ??
        editor.chapters.find((c: { id: string }) => c.id === id);
      if (ch) editor.jumpToChapter(ch);
    },
    getPlaybackSession: () => ({ ...editor.presentationPlaybackSession }),
    getPresentationModelState: (modelId: string) => editor.getPresentationModelState(modelId),
    getScenePoseDigest: () => editor.getScenePoseDigest?.() ?? null,
    getPoseHashAll: () => (editor as { getPoseHashAll?: () => unknown }).getPoseHashAll?.() ?? null,
    getChapterSyncProbe: () => (editor as { getChapterSyncProbe?: () => unknown }).getChapterSyncProbe?.() ?? null,
    getPlaybackTimelineProbe: (chapterId?: string | null) =>
      (editor as { getPlaybackTimelineProbe?: (id?: string | null) => unknown }).getPlaybackTimelineProbe?.(chapterId) ?? null,
    getPlus360GarageDebug: () => editor.getPlus360GarageDebug?.() ?? null,
    getSceneLookProbe: () => editor.getSceneLookProbe?.() ?? null,
    getVisibilityAudit: () => editor.getVisibilityAudit?.() ?? null,
    getChapterParamAudit: (chapterId?: string | null) =>
      (editor as { getChapterParamAudit?: (id?: string | null) => unknown }).getChapterParamAudit?.(
        chapterId
      ) ?? null,
    getNodeConfigResolve: (chapterId?: string | null) =>
      (editor as { getNodeConfigResolve?: (id?: string | null) => unknown }).getNodeConfigResolve?.(
        chapterId
      ) ?? null,
    getChapterFxApplyLog: () =>
      (editor as { getChapterFxApplyLog?: () => unknown }).getChapterFxApplyLog?.() ?? null,
    getQaFlowLog: () => (editor as { getQaFlowLog?: () => unknown }).getQaFlowLog?.() ?? null,
    getFramePacingProbe: () => editor.getFramePacingProbe?.() ?? null,
    resetFramePacingProbe: () => editor.resetFramePacingProbe?.() ?? false,
    get targetFps() {
      return editor.targetFps;
    },
    setTargetFps: (fps: number) =>
      (editor as { setTargetFps?: (v: number) => void }).setTargetFps?.(fps),
    getLineOverlayStats: () => editor.getLineOverlayStats?.() ?? null,
    getEditorVisualOwners: () =>
      (editor as { getEditorVisualOwners?: () => unknown }).getEditorVisualOwners?.() ?? null,
    setLineVisibilityFilter: (mode: string) =>
      (editor as { setLineVisibilityFilter?: (m: string) => number }).setLineVisibilityFilter?.(mode) ?? -1,
    getProgramWarmupProbe: () => editor.getProgramWarmupProbe?.() ?? null,
    getThreeDebug: () => editor.getThreeDebug?.() ?? null,
    getViewportPickPoints: () => (editor as any).getViewportPickPoints?.() ?? [],
    getClipTargetDebug: () => (editor as any).getClipTargetDebug?.() ?? null,
    getTransformGizmoProbe: () =>
      (editor as { getTransformGizmoProbe?: () => unknown }).getTransformGizmoProbe?.() ?? null,
    getModelMaterialProbe: () => editor.getModelMaterialProbe?.() ?? null,
    getCamDebug: () => ({
      pos: [...(editor.camP ?? [])],
      tgt: [...(editor.camT ?? [])],
      fov: editor.camFov ?? null
    }),
    inspectPlayback: () => {
      const clock = editor.playbackClock as { time?: number; duration?: number; playing?: boolean } | null;
      const activeVideoId = editor.activeVideoId;
      const chapters = (editor.chapters || [])
        .filter((ch: { parentId?: string }) => !activeVideoId || ch.parentId === activeVideoId)
        .map((ch: any) => ({
          id: ch.id,
          name: ch.name,
          parentId: ch.parentId,
          startTime: ch.startTime,
          endTime: ch.endTime,
          clipCount: ch.clips?.length ?? 0,
          targetCount: (ch.clips || []).reduce(
            (n: number, c: { targets?: unknown[] }) => n + (c.targets?.length ?? 0),
            0
          ),
          hasCamera: !!(ch.clips || []).some((c: { camera?: unknown }) => !!c.camera) || !!ch.camera,
          cameraTransitionSec:
            typeof ch.camera?.transitionSec === "number" && ch.camera.transitionSec > 0
              ? ch.camera.transitionSec
              : 0.5,
          fillPct: editor.chapterListFillPct(ch),
          modelConfig: (() => {
            const cfgs = ch.modelConfigs || {};
            const ids = Object.keys(cfgs);
            const first = ids[0] ? cfgs[ids[0]] : null;
            return {
              modelIds: ids,
              animation: !!first?.animation,
              visible: first?.visible,
              nodeConfigCount: Object.keys(first?.nodeConfigs || {}).length,
              segmentCount: first?.animConfig?.segments?.length ?? 0
            };
          })()
        }));
      const barLabel = document.querySelector(".progress-chapter")?.textContent?.trim() || "";
      const selectedRow = document.querySelector(".scene-node-row.active .scene-node-name");
      return {
        selectedNodeId: editor.selectedNodeId,
        selectedChapterId: editor.selectedChapterId,
        activeVideoId,
        currentTime: editor.currentTime,
        duration: editor.duration,
        isPlaying: editor.isPlaying,
        isPreviewMode: editor.isPreviewMode,
        clockTime: clock?.time ?? editor.currentTime,
        clockDuration: clock?.duration ?? editor.duration,
        clockPlaying: !!clock?.playing,
        uiChapterId: editor.getActiveChapterIdForUi(),
        barLabel,
        selectedRowName: selectedRow?.textContent?.trim() || "",
        lastCut: (window as any).__movieEditorLastCut || null,
        pose: editor.getScenePoseDigest?.() ?? null,
        paused: !!editor.isUserPlaybackPaused?.(),
        lastFrameTime: (() => {
          const id = editor.getActiveChapterIdForUi();
          const ch = (editor.chapters || []).find((c: { id: string }) => c.id === id);
          return ch && editor.chapterLastFrameTime ? editor.chapterLastFrameTime(ch) : null;
        })(),
        atLastFrame: (() => {
          const id = editor.getActiveChapterIdForUi();
          const ch = (editor.chapters || []).find((c: { id: string }) => c.id === id);
          if (!ch || !editor.chapterLastFrameTime) return false;
          const last = editor.chapterLastFrameTime(ch);
          const t = Number(editor.currentTime);
          return Number.isFinite(t) && Math.abs(t - last) <= 0.08;
        })(),
        fillPct: (() => {
          const id = editor.getActiveChapterIdForUi();
          const ch = (editor.chapters || []).find((c: { id: string }) => c.id === id);
          return ch && editor.chapterListFillPct ? editor.chapterListFillPct(ch) : null;
        })(),
        videoOnlyMode: !!editor.videoOnlyMode,
        playbackRate: editor.playbackRate,
        presentationNavIndex: editor.presentationNavIndex,
        camera: editor.getCameraTransitionProbe?.() ?? null,
        visAudit: editor.getVisibilityAudit?.() ?? null,
        look: editor.getSceneLookProbe?.() ?? null,
        vis: (() => {
          const audit = (editor.getVisibilityAudit?.() ?? []) as Array<{
            modelId?: string;
            name?: string;
            rootVisible?: boolean;
            worldVisMeshes?: number;
            worldHidMeshes?: number;
            hiddenAncestors?: string[];
          }>;
          if (audit.length) {
            const worldVis = audit.reduce((n, a) => n + (a.worldVisMeshes || 0), 0);
            const worldHid = audit.reduce((n, a) => n + (a.worldHidMeshes || 0), 0);
            return {
              hidden: worldHid,
              shown: worldVis,
              hiddenNames: audit.flatMap(a => a.hiddenAncestors || []).slice(0, 8),
              roots: audit.map(a => ({
                modelId: a.modelId,
                name: a.name,
                rootVisible: a.rootVisible,
                worldVisMeshes: a.worldVisMeshes,
                worldHidMeshes: a.worldHidMeshes
              }))
            };
          }
          const pose = editor.getScenePoseDigest?.() ?? [];
          let hidden = 0;
          let shown = 0;
          const names: string[] = [];
          for (const s of pose as Array<{ visible?: boolean; name?: string }>) {
            if (s.visible === false) {
              hidden++;
              if (names.length < 8 && s.name) names.push(s.name);
            } else shown++;
          }
          return { hidden, shown, hiddenNames: names };
        })(),
        chapters
      };
    },
    getVideoState: () => ({
      paused: editor.videoEl?.paused ?? true,
      ended: editor.videoEl?.ended ?? false,
      currentTime: editor.videoEl?.currentTime ?? 0,
      duration: editor.videoEl?.duration ?? 0,
      readyState: editor.videoEl?.readyState ?? 0
    }),
    loadSceneForEdit: (code: string) => editor.loadSceneForEdit(code),
    exitPreview: () => editor.exitPreview(),
    openChapterDrawer: () => {
      const btn = document.querySelector(".editor-header [data-testid='open-chapter-drawer']") as HTMLElement | null;
      btn?.click();
    }
  };
}
</script>

<!-- 样式嵌套在 .movie-editor 下，不加 scoped 以便子组件继承 -->
<style lang="scss">
@use "@/components/business/movie-editor/styles/index.scss";

.movie-editor.is-initializing {
  pointer-events: none;
  user-select: none;
}

.editor-boot-gate {
  position: fixed;
  inset: 0;
  z-index: 10000;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  background: rgb(10 11 13 / 92%);
  color: rgb(255 255 255 / 88%);
  font-size: 14px;
  pointer-events: auto;
  backdrop-filter: blur(4px);

  &__icon {
    margin-bottom: 4px;
  }

  &__text {
    font-size: 15px;
    font-weight: 500;
  }

  &__hint {
    font-size: 12px;
    color: rgb(255 255 255 / 48%);
  }
}
</style>

<template>
  <div
    class="chapter-list-panel"
    :class="{
      'is-preview': isPresentationTree,
      'is-view': editor.viewOnly,
      'is-drawer-open': isPresentationTree && presentationDrawerOpen
    }"
  >
    <div v-if="!isPresentationTree" class="panel-head">
      <span>{{ $t("OpWeb.Editor.Chapters", "视频编辑") }}</span>
    </div>

    <div v-if="isPresentationTree && !editor.viewOnly" class="chapter-preview-backdrop" @click="hideChapterDrawer()" />

    <div ref="panelBodyRef" class="chapter-panel-body">
      <template v-if="isPresentationTree">
        <editor-chapter-preview-drawer
          :view-only="editor.viewOnly"
          @close="hideChapterDrawer()"
          @play="onPreviewChapterPlay"
        />
      </template>

      <template v-else>
        <div class="chapter-panel-list">
          <editor-scene-node-tree />
          <input
            id="scene-video-file-input"
            type="file"
            accept="video/*"
            class="scene-video-file-input"
            @change="onVideoNodeFileChange"
          />
        </div>

        <div
          v-if="selectedAnimationNode || selectedVideoNode || selectedGroupNode"
          class="chapter-detail-resize-handle"
          :class="{ 'is-dragging': isDetailResizing }"
          role="separator"
          aria-orientation="horizontal"
          aria-label="拖动调整信息面板高度"
          title="拖动调整高度，双击恢复默认"
          @pointerdown="startDetailResize"
          @dblclick="resetDetailHeight"
        />

        <div
          v-if="selectedAnimationNode"
          ref="detailPanelRef"
          class="chapter-panel-detail"
          :style="detailPanelStyle"
        >
          <div class="chapter-detail-head" @pointerdown="startDetailResize">
            <span>动画信息</span>
            <span class="chapter-detail-sub">{{ selectedAnimationNode.name || "未命名动画" }}</span>
          </div>
          <div class="chapter-detail-body-scroll">
            <editor-chapter-form />
            <editor-animation-timeline />
          </div>
        </div>

        <div
          v-else-if="selectedVideoNode"
          ref="detailPanelRef"
          class="chapter-panel-detail"
          :style="detailPanelStyle"
        >
          <div class="chapter-detail-head" @pointerdown="startDetailResize">
            <span>视频信息</span>
            <span class="chapter-detail-sub">{{ selectedVideoNode.name || "未命名视频" }}</span>
          </div>
          <div class="video-node-detail" data-testid="video-node-detail">
            <div class="chapter-form-field">
              <label class="chapter-field-label">{{ $t("OpWeb.Common.Name", "名称") }}</label>
              <el-input
                :model-value="selectedVideoNode.name"
                size="small"
                placeholder="视频名称"
                @update:model-value="editor.renameActiveVideoNode"
              />
            </div>
            <p class="video-node-detail-hint">上传视频、替换视频与添加动画请使用节点行右侧图标</p>
          </div>
        </div>

        <div
          v-else-if="selectedGroupNode"
          ref="detailPanelRef"
          class="chapter-panel-detail"
          :style="detailPanelStyle"
        >
          <div class="chapter-detail-head" @pointerdown="startDetailResize">
            <span>分组信息</span>
            <span class="chapter-detail-sub">{{ selectedGroupNode.name || "未命名分组" }}</span>
          </div>
          <div class="video-node-detail">
            <div class="chapter-form-field">
              <label class="chapter-field-label">{{ $t("OpWeb.Common.Name", "名称") }}</label>
              <el-input
                :model-value="selectedGroupNode.name"
                size="small"
                placeholder="分组名称"
                @update:model-value="editor.renameSelectedGroup"
              />
            </div>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts" name="editor-chapter-list">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";

import EditorAnimationTimeline from "@/components/business/movie-editor/editor-animation-timeline.vue";
import EditorChapterForm from "@/components/business/movie-editor/editor-chapter-form.vue";
import EditorChapterPreviewDrawer from "@/components/business/movie-editor/editor-chapter-preview-drawer.vue";
import EditorSceneNodeTree from "@/components/business/movie-editor/editor-scene-node-tree.vue";
import { useMovieEditorContext } from "@/composables/useMovieEditorContext";
import { usePreviewChapterDrawer } from "@/composables/usePreviewChapterDrawer";
import type { Chapter } from "@/interface/project";

const editor = useMovieEditorContext();
const { open: drawerOpen, hide: hideChapterDrawer } = usePreviewChapterDrawer();

const isPresentationTree = computed(() => editor.viewOnly || editor.isPreviewMode);
const isNarrowScreen = ref(typeof window !== "undefined" ? window.innerWidth <= 768 : false);
const updateScreenState = () => {
  if (typeof window === "undefined") return;
  isNarrowScreen.value = window.innerWidth <= 768;
};
const presentationDrawerOpen = computed(() => {
  if (!editor.viewOnly) return drawerOpen.value;
  return isNarrowScreen.value ? drawerOpen.value : true;
});

const selectedNode = computed(() => {
  const id = editor.selectedNodeId;
  if (!id) return null;
  return editor.nodes.find(n => n.id === id) ?? null;
});
const selectedAnimationNode = computed(() =>
  selectedNode.value?.type === "animation" ? selectedNode.value : null
);
const selectedVideoNode = computed(() => (selectedNode.value?.type === "video" ? selectedNode.value : null));
const selectedGroupNode = computed(() => (selectedNode.value?.type === "group" ? selectedNode.value : null));

// 动画信息等详情面板高度拖拽：默认占一半；向下最多缩回默认高度，向上最多可扩展到默认的两倍（占满面板）
const panelBodyRef = ref<HTMLElement | null>(null);
const detailPanelRef = ref<HTMLElement | null>(null);
const detailHeightPx = ref<number | null>(null);
const isDetailResizing = ref(false);
let detailResizeState: {
  startY: number;
  startHeight: number;
  minHeight: number;
  maxHeight: number;
} | null = null;
let panelBodyObserver: ResizeObserver | null = null;

const getDetailResizeLimits = () => {
  const bodyEl = panelBodyRef.value;
  if (!bodyEl) return null;
  const handleEl = bodyEl.querySelector<HTMLElement>(".chapter-detail-resize-handle");
  const handleHeight = handleEl?.offsetHeight ?? 0;
  const available = Math.max(0, bodyEl.clientHeight - handleHeight);
  // 默认详情与节点树各占一半，当前高度即最小高度；最大为两倍默认高度
  const baseHeight = available / 2;
  return { minHeight: baseHeight, maxHeight: available };
};

const clampDetailHeightToBounds = () => {
  if (detailHeightPx.value == null) return;
  const limits = getDetailResizeLimits();
  if (!limits) return;
  detailHeightPx.value = Math.round(
    Math.min(Math.max(detailHeightPx.value, limits.minHeight), limits.maxHeight)
  );
};

const detailPanelStyle = computed<Record<string, string> | undefined>(() => {
  if (detailHeightPx.value == null) return undefined;
  return {
    flex: "0 0 auto",
    height: `${detailHeightPx.value}px`
  };
});

const onDetailResizeMove = (e: PointerEvent) => {
  if (!detailResizeState) return;
  const deltaY = detailResizeState.startY - e.clientY;
  const nextHeight = detailResizeState.startHeight + deltaY;
  detailHeightPx.value = Math.round(
    Math.min(Math.max(nextHeight, detailResizeState.minHeight), detailResizeState.maxHeight)
  );
};

const stopDetailResize = () => {
  detailResizeState = null;
  if (!isDetailResizing.value) return;
  isDetailResizing.value = false;
  if (typeof window !== "undefined") {
    window.removeEventListener("pointermove", onDetailResizeMove);
    window.removeEventListener("pointerup", stopDetailResize);
    window.removeEventListener("pointercancel", stopDetailResize);
  }
  if (typeof document !== "undefined") {
    document.body.style.userSelect = "";
    document.body.style.cursor = "";
  }
};

const startDetailResize = (e: PointerEvent) => {
  if (e.pointerType === "mouse" && e.button !== 0) return;
  const detailEl = detailPanelRef.value;
  const limits = getDetailResizeLimits();
  if (!detailEl || !limits) return;
  e.preventDefault();
  detailResizeState = {
    startY: e.clientY,
    startHeight: detailEl.getBoundingClientRect().height,
    minHeight: limits.minHeight,
    maxHeight: limits.maxHeight
  };
  isDetailResizing.value = true;
  if (typeof window !== "undefined") {
    window.addEventListener("pointermove", onDetailResizeMove);
    window.addEventListener("pointerup", stopDetailResize);
    window.addEventListener("pointercancel", stopDetailResize);
  }
  if (typeof document !== "undefined") {
    document.body.style.userSelect = "none";
    document.body.style.cursor = "ns-resize";
  }
};

const resetDetailHeight = () => {
  detailHeightPx.value = null;
};

const onPreviewChapterPlay = (chapter: Chapter) => {
  // 统一走 jump/seek，避免 startChapterPlayback 把切章堵在 yield/加载上
  editor.jumpToChapter(chapter);
  // Delay closing the drawer so the touch cannot click-through onto the play button
  // (which would immediately pause after a play jump). Keep short so切章体感更即时。
  if (!editor.viewOnly || (typeof window !== "undefined" && window.innerWidth <= 768)) {
    window.setTimeout(() => hideChapterDrawer(), 180);
  }
};

const onVideoNodeFileChange = (e: Event) => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) editor.uploadVideo(file);
  input.value = "";
};

watch(
  () => editor.isPreviewMode,
  isPreview => {
    if (!isPreview) hideChapterDrawer();
  }
);

onMounted(() => {
  updateScreenState();
  if (typeof window !== "undefined") {
    window.addEventListener("resize", updateScreenState);
  }
  if (typeof ResizeObserver !== "undefined" && panelBodyRef.value) {
    panelBodyObserver = new ResizeObserver(() => {
      clampDetailHeightToBounds();
    });
    panelBodyObserver.observe(panelBodyRef.value);
  }
});

onUnmounted(() => {
  stopDetailResize();
  if (typeof window !== "undefined") {
    window.removeEventListener("resize", updateScreenState);
  }
  panelBodyObserver?.disconnect();
  panelBodyObserver = null;
});

</script>

<style scoped>
.scene-video-file-input {
  display: none;
}
.video-node-detail {
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.video-node-detail-hint {
  margin: 0;
  font-size: 11px;
  line-height: 1.5;
  color: var(--text-color-3);
}
</style>

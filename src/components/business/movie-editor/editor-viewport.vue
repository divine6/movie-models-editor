<template>
  <div class="panel-center">
    <div
      :ref="editor.bindRef('viewportEl')"
      class="viewport"
      :class="{ 'viewport--interactive': editor.isPreviewMode && editor.hasVideo }"
      @dblclick="onViewportDblClick"
    >
      <div :ref="editor.bindRef('subEl')" class="viewport-subtitle" v-show="editor.displaySubtitle" />
      <canvas :ref="editor.bindRef('canvasEl')" class="view-canvas" />

      <div
        v-if="editor.transformGizmoVisible"
        class="viewport-transform-toolbar"
        aria-label="三维坐标轴控件"
        @dblclick.stop
        @contextmenu.stop.prevent
      >
        <button
          type="button"
          class="vt-btn"
          :class="{ 'is-active': editor.transformGizmoMode === 'translate' }"
          aria-label="移动"
          @click.stop="editor.setTransformGizmoMode('translate')"
        >
          <svg class="vt-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3v18M3 12h18" />
            <path d="M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" />
          </svg>
          <span class="vt-tip">移动</span>
        </button>
        <button
          type="button"
          class="vt-btn"
          :class="{ 'is-active': editor.transformGizmoMode === 'rotate' }"
          aria-label="旋转"
          @click.stop="editor.setTransformGizmoMode('rotate')"
        >
          <svg class="vt-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20 12a8 8 0 1 1-2.34-5.66" />
            <path d="M20 4v5h-5" />
          </svg>
          <span class="vt-tip">旋转</span>
        </button>
        <button
          type="button"
          class="vt-btn vt-space"
          :class="{ 'is-active': editor.transformGizmoSpace === 'local' }"
          :aria-label="editor.transformGizmoSpace === 'world' ? '世界' : '局部'"
          @click.stop="editor.toggleTransformGizmoSpace()"
        >
          <svg v-if="editor.transformGizmoSpace === 'world'" class="vt-icon" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M3 12h18" />
            <path d="M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z" />
          </svg>
          <svg v-else class="vt-icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3l7.5 4.5v9L12 21l-7.5-4.5v-9L12 3Z" />
            <path d="M12 12l7.5-4.5M12 12v9M12 12L4.5 7.5" />
          </svg>
          <span class="vt-tip">{{ editor.transformGizmoSpace === "world" ? "世界" : "局部" }}</span>
        </button>
      </div>

      <div
        v-if="editor.hasVideo && editor.playbackHintVisible"
        class="viewport-play-hint"
        :class="{ 'is-fading': editor.playbackHintFading }"
      >
        <el-icon
          class="viewport-play-hint-icon"
          title="点击播放/暂停"
          @click.stop="editor.togglePlay"
        >
          <VideoPause v-if="editor.isPlaying" />
          <VideoPlay v-else />
        </el-icon>
      </div>

      <div v-if="editor.modelIntroLabels.length" class="model-intro-layer">
        <div
          v-for="label in editor.modelIntroLabels"
          :key="`${label.modelId}:${label.nodeId ?? ''}`"
          class="model-intro-popup"
          :style="{ left: `${label.x}px`, top: `${label.y}px` }"
        >
          {{ label.text }}
        </div>
      </div>

      <editor-viewport-preview-nav v-if="(editor.isPreviewMode || editor.viewOnly) && editor.presentationNavChapterCount > 1" />

      <!-- Plus360 展厅切换按钮：需求要求默认进入展厅且不展示该按钮（逻辑保留，置 plus360ToggleVisible=false 隐藏） -->
      <button
        v-if="editor.plus360ToggleVisible"
        type="button"
        class="viewport-look-toggle"
        :class="{ 'is-active': editor.plus360LookActive }"
        :disabled="editor.plus360LookBusy"
        :title="editor.plus360LookActive ? '恢复当前场景环境' : '切换为 Plus360 展厅环境'"
        @click.stop="editor.togglePlus360Look"
      >
        {{ editor.plus360LookBusy ? "加载中" : editor.plus360LookActive ? "当前场景" : "Plus360 展厅" }}
      </button>

      <editor-video-pip v-if="editor.hasVideo && editor.showVideoPip" />
    </div>

    <editor-progress-bar v-if="editor.hasVideo && (editor.showVideoPip || editor.isPreviewMode || editor.viewOnly)" />
  </div>
</template>

<script setup lang="ts" name="editor-viewport">
import { VideoPause, VideoPlay } from "@element-plus/icons-vue";

import EditorProgressBar from "@/components/business/movie-editor/editor-progress-bar.vue";
import EditorVideoPip from "@/components/business/movie-editor/editor-video-pip.vue";
import EditorViewportPreviewNav from "@/components/business/movie-editor/editor-viewport-preview-nav.vue";
import { useMovieEditorContext } from "@/composables/useMovieEditorContext";

const editor = useMovieEditorContext();

function onViewportDblClick(e: MouseEvent) {
  // 展示/预览：仅双击屏幕切换播放（与触控双击一致）；编辑态不由此切换。
  if (!editor.hasVideo || !(editor.viewOnly || editor.isPreviewMode)) return;
  if ((e.target as HTMLElement).closest(".pip-group, .viewport-play-hint, .viewport-preview-nav, .progress-area, .chapter-list-panel, .viewport-look-toggle")) return;
  editor.togglePlay();
}
</script>

<style scoped lang="scss">
.viewport-transform-toolbar {
  position: absolute;
  top: 12px;
  left: 12px;
  z-index: 30;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 0;
  border: none;
  background: none;
  box-shadow: none;
  user-select: none;

  .vt-btn {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: none;
    border-radius: 4px;
    background: none;
    color: #cfd6e0;
    cursor: pointer;
    transition:
      color 0.15s ease,
      transform 0.15s ease;

    &.is-active {
      background: none;
      color: #4c9aff;
    }

    &:hover,
    &:focus-visible {
      background: none;
      color: #fff;
      outline: none;
      transform: scale(1.08);

      .vt-tip {
        opacity: 1;
        visibility: visible;
        transform: translateY(-50%) translateX(0);
      }
    }
  }

  .vt-icon {
    width: 20px;
    height: 20px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
    pointer-events: none;
  }

  .vt-tip {
    position: absolute;
    top: 50%;
    left: calc(100% + 8px);
    padding: 2px 8px;
    border-radius: 4px;
    background: rgba(20, 24, 31, 0.88);
    color: #fff;
    font-size: 12px;
    line-height: 18px;
    white-space: nowrap;
    pointer-events: none;
    opacity: 0;
    visibility: hidden;
    transform: translateY(-50%) translateX(-4px);
    transition:
      opacity 0.15s ease,
      transform 0.15s ease,
      visibility 0.15s ease;
  }
}
</style>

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

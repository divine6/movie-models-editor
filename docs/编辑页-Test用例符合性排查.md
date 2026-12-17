# 编辑页 × Test.md 用例要求符合性排查（仅分析）

- 排查对象：`http://localhost:5173/#/project/editor?code=wk8mio7d&id=project_401`（编辑模式，非 view/preview）
- 判定依据：`Test.md` 中适用于编辑页的用例（1–5、8–11、19–33、40–41、48–50、54–58、60–61、65–71、73–74、76–79、81–86、92–93、97–99）
- 方法：静态代码核对（`src/composables/useMovieEditor.ts`、`src/views/project/editor.vue`、`src/components/business/movie-editor/*`），未做运行时压测；凡必须实测的项已单独标注
- 结论口径：**不符合** = 代码路径与用例断言结构上冲突；**风险** = 结构上可达成但大概率超出指标；**待确认** = `Test.md` 内部口径冲突或数据依赖

---

## 一、结论摘要

| 编号 | 关联用例 | 不符合点 | 等级 |
| :-- | :-- | :-- | :-- |
| A-1 | 28 / 57 / 86 / 97 / 99 | **播放切章不走章节运镜**：探针 `camera.transitioning` 恒 false、`playSwitch` 恒 false、`dur` 恒 null；目标章无 `clip.camera` 时镜头**完全不动** | 硬伤 |
| A-2 | 2 / 9 / 11 / 86 / 98 / 99 | **编辑页「暂停切章」走整树重活 + 同步 composer 渲染**，且高亮与运镜都排在重活之后 → 50–100ms / ≤80ms 启动结构性难达 | 高风险 |
| A-3 | 30（连带 85） | **行内小播放键「停止」回到段首/bindPose**，而时钟停在当下 → 与「停止后停在当时时刻」冲突，三源分叉 | 硬伤 |
| A-4 | 8 / 12 / 29 / 61 | **退出预览后「时钟在段中、镜头飞到末帧」**，`paused===true` 但 `atLastFrame===false` | 高风险 |
| A-5 | 85 / 71 / 50 | 换源或 `storedDur > mediaDur` 时 `kickMediaSeek` **直接放弃 seek 且不重试** → `video.currentTime` 与 `currentTime` 长期分叉、PIP 停旧帧 | 中 |
| A-6 | 1 / 25 / 33 / 41 | **播放中**点段内最右端（ratio≈1）落点 = `endTime`，下一秒 `uiChapterId`/高亮串到下一章，与点击段不一致 | 边界 |
| A-7 | 61 / 86 | 编辑页**没有「上一章/下一章」UI 入口**（只有键盘 ←/→），用例把该入口写进矩阵 | 待确认 |
| B-1 | 57 vs 86/97 | `Test.md` 自相矛盾：57 要求播放切章「约 0.08s 短过渡」，86/97 要求「必须 transitionSec、禁止 0.08s 瞬切」 | 口径 |
| B-2 | 72 | 暂停点进度条**父段**当前落到父章末帧，未按点击时间映射到子章（用例措辞「允许映射」，两种实现都可解释） | 口径 |
| B-3 | 76 | 暂停同章连点时每次都重放 `transitionSec` 运镜 + 重跑全树外观，观感上「镜头反复起飞」；用例未禁止但属手感缺陷 | 观察 |

已核对**符合**的用例见第五节。

---

## 二、不符合项明细

### A-1 播放切章没有章节运镜（用例 28 / 57 / 86 / 97 / 99）

**用例要求（86 播放对照 / 97）**

- `camera.transitioning===true`
- `pauseSwitch===false && playSwitch===true`
- `|dur - expectedDur| <= 0.05`，`dur = 该节点 camera.transitionSec`，禁止 `dur <= 0.12s` 瞬切
- 镜头跟新段该时刻（列表/左右=段首），不得先闪上一章末帧

**现状**

暂停切章走的是正常运镜：

```8382:8406:src/composables/useMovieEditor.ts
    if (mode === "pauseSwitch") {
      const elapsed = Math.max(
        0,
        chapterLastFrameTime(chapter) - (Number(chapter.startTime) || 0)
      );
      const pose = resolveCameraPoseAtElapsed(chapter, elapsed);
      pauseSwitchCameraActive = true;
      playSwitchCameraActive = false;
      afterCameraChapterId = chapterId;
      ...
      animCam(
        pose.position,
        pose.target,
        pose.fov,
        getChapterCameraSwitchDuration(chapter, "pauseSwitch"),
        true
      );
      return;
    }
```

播放切章则**完全跳过 animCam**，直接把 `playSwitchCameraActive` 置 false 后交给片段运镜：

```8421:8434:src/composables/useMovieEditor.ts
    if (mode === "playback") {
      const elapsed = Math.max(0, typeof elapsedSec === "number" ? elapsedSec : 0);
      // 播放切章不要先飞向章节存盘镜头再交给片段运镜——那就是「先跳到某点再回落」。
      playSwitchCameraActive = false;
      pauseSwitchCameraActive = false;
      playSwitchLandingElapsed = elapsed;
      afterCameraChapterId = null;
      afterCameraCallback = null;
      capturePlaybackCameraOrigin();
      lastClipCameraId = null;
      applyClipCameraAtElapsed(chapter, elapsed);
      syncCameraFormFromStored(chapter);
      chapterNavLock.value = false;
      return;
    }
```

因此探针对播放切章的输出恒为「没在运镜」：

```22963:22982:src/composables/useMovieEditor.ts
    const camMode = pauseSwitchCameraActive
      ? "pauseSwitch"
      : playSwitchCameraActive
        ? "playback"
        : isUserPlaybackPaused()
          ? "pauseSwitch"
          : "playback";
    return {
      transitioning: !!(
        camTrans ||
        isCameraTransitioning.value ||
        pauseSwitchCameraActive ||
        playSwitchCameraActive
      ),
      pauseSwitch: pauseSwitchCameraActive,
      playSwitch: playSwitchCameraActive,
      dur: camTrans?.dur ?? null,
```

`camTrans` 只有 `animCam` 会写；播放分支从未写 → `transitioning:false`、`dur:null`、`playSwitch:false`。用例 86/97/99 的这三条断言必然读到失败值。

**更严重的一档：目标章没有 `clip.camera` 时镜头一动不动**

```10612:10619:src/composables/useMovieEditor.ts
  function applyClipCameraAtElapsed(ch: Chapter, elapsedSec: number) {
    if (pauseSwitchCameraActive || playSwitchCameraActive || camTrans) return;
    const clips = ch.clips;
    if (!clips?.length || !camera || !controls) return;
    if (playbackCameraUserOverride || viewportInteracting) return;
    const clip = findActiveClipAtElapsed(clips, elapsedSec);
    if (!clip?.camera) return;
```

播放路径没有任何回退到 `ch.camera` / `getStoredChapterCameraFrame` 的分支（暂停路径有 `resolveCameraPoseAtElapsed` 兜底）。所以**只有章节静态镜头、没有片段镜头数据的章，播放中点进去镜头停在上一章的位置、整章不动**，直接违反 86「镜头跟新段该时刻」和用例 28/21。

**附带**：`animCam` 的时长下限分支写反了，authored 值小于 0.1s 时会原样生效（用例 57「下限 0.1s」）：

```5269:5272:src/composables/useMovieEditor.ts
    const safeDur =
      dur > 0 && dur < CHAPTER_CAMERA_SWITCH_MIN_SEC
        ? dur
        : Math.max(dur, CHAPTER_CAMERA_SWITCH_MIN_SEC);
```

章节切章入口因为 `getChapterCameraSwitchDuration` 已做 `max(0.1, transitionSec)` 不会触发；但片段/表单运镜（authored 0.05 一类）会走 <0.1s。

**判定方式**：播放中点 `.scene-node-name`，≤80ms 读 `inspectPlayback().camera`，断言 `playSwitch===true && transitioning===true && |dur-expectedDur|<=0.05`；再挑一个 `hasCamera===false` 的章，读运镜中途 `position` 与切前一致即复现。

---

### A-2 暂停切章走整树重活，高亮与运镜都排在重活之后（用例 2 / 9 / 11 / 86 / 98 / 99）

**用例要求**

- 用例 2：点名称后 **≤100ms** 内选中行 / `uiChapterId` 已是目标章；`lastCut.ms` 50–100ms；「禁止每次还要再等 ≥0.6s」
- 用例 86：切章后 **立即（≤80ms）** 读 `camera.transitioning===true`
- 用例 97/98：立即反应四条（高亮、`lastCut`、`vis`、运镜启动）

**现状（顺序问题）**

一次暂停切章在 `cutPlaybackToTime` 里是**串行同步**做的：

```18052:18076:src/composables/useMovieEditor.ts
    if (options?.keepPlaying || viewOnly.value || isPreviewMode.value) {
      applyPlaybackVisibilityFast(ch, elapsed, true);
      ...
    } else {
      applyChapterHiddenNodes(ch);
    }
    // 片段 clipVisual 未勾的轮廓/线框/高亮优先保持关（muted owners）；
    // 其余按本章 nodeConfigs 套用，并清上一章残留。
    applyChapterNodeAppearance(ch, {
      playback: !!(options?.keepPlaying || viewOnly.value || isPreviewMode.value),
      forceClearStale: true,
      elapsed
    });
```

关键点：**轻量分支只给了 `keepPlaying`（播放）/ 预览 / 展示**。编辑页**暂停**切章（`keepPlaying=false`）走的是 `applyChapterHiddenNodes` + `applyChapterNodeAppearance({playback:false, forceClearStale:true})`，即代码注释自己点名的慢路径：

```18048:18050:src/composables/useMovieEditor.ts
    // 播放热路径：clips 外观强制写一次。hidden/heal 会按 nodeConfig 扫整树，点一下卡 0.6s+。
    // 展示/预览暂停切章同样走 fast：已先 applyChapterVisibilityOnly，再扫整树会叠出 100ms+ longtask。
```

`applyChapterHiddenNodes`（`17859`）遍历全部 `modelConfigs.nodeConfigs` + `collectObjectsForNodeId` + `healChapterWorldVisibility`（再遍历 `models.value` 求世界可见数）；`applyChapterNodeAppearance` 的 `forceClearStale` 让同签名跳过失效，每个模型 `traverseObject3DSafely` 全树找旧 owner、`applyModelVisualOnly` 重建描边/线框，最后还 `syncModelConfigOutlinePass()` / `syncVisualOverlayTransforms()` / `invalidatePickMeshCache()`。

然后紧跟一次**同步**渲染（不是 rAF，不是标脏）：

```18077:18079:src/composables/useMovieEditor.ts
    if (!viewOnly.value && !isPreviewMode.value) {
      renderViewportFrame();
```

```3722:3735:src/composables/useMovieEditor.ts
  function renderViewportFrame() {
    ...
    if (composer) {
      applyPostProcessing();
      composer.render();
```

这些全部发生在**高亮提交之前**（`selectedNodeId/selectedChapterId` 在 18183–18184 才赋值），也发生在**运镜启动之前**（`applyChapterCameraForNav(ch,"pauseSwitch")` 在 18204–18205 才调用）：

```18183:18206:src/composables/useMovieEditor.ts
      selectedNodeId.value = ch.id;
      selectedChapterId.value = ch.id;
      ...
      if (!keepPlaying) {
        applyChapterCameraForNav(ch, "pauseSwitch");
      } else {
```

后果：

1. Vue 的 DOM 高亮最早也要等整个 handler 返回 → **高亮时延 = 全树外观 + 同步渲染耗时**；
2. `camera.transitioning` 在整个重活期间都是 false → 用例 86「≤80ms 立即读 `transitioning`」在重活 >80ms 时直接不成立；
3. `lastCut` 计入的就是这段同步时间，用例 9/11 热切 50–100ms 只能靠机器足够快。

这是**结构性**问题，不是偶发抖动：暂停分支永远比播放分支多付「整树 hidden/heal + 全量描边重建 + 同步 composer 渲染」。

**判定方式**：暂停后连点 10 章，记录 `lastCut.ms` 与 `window.__qaRenderMaxMs`（代码已埋 `__qaRenderMs/__qaRenderMaxMs`，见 3732–3737）；并用 `performance.now()` 采样点击 → `document.querySelector('.scene-node-row.active')` 变成目标行的间隔。

---

### A-3 行内小播放键「停止」回到段首姿态，时钟停在当下（用例 30，连带 85）

**用例要求**：用例 30「小播放键语义是**从段首开播**，**停止后停在当时时刻**。再行点击另一章才走暂停末帧」。

**现状**

```21376:21394:src/composables/useMovieEditor.ts
    if (isChapterPlaying(ch)) {
      noteEditorPauseIntent();
      clearPresentationResumeTimer();
      chapterAutoNext.value = false;
      chapterPlayTarget.value = null;
      chapterSeekPinId = null;
      clearPlaybackSeekLocks();
      const video = videoEl.value;
      if (video && !video.paused) {
        try {
          video.pause();
        } catch {
          /* ignore */
        }
      }
      stopChapterAnimation();
      applyChapterEditorVisualState(ch);
      return;
    }
```

这条路**没有更新 `currentTime`**（时钟停在停下那一刻），但 `applyChapterEditorVisualState` 是把章节按 **elapsed=0** 重套：

```8138:8146:src/composables/useMovieEditor.ts
    applyChapterModelState(ch, 0, {
      skipOutlineRebuild: false,
      skipOverlaySync: false,
      forceElapsed: 0,
      immediatePresent: true
    });
```

含片段的章更早还会 `resetAllModelsToDefault()` 再 `syncActiveClipViewportPreview({ mode: editingSegMode.value || "start" })`（8117–8125），也就是**整棵模型树闪回默认位姿 + 片段起始预览**。

于是「停止」后：时钟在 T，画面在段首 / bindPose，`video.currentTime` 也在 T（未 seek） → 用例 30 的「停在当时时刻」不符合；用例 85 的三源 / 末帧对账也会出现大分叉。

**判定方式**：暂停 → 点行内播放键 → 等 1.5s → 再点同一行内播放键，读 `currentTime` 与 `inspectPlayback().vis` / 画面；画面明显回段首即成证。

---

### A-4 退出预览后「时钟在段中、镜头在末帧」（用例 8 / 12 / 29 / 61）

**现状**

```22400:22409:src/composables/useMovieEditor.ts
    if (ch) {
      applyChapterEditorVisualState(ch);
      syncChapterForm(ch);
      syncModelSelectionForChapter(ch);
      cutPlaybackToTime(resumeTime, ch, { keepPlaying: wasPlaying });
    }
```

`resumeTime` 是预览所在时刻（可能段中）。但 `cutPlaybackToTime` 的暂停分支**无条件**按末帧取镜头：

```18202:18206:src/composables/useMovieEditor.ts
      lastVideoPlaybackSyncTime = timelineTime;
      currentTime.value = timelineTime;
      if (!keepPlaying) {
        applyChapterCameraForNav(ch, "pauseSwitch");
      }
```

`pauseSwitch` 内部固定用 `chapterLastFrameTime(chapter)` 求 elapsed（8383–8387）。

结果：退出预览（暂停态）后 —— 时钟 / 进度条停在预览那一刻，模型按那一刻套，**镜头却飞到该章末帧机位**；此时 `paused===true`、`atLastFrame===false`。用户随后任何「暂停切章」断言会把这一章判为未落末帧；点同章一次才会被拉回末帧。

另有一处状态泄漏风险：`wasPlaying` 由 `presentationPlaybackSession.intent === "play" || isPlaying.value || media playing` 组合（22364–22368），只要三源里有一个残留 true，退出后就会把「预览里已暂停」带成「编辑页继续播」，此时再切章会走播放分支（段首）而不是末帧。

**判定方式**：预览里播到段中暂停 → 退出预览 → 读 `inspectPlayback()`：`paused===true`、`atLastFrame===false`、`camera.transitioning` 结束后 `position` 应等于该章末帧机位。

---

### A-5 `kickMediaSeek` 放弃 seek 且不重试 → 三源分叉（用例 85 / 71 / 50）

**现状**

```17806:17835:src/composables/useMovieEditor.ts
  function kickMediaSeek(target: number, keepPlaying: boolean) {
    ...
    if (editorUserWantsPaused) keepPlaying = false;
    ...
    if (durationStale || (reloading && video.readyState < HTMLMediaElement.HAVE_METADATA)) {
      if (keepPlaying) { ... }
      return;                       // 不 seek，也不安排重试
    }
    const t = clampVideoTime(target, video);
    if (Math.abs(t - target) > 0.25) {
      pinPlaybackSeekTarget(target, video);
      if (keepPlaying) { ... }
      return;                       // 同上：直接 return
    }
```

`scheduleDeferredMediaSeek` 的重试只覆盖 `reloading / readyState < HAVE_METADATA`（17793–17800），而 `storedDur > mediaDur + 0.25` 这一支是**一次性 return**：`video.currentTime` 永久停在旧值（常见于换视频后 `duration.value` 仍是上一条、或媒体 metadata 报的时长比存储短）。

暂停态下主循环又不会再拿视频回刷时钟：

```4513:4516:src/composables/useMovieEditor.ts
    if (video.paused && playThrough == null) return;
```

于是 `currentTime`（进度条 / `clockTime`）= 目标末帧，`video.currentTime`（PIP 画面）= 旧值，差值可远超用例 85 的 0.3s 门限，且**没有任何自愈路径**（只有用户再点一次触发 seek 才会修）。

**判定方式**：跨视频切章后立刻读 `currentTime`、`clockTime`、`getVideoState().currentTime`；或直接构造「存储时长 > 媒体时长」的场景（上传后改视频文件）复现。

---

### A-6 播放中点段内最右端会串到下一章（用例 1 / 25 / 33 / 41）

**现状**

```156:166:src/components/business/movie-editor/editor-progress-bar.vue
function onSegmentClick(ch: Chapter, e: MouseEvent) {
  ...
  const seekTime = ch.startTime + ratio * (ch.endTime - ch.startTime);
  editor.jumpToChapter(ch, seekTime);
}
```

`jumpToChapter` 播放分支只有展示态才夹到末帧：

```18917:18927:src/composables/useMovieEditor.ts
    } else {
      targetTime = seekTime ?? navChapter.startTime;
      if (presentation) {
        targetTime = Math.max(
          navChapter.startTime,
          Math.min(targetTime, chapterLastFrameTime(navChapter))
        );
      }
    }
```

编辑态「播放中」点 ratio→1 时 `targetTime = endTime`，而区间判定用 `t < endTime`，于是 `getPlaybackChapterAtTime(endTime)` 命中下一章，`getActiveChapterIdForUi` 下一轮解析就变成下一章 → 进度条高亮 / `barLabel` / `uiChapterId` 与刚点的段不一致（用例 1/25 的「三处一致」）。影响面仅段尾 1–2px，但自动化点 100% 位置必现。

---

### A-7 编辑页缺「上一章/下一章」可视化入口（用例 61 / 86）

用例 61/86 把「编辑器上一章/下一章（若有）」列进末帧与运镜矩阵。当前编辑页只有键盘：

```22433:22439:src/composables/useMovieEditor.ts
    if (e.code === "ArrowLeft") {
      e.preventDefault();
      if (hasChapters.value) prevCh();
    }
    if (e.code === "ArrowRight") {
      e.preventDefault();
      if (hasChapters.value) nextCh();
```

`prevCh/nextCh` 本身行为正确（暂停落末帧、播放落段首，18930–18974），但编辑页没有按钮入口。若产品不打算给按钮，用例应明确「编辑页无该入口，用键盘替代」，否则自动化会判「入口缺失」。

---

## 三、`Test.md` 自身需要先统一的点

### B-1 播放切章运镜时长：用例 57 与 86/97 互相打脸

- 用例 57：「**播放切章**：仍走短过渡（**约 0.08s**），不得套用暂停那条 0.5s 运镜」
- 用例 86：「播放切章同样按 `transitionSec` 运镜到新段该时刻镜头，**禁止再走 0.08s 瞬切**」「禁止 `dur <= 0.12s`」
- 用例 97/99 同 86。

当前实现既不是 0.08s 瞬切，也不是「章节运镜」（见 A-1）。**必须先定口径**，否则 A-1 的修法会撞另一条用例。

### B-2 用例 72「暂停点进度条父段」的映射口径

用例 72：「暂停点进度条父段，**允许**映射到当前时间对应子章，但必须 `atLastFrame` 且画面为**映射后那一章**的终点」。
当前实现是「点父段 → 父章末帧」（`jumpToChapter` 暂停分支直接 `chapterLastFrameTime(ch)`，18913–18916），不做子章映射。若父段覆盖子章区间（如 03-电池PACK / 电池），父段末帧机位与「点击时间对应子章末帧」不是同一画面。要么用例明确「父段一律父章末帧」，要么实现按点击时间映射。

### B-3 暂停同章连点会反复重放飞运镜

用例 76 只要求「10/10 `atLastFrame`、`fillPct≥98`、连点不得变成播放」，这条是满足的。但每次连点都会重新 `animCam(..., transitionSec)`（8382–8403）并重跑整树外观，观感上「镜头每点一次就从当前位置重新起飞」，属手感缺陷（与 97/98「连续切」体验目标相悖），用例没有对应的「同章连点不重放飞运镜」断言。

---

## 四、部分符合但有前提

| 用例 | 现状 | 前提/缺口 |
| :-- | :-- | :-- |
| 2 / 24 / 26 / 40 / 61 / 67 / 76 末帧落点 | `chapterLastFrameTime = max(start, end - 0.02 - 0.001)`，与用例「`end - 0.02 - 0.001`」逐字一致；`jumpToChapter` 暂停分支、`seekToTimelineTime` 暂停分支、`seekTrack` 空白轨都收敛到它 | 落点正确，但「≤100ms 上屏」受 A-2 影响 |
| 86 暂停运镜时长 | `getChapterCameraSwitchDuration = max(0.1, transitionSec)`，`animCam` 从当前镜头起步，`pauseSwitchCameraActive` + `camTrans.dur` 可被探针读到 | 除 A-2 的「≤80ms 立即」外符合 |
| 73 名称/播放键分轨 | 名称走 `selectSceneNode → applyChapter`（暂停→末帧、播放→段首），播放键 `@click.stop` 走 `toggleChapterPlayback` | 分轨正确；但「停止」语义见 A-3 |
| 78 videoOnlyMode | 点视频节点 `videoOnlyMode=true` + `applyVideoNodePlayback`；点动画 `applyChapter` 内 `videoOnlyMode=false` + 末帧 | 符合 |
| 31 / 69 搜索 | 父命中通过 `markDescendants` 带出子孙；无匹配 → `visible` 空集 → 列表空；清空恢复 | 符合 |
| 50 同视频免刷新 | `ensureVideoBound` 用「已绑定同 key」短路，不重建 src | 符合（跨视频才重新绑定） |
| 79 倍速 | 墙钟 `dt * playbackRate`（7009–7022），`video.playbackRate` 同步 | 符合；暂停末帧与倍速无关 |
| 81 触控双事件 | `pointerup` 先 seek 并 `suppressTrackClickUntil = now + 500`，`click` 被抑制；`.prog-seg` 上两种事件都提前 return | 符合 |
| 93 点播放 ≤300ms | `togglePlay` 同步置 `isPlaying=true`，按钮 title 绑 `playbackClock.playing` | 符合（依赖 rAF 正常） |
| 92 进度条不跳秒 | `advancePlayThroughClock` 每帧 `min(0.05, dt)` 推进并按倍速缩放 | 符合 |
| 74 删除防误触 | `deleteSceneNode` 走 `ElMessageBox.confirm` | 符合 |
| 5 / 49 前置状态/多片段 | 暂停切章按 `elapsed = 末帧 - start` 采样 `pbWindows`（10442–10500），多片段按各自窗口插值 | 符合（前提是 `ensurePlaybackCache` 成功） |

---

## 五、已逐条核对为「符合」的编辑页用例

1（落点）、2（落点，非耗时）、3（四类样本均可表达）、4（暂停终点 / 播放插值）、5、10（`startPlayThroughClock(currentTime)` 接续）、19 / 65（digest 可复现，末帧同一 `elapsed`）、20 / 22 / 23、24 / 25 / 26 / 27、32 / 33 / 40 / 41（`isSceneNodeSelected` 单高亮 + `getActiveChapterIdForUi` 单源）、30（开播半段）、31、48（预览隐藏 gizmo/actions）、49、50、54（编辑页 `videoIsMuted` 恒 false）、55 / 56、57（暂停半段）、58（`editorInitializing` 门闸 + boot gate）、60、66（`applyChapterHiddenNodes` 保证配置可见根不藏）、67、68、69、71（`chapterLastFrameTime` 父/子分别计算）、73、74、76、77、78、79、81、83（共享模型按基线表）、85（正常路径）、92、93。

---

## 六、建议的最小验证顺序（把清单变成可执行证据）

1. **A-1**：播放态点两章，≤80ms 读 `camera`；再点 `hasCamera===false` 的章，比对切前/切中/切后 `position`。→ 一条就能定 28/57/86/97/99。
2. **A-2**：暂停态连点 10 章，记录 `lastCut.ms`、`__qaRenderMaxMs`、高亮上屏时刻。→ 定 2/9/11/86/98。
3. **A-3**：行内播放 1.5s → 停止 → 截图 + `currentTime` + `vis`。→ 定 30/85。
4. **A-4**：预览播到段中暂停 → 退出预览 → `paused` / `atLastFrame` / `camera.position`。→ 定 8/12/29。
5. **A-5**：换视频后立刻切章，读三源时间。→ 定 85。
6. **A-6**：播放态把段点到 100% 位置，读 `barLabel` / `selectedRowName` / `uiChapterId`。→ 定 1/25。

> 本文档只做静态核对，未修改任何业务代码。A-1 / A-3 是代码路径级冲突，动实现前建议先按 B-1 统一运镜时长口径。

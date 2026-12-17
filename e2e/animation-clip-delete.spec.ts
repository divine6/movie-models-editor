import { expect, test } from "@playwright/test";

import {
  apiAvailable,
  createScene,
  deleteScene,
  loadSceneInEditor,
  PRESENTATION_VIDEO_FIXTURE,
  PRESENTATION_VIDEO_DURATION
} from "./helpers/scene-test-api";

const CLIP_LEN = 2.5;
const CLIP_COUNT = 4;

/** 4 个连续片段（每段一个模型姿态 + 运镜），用于删除中间片段后的顺序回归 */
function clipsScenePayload(title: string) {
  const now = new Date().toISOString();
  const suffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const videoId = `vid_clip_${suffix}`;
  const animId = `anim_clip_${suffix}`;
  const modelId = `model_clip_${suffix}`;

  const clips = Array.from({ length: CLIP_COUNT }, (_, i) => ({
    id: `clip_${i + 1}_${suffix}`,
    name: `片段 ${i + 1}`,
    start: i * CLIP_LEN,
    end: (i + 1) * CLIP_LEN,
    pauseTime: 0,
    animTime: CLIP_LEN,
    camera: {
      position: [i * 0.5, 1.5, 4],
      target: [0, 0, 0],
      fov: 50,
      transitionSec: 0
    },
    targets: [
      {
        modelId,
        nodeId: null,
        easing: "linear",
        pivot: "center",
        pauseTime: 0,
        animTime: CLIP_LEN,
        startPos: [i, 0, 0],
        endPos: [i, 2, 0],
        startScale: 1,
        endScale: 1,
        startRot: [0, 0, 0],
        endRot: [0, 90, 0]
      }
    ]
  }));

  return {
    title,
    schemaVersion: 2,
    videoSrc: PRESENTATION_VIDEO_FIXTURE,
    videoDuration: PRESENTATION_VIDEO_DURATION,
    videoWidth: 640,
    videoHeight: 360,
    videoDisplayWidth: 640,
    testModelId: modelId,
    nodes: [
      {
        id: videoId,
        projectId: "e2e",
        name: "片段删除测试视频",
        type: "video",
        sortOrder: 0,
        videoSrc: PRESENTATION_VIDEO_FIXTURE,
        videoDuration: PRESENTATION_VIDEO_DURATION,
        videoWidth: 640,
        videoHeight: 360,
        videoDisplayWidth: 640,
        createdAt: now,
        updatedAt: now
      },
      {
        id: animId,
        projectId: "e2e",
        name: "片段删除测试动画",
        type: "animation",
        parentId: videoId,
        sortOrder: 0,
        subtitle: "",
        startTime: 0,
        endTime: CLIP_LEN * CLIP_COUNT,
        color: "#409eff",
        camera: {
          position: [0, 1.5, 4],
          target: [0, 0, 0],
          fov: 50,
          transitionSec: 0
        },
        modelConfigs: {
          [modelId]: {
            visible: true,
            posOffset: [0, 0, 0],
            scale: 1,
            highlight: false,
            outline: false,
            animation: false
          }
        },
        clips,
        createdAt: now,
        updatedAt: now
      }
    ],
    subtitles: [],
    models: [
      {
        id: modelId,
        projectId: "e2e",
        name: "片段顺序测试立方体",
        type: "cube",
        color: "#409eff",
        groundY: 0,
        basePosition: [0, 0, 0],
        createdAt: now,
        updatedAt: now
      }
    ],
    sceneSettings: {}
  };
}

async function openClipTimeline(
  page: import("@playwright/test").Page,
  videoId: string,
  animId: string
) {
  const timeline = page.locator('[data-testid="animation-timeline"]');
  if (!(await timeline.isVisible().catch(() => false))) {
    const videoRow = page.locator(`[data-node-id="${videoId}"]`);
    const toggle = videoRow.locator(".scene-node-toggle");
    if (await toggle.count()) {
      const label = (await toggle.innerText().catch(() => "")).trim();
      if (label.includes("▸")) await toggle.click();
    }
    await page.locator(`[data-node-id="${animId}"]`).click({ timeout: 20000 });
  }
  await timeline.waitFor({ state: "visible", timeout: 30000 });
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="animation-timeline"] .at-chip').length > 0,
    undefined,
    { timeout: 30000 }
  );
  return timeline;
}

async function readClipRanges(page: import("@playwright/test").Page) {
  return page.$$eval('[data-testid="animation-timeline"] .at-chip', els =>
    els.map(el => ({
      idx: el.querySelector(".at-chip-idx")?.textContent?.trim() || "",
      range: el.getAttribute("title") || ""
    }))
  );
}

test.describe("animation clip removal", () => {
  test.beforeEach(async ({ request }) => {
    test.skip(!(await apiAvailable(request)), "movie-models-server not running on :4000");
  });

  test("删除中间片段后剩余片段时间窗合拢且按顺序播放", async ({ page, request }) => {
    test.setTimeout(180000);
    const payload = clipsScenePayload(`E2E Clip Delete ${Date.now()}`);
    const animId = payload.nodes[1].id as string;
    const videoId = payload.nodes[0].id as string;
    const created = await createScene(request, payload);
    const code = created.code as string;

    try {
      await loadSceneInEditor(page, code);
      const timeline = await openClipTimeline(page, videoId, animId);

      // 初始：4 段连续时间窗
      expect(await readClipRanges(page)).toEqual([
        { idx: "1", range: "0.0–2.5s" },
        { idx: "2", range: "2.5–5.0s" },
        { idx: "3", range: "5.0–7.5s" },
        { idx: "4", range: "7.5–10.0s" }
      ]);

      // 删除中间第 2 段
      await timeline.locator(".at-chip").nth(1).locator(".at-chip-x").click();
      await page.locator(".el-message-box__btns .el-button--primary").click();
      await expect(timeline.locator(".at-chip")).toHaveCount(3);

      // 删除点之后的片段整体前移，时间窗不能留下空档
      expect(await readClipRanges(page)).toEqual([
        { idx: "1", range: "0.0–2.5s" },
        { idx: "2", range: "2.5–5.0s" },
        { idx: "3", range: "5.0–7.5s" }
      ]);

      const probe = await page.evaluate(() =>
        (window as any).__movieEditorTest?.inspectPlayback?.()
      );
      const chapter = (probe?.chapters || []).find(
        (c: { name?: string }) => c.name === "片段删除测试动画"
      );
      expect(chapter?.clipCount).toBe(3);

      // 播放：高亮必须按 1 → 2 → 3 依次推进（不能跳段/倒序）
      await page.evaluate(durationMs => {
        const seen: string[] = [];
        (window as any).__clipPlayOrder = seen;
        const start = performance.now();
        const tick = () => {
          const chip = document.querySelector(
            '[data-testid="animation-timeline"] .at-chip.is-playing .at-chip-idx'
          );
          const idx = chip?.textContent?.trim() || "";
          if (idx && seen[seen.length - 1] !== idx) seen.push(idx);
          if (performance.now() - start < durationMs) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }, CLIP_LEN * 3 * 1000 + 600);
      await page.locator('[data-testid="animation-timeline"] .at-btn-play').click();
      await page.waitForTimeout(CLIP_LEN * 3 * 1000 + 1200);
      const order = await page.evaluate(() => (window as any).__clipPlayOrder as string[]);
      expect(order).toEqual(["1", "2", "3"]);

      // 播完回到第一段预览，不留“播放中”状态
      await expect(timeline.locator(".at-chip.is-playing")).toHaveCount(0, { timeout: 15000 });
    } finally {
      await deleteScene(request, code);
    }
  });
});

import { expect, test } from "@playwright/test";

import {
  apiAvailable,
  createScene,
  deleteScene,
  loadSceneInEditor,
  PRESENTATION_VIDEO_DURATION,
  PRESENTATION_VIDEO_FIXTURE,
  readEditorTestState
} from "./helpers/scene-test-api";

function sharedPipScenePayload(title: string) {
  const now = new Date().toISOString();
  const suffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const videoId = `vid_pip_${suffix}`;
  const anim1 = `anim_pip_1_${suffix}`;
  const anim2 = `anim_pip_2_${suffix}`;
  return {
    title,
    schemaVersion: 2,
    videoSrc: PRESENTATION_VIDEO_FIXTURE,
    videoDuration: PRESENTATION_VIDEO_DURATION,
    videoWidth: 640,
    videoHeight: 360,
    nodes: [
      {
        id: videoId,
        projectId: "e2e",
        name: "UB-T021: PACK",
        type: "video",
        sortOrder: 0,
        videoSrc: PRESENTATION_VIDEO_FIXTURE,
        videoDuration: PRESENTATION_VIDEO_DURATION,
        videoWidth: 640,
        videoHeight: 360,
        videoDisplayWidth: 0,
        createdAt: now,
        updatedAt: now
      },
      {
        id: anim1,
        projectId: "e2e",
        name: "片段1",
        type: "animation",
        parentId: videoId,
        sortOrder: 0,
        subtitle: "",
        startTime: 0,
        endTime: 6,
        color: "#409eff",
        camera: {
          position: [0, 2, 5],
          target: [0, 0, 0],
          fov: 50,
          transitionSec: 0.5
        },
        modelConfigs: {},
        createdAt: now,
        updatedAt: now
      },
      {
        id: anim2,
        projectId: "e2e",
        name: "片段2",
        type: "animation",
        parentId: videoId,
        sortOrder: 1,
        subtitle: "",
        startTime: 6,
        endTime: PRESENTATION_VIDEO_DURATION,
        color: "#409eff",
        camera: {
          position: [0, 2, 5],
          target: [0, 0, 0],
          fov: 50,
          transitionSec: 0.5
        },
        modelConfigs: {},
        createdAt: now,
        updatedAt: now
      }
    ],
    subtitles: [],
    models: [],
    sceneSettings: {}
  };
}

async function readPipBox(page: import("@playwright/test").Page) {
  const group = page.locator(".pip-group");
  await expect(group).toBeVisible();
  const box = await group.boundingBox();
  if (!box) throw new Error("pip group has no bounding box");
  return { width: Math.round(box.width), left: Math.round(box.x), top: Math.round(box.y) };
}

test.describe("editor video pip layout shared per video", () => {
  test.beforeEach(async ({ request }) => {
    test.skip(!(await apiAvailable(request)), "movie-models-server not running on :4000");
  });

  test("resizing pip syncs to all animation clips under the same video", async ({ page, request }) => {
    test.setTimeout(180000);
    const created = await createScene(request, sharedPipScenePayload(`E2E Pip ${Date.now()}`));
    const code = created.code as string;

    try {
      await loadSceneInEditor(page, code);
      const videoRow = page.locator('[data-testid="scene-node-video"]').filter({ hasText: "UB-T021: PACK" });
      await expect(videoRow).toBeVisible();
      await videoRow.click({ timeout: 15000 });
      await expect(page.locator(".pip-group")).toBeVisible({ timeout: 15000 });

      // 等视频元数据落定，视频框稳定后再读取
      await page.waitForFunction(() => {
        const v = document.querySelector(".pip-group video") as HTMLVideoElement | null;
        return !!v && v.readyState >= 1 && v.videoWidth > 0;
      });
      const before = await readPipBox(page);

      // 拖拽左边缘缩放把手向左拉宽
      const handle = page.locator(".pip-resize-handle");
      const hb = await handle.boundingBox();
      if (!hb) throw new Error("resize handle has no bounding box");
      const startX = hb.x + hb.width / 2;
      const startY = hb.y + hb.height / 2;
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(startX - 120, startY, { steps: 10 });
      await page.mouse.up();
      await page.waitForTimeout(300);

      const afterResize = await readPipBox(page);
      expect(afterResize.width).toBeGreaterThan(before.width + 80);

      // 切换到同一视频下的片段2：视频框保持调整后的尺寸和位置
      const anim2Row = page.locator('[data-testid="scene-node-animation"]').filter({ hasText: "片段2" });
      await anim2Row.click({ timeout: 15000 });
      await page.waitForTimeout(600);
      const onClip2 = await readPipBox(page);
      expect(onClip2.width).toBe(afterResize.width);
      expect(onClip2.left).toBe(afterResize.left);
      expect(onClip2.top).toBe(afterResize.top);

      // 切回片段1：仍然一致
      const anim1Row = page.locator('[data-testid="scene-node-animation"]').filter({ hasText: "片段1" });
      await anim1Row.click({ timeout: 15000 });
      await page.waitForTimeout(600);
      const onClip1 = await readPipBox(page);
      expect(onClip1.width).toBe(afterResize.width);
      expect(onClip1.left).toBe(afterResize.left);
      expect(onClip1.top).toBe(afterResize.top);

      // 布局只存在视频节点上，不落在各动画片段上
      const state = await readEditorTestState(page);
      const nodes = (state?.nodes ?? []) as Array<Record<string, any>>;
      const videoNode = nodes.find(n => n.type === "video" && n.name === "UB-T021: PACK");
      expect(videoNode?.videoDisplayWidth).toBe(afterResize.width);
      expect(typeof videoNode?.videoDisplayWidthRatio).toBe("number");
      for (const anim of nodes.filter(n => n.type === "animation")) {
        expect(anim.videoDisplayWidth).toBeUndefined();
        expect(anim.videoDisplayWidthRatio).toBeUndefined();
        expect(anim.videoDisplayLeft).toBeUndefined();
        expect(anim.videoDisplayTop).toBeUndefined();
      }
    } finally {
      await deleteScene(request, code);
    }
  });
});

import { expect, test } from "@playwright/test";

import {
  DEFAULT_CAMERA,
  PRESENTATION_VIDEO_DURATION,
  PRESENTATION_VIDEO_FIXTURE,
  apiAvailable,
  createScene,
  deleteScene,
  loadSceneInEditor
} from "./helpers/scene-test-api";

function subtitleScenePayload(title: string) {
  const now = new Date().toISOString();
  const videoId = "vid_sub_color";
  const animId = "anim_sub_color";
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
        name: "字幕测试视频",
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
        name: "字幕测试动画",
        type: "animation",
        parentId: videoId,
        sortOrder: 0,
        subtitle: "",
        startTime: 0,
        endTime: PRESENTATION_VIDEO_DURATION,
        color: "#409eff",
        camera: { ...DEFAULT_CAMERA },
        modelConfigs: {},
        createdAt: now,
        updatedAt: now
      }
    ],
    subtitles: [
      {
        id: "sub_color_1",
        projectId: "e2e",
        parentNodeId: animId,
        startTime: 1,
        endTime: 8,
        text: "字幕颜色测试",
        color: "#ffffff",
        backgroundColor: "transparent",
        displayMode: "fadeIn",
        createdAt: now,
        updatedAt: now
      }
    ],
    models: [],
    sceneSettings: {}
  };
}

test.describe("subtitle editor", () => {
  test.beforeEach(async ({ request }) => {
    const ok = await apiAvailable(request);
    test.skip(!ok, "movie-models-server not running on :4000");
  });

  test("confirming subtitle text color updates the subtitle on the paused frame", async ({ page, request }) => {
    test.setTimeout(180000);
    const created = await createScene(request, subtitleScenePayload(`E2E Sub Color ${Date.now()}`));
    const code = created.code as string;
    try {
      await loadSceneInEditor(page, code);
      await page.locator('[data-node-id="anim_sub_color"]').click({ timeout: 15000 });
      await page.locator(".right-tab").filter({ hasText: "字幕" }).click();
      const item = page.locator(".subtitle-item").first();
      await expect(item).toBeVisible();
      await item.click();

      await page.evaluate(() => {
        const v = document.querySelector("video") as HTMLVideoElement;
        v.currentTime = 2;
      });
      await page.waitForTimeout(800);
      const sub = page.locator(".viewport-subtitle");
      await expect(sub).toBeVisible();
      await expect(sub).toHaveCSS("color", "rgb(255, 255, 255)");

      await page.locator(".subtitle-form-field--color").first().locator(".el-color-picker__trigger").click();
      await page.waitForTimeout(300);
      const popper = page.locator(".el-color-dropdown:visible").last();
      const hexInput = popper.locator("input").first();
      await hexInput.fill("#ff0000");
      await hexInput.press("Enter");
      await page.waitForTimeout(300);
      await popper.locator(".el-color-dropdown__btns button").last().click();
      await page.waitForTimeout(300);

      await page.getByRole("button", { name: /确认修改/ }).click();
      await page.waitForTimeout(600);

      await expect(sub).toBeVisible();
      await expect(sub).toHaveCSS("color", "rgb(255, 0, 0)");
      await expect(sub).toHaveText("字幕颜色测试");
      // 字幕列表编辑框内文字保持默认白色，不跟字幕颜色变化
      await expect(page.locator(".subtitle-item-text")).toHaveCSS("color", "rgb(255, 255, 255)");

      // 离开字幕时间范围后再回到区间，同一字幕应再次显示并保留新颜色
      await page.evaluate(() => {
        const v = document.querySelector("video") as HTMLVideoElement;
        v.currentTime = 9;
        v.dispatchEvent(new Event("timeupdate"));
      });
      await page.waitForTimeout(300);
      await expect(sub).toBeHidden();
      await page.evaluate(() => {
        const v = document.querySelector("video") as HTMLVideoElement;
        v.currentTime = 2;
        v.dispatchEvent(new Event("timeupdate"));
      });
      await page.waitForTimeout(300);
      await expect(sub).toBeVisible();
      await expect(sub).toHaveCSS("color", "rgb(255, 0, 0)");
      await expect(sub).toHaveText("字幕颜色测试");
    } finally {
      await deleteScene(request, code);
    }
  });
});

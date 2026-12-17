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

const ANIMATION_COUNT = 5;

function multiAnimationSubtitleScenePayload(title: string) {
  const now = new Date().toISOString();
  const videoId = "vid_sub_multi";
  const animations = Array.from({ length: ANIMATION_COUNT }, (_, index) => {
    const id = `anim_sub_multi_${index + 1}`;
    return {
      id,
      projectId: "e2e",
      name: `字幕动画 ${index + 1}`,
      type: "animation",
      parentId: videoId,
      sortOrder: index,
      subtitle: "",
      startTime: 0,
      endTime: PRESENTATION_VIDEO_DURATION,
      color: "#409eff",
      camera: { ...DEFAULT_CAMERA },
      modelConfigs: {},
      createdAt: now,
      updatedAt: now
    };
  });
  const subtitles = animations.map((anim, index) => ({
    id: `sub_multi_${index + 1}`,
    projectId: "e2e",
    parentNodeId: anim.id,
    startTime: 0,
    endTime: PRESENTATION_VIDEO_DURATION,
    text: `字幕 ${index + 1}`,
    color: "#ffffff",
    backgroundColor: "transparent",
    displayMode: "fadeIn",
    createdAt: now,
    updatedAt: now
  }));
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
        name: "多动画字幕视频",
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
      ...animations
    ],
    subtitles,
    models: [],
    sceneSettings: {}
  };
}

async function expandVideoNode(page: import("@playwright/test").Page) {
  const toggle = page.locator('[data-node-id="vid_sub_multi"] .scene-node-toggle');
  if (await toggle.count()) {
    const expanded = await toggle.getAttribute("aria-expanded");
    if (expanded !== "true") await toggle.click();
  }
  await expect(page.locator('[data-node-id="anim_sub_multi_1"]')).toBeVisible({ timeout: 5000 });
}

async function pickSubtitleTextColor(page: import("@playwright/test").Page, hex: string) {
  await page.locator(".subtitle-form-field--color").first().locator(".el-color-picker__trigger").click();
  await page.waitForTimeout(250);
  const popper = page.locator(".el-color-dropdown:visible").last();
  const hexInput = popper.locator("input").first();
  await hexInput.fill(hex);
  await hexInput.press("Enter");
  await page.waitForTimeout(200);
  await popper.locator(".el-color-dropdown__btns button").last().click();
  await page.waitForTimeout(200);
}

test.describe("subtitle editing state", () => {
  test.beforeEach(async ({ request }) => {
    test.skip(!(await apiAvailable(request)), "movie-models-server not running on :4000");
  });

  test("video node selection keeps subtitle editor readonly, animation node is editable", async ({
    page,
    request
  }) => {
    test.setTimeout(180000);
    const created = await createScene(
      request,
      multiAnimationSubtitleScenePayload(`E2E Sub Readonly ${Date.now()}`)
    );
    const code = created.code as string;
    try {
      await loadSceneInEditor(page, code);
      await expandVideoNode(page);
      await page.locator(".right-tab").filter({ hasText: "字幕" }).click();

      await page.locator('[data-node-id="vid_sub_multi"]').click({ timeout: 15000 });
      await expect(page.locator(".subtitle-form-field--text textarea")).toBeDisabled();
      await expect(page.locator(".subtitle-submit-btn")).toBeDisabled();
      await expect(page.locator(".subtitle-form-title")).toContainText("添加字幕");
      await page.locator(".subtitle-form-field--color .el-color-picker__trigger").first().click({ force: true });
      await page.waitForTimeout(250);
      await expect(page.locator(".el-color-dropdown:visible")).toHaveCount(0);

      await page.locator('[data-node-id="anim_sub_multi_1"]').click();
      await expect(page.locator(".subtitle-form-field--text textarea")).toBeEnabled();
      await expect(page.locator(".subtitle-submit-btn")).toBeEnabled();
      await expect(page.locator(".subtitle-item")).toHaveCount(1);
    } finally {
      await deleteScene(request, code);
    }
  });

  test("switching among 5+ animations resets subtitle editing and every subtitle color can be updated", async ({
    page,
    request
  }) => {
    test.setTimeout(240000);
    const created = await createScene(
      request,
      multiAnimationSubtitleScenePayload(`E2E Sub Multi Color ${Date.now()}`)
    );
    const code = created.code as string;
    const colors = ["#ff0000", "#00ff00", "#0000ff", "#ff00ff", "#00ffff"];
    const expectedRgb = ["rgb(255, 0, 0)", "rgb(0, 255, 0)", "rgb(0, 0, 255)", "rgb(255, 0, 255)", "rgb(0, 255, 255)"];
    try {
      await loadSceneInEditor(page, code);
      await expandVideoNode(page);
      await page.locator(".right-tab").filter({ hasText: "字幕" }).click();

      for (let i = 0; i < ANIMATION_COUNT; i++) {
        const animId = `anim_sub_multi_${i + 1}`;
        await page.locator(`[data-node-id="${animId}"]`).click({ timeout: 15000 });
        await page.waitForTimeout(500);

        // 切换动画后编辑态已重置，不会把上一条字幕的编辑带到当前节点
        await expect(page.locator(".subtitle-form-title")).toContainText("添加字幕");
        await expect(page.locator(".subtitle-item")).toHaveCount(1);

        if (i === 0) {
          // 先把旧字幕点入编辑态，再切到下一个动画验证会重置
          await page.locator(".subtitle-item").first().click();
          await expect(page.locator(".subtitle-form-title")).toContainText("编辑字幕");
          await page.locator(`[data-node-id="anim_sub_multi_2"]`).click();
          await page.waitForTimeout(300);
          await expect(page.locator(".subtitle-form-title")).toContainText("添加字幕");
          await page.locator(`[data-node-id="${animId}"]`).click();
          await page.waitForTimeout(300);
        }

        await page.locator(".subtitle-item").first().click();
        await pickSubtitleTextColor(page, colors[i]);
        await page.getByRole("button", { name: /确认修改/ }).click();
        await page.waitForTimeout(400);

        await expect(page.locator(".subtitle-item-text")).toHaveText(`字幕 ${i + 1}`);
        await expect(page.locator(".subtitle-item-text")).toHaveCSS("color", "rgb(255, 255, 255)");

        // 暂停帧上的字幕颜色应实时更新
        await page.evaluate(() => {
          const v = document.querySelector("video") as HTMLVideoElement;
          if (!v) return;
          v.currentTime = 1;
          v.dispatchEvent(new Event("timeupdate"));
        });
        await page.waitForTimeout(500);
        const sub = page.locator(".viewport-subtitle");
        await expect(sub).toBeVisible();
        await expect(sub).toHaveText(`字幕 ${i + 1}`);
        await expect(sub).toHaveCSS("color", expectedRgb[i]);
      }
    } finally {
      await deleteScene(request, code);
    }
  });
});

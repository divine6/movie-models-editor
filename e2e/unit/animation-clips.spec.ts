import { expect, test } from "@playwright/test";

import {
  cloneAnimationClip,
  compactClipsAfterRemoval,
  findActiveClipAtElapsed,
  projectClipsToModelAnimConfigs,
  rebuildClipAbsoluteTimes
} from "../../src/composables/movie-editor/utils/animationClips";
import type { AnimationClip, ModelConfig, ProjectDetail } from "../../src/interface/project";
import { ensureProjectNodes } from "../../src/utils/sceneMigration";

test.describe("animation clip normalization", () => {
  test("preserves explicit zero clip and target durations", () => {
    const clip: AnimationClip = {
      id: "instant",
      name: "instant",
      start: 0,
      end: 0,
      pauseTime: 0,
      animTime: 0,
      camera: {
        position: [1, 2, 3],
        target: [0, 0, 0],
        fov: 45,
        transitionSec: 0
      },
      targets: [
        {
          modelId: "m1",
          nodeId: null,
          pauseTime: 0,
          animTime: 0,
          startPos: [0, 0, 0],
          endPos: [3, 2, 1],
          startScale: 1,
          endScale: 2,
          startRot: [0, 0, 0],
          endRot: [10, 20, 30]
        }
      ]
    };

    const clips = [cloneAnimationClip(clip)];
    rebuildClipAbsoluteTimes(clips);
    expect(clips[0]).toMatchObject({ start: 0, end: 0, pauseTime: 0, animTime: 0 });
    expect(clips[0].camera?.transitionSec).toBe(0);

    const configs = new Map<string, ModelConfig>();
    projectClipsToModelAnimConfigs(
      clips,
      (modelId, nodeId) => {
        const key = `${modelId}|${nodeId ?? ""}`;
        let config = configs.get(key);
        if (!config) {
          config = {
            visible: true,
            posOffset: [0, 0, 0],
            scale: 1,
            highlight: false,
            outline: false,
            animation: false
          };
          configs.set(key, config);
        }
        return config;
      },
      () => undefined
    );

    const segment = configs.get("m1|")?.animConfig?.segments[0];
    expect(segment).toMatchObject({
      start: 0,
      end: 0,
      pauseTime: 0,
      animTime: 0,
      endPos: [3, 2, 1],
      endScale: 2,
      endRot: [10, 20, 30]
    });
  });

  test("deleting a middle clip collapses its window and keeps the remaining order", () => {
    const makeClip = (id: string, start: number, end: number): AnimationClip => ({
      id,
      name: id,
      start,
      end,
      pauseTime: 0,
      animTime: end - start,
      camera: {
        position: [0, 1, 4],
        target: [0, 0, 0],
        fov: 50,
        transitionSec: 0
      },
      targets: []
    });

    // 四个连续片段：0–2 / 2–4 / 4–6 / 6–8
    const clips = [
      makeClip("c1", 0, 2),
      makeClip("c2", 2, 4),
      makeClip("c3", 4, 6),
      makeClip("c4", 6, 8)
    ];
    rebuildClipAbsoluteTimes(clips);

    // 模拟 removeAnimationClip：删掉中间第 2 段并按被删时长前移后续片段
    const removedIdx = 1;
    const removed = clips[removedIdx];
    const removedDuration = (removed.end ?? 0) - (removed.start ?? 0);
    clips.splice(removedIdx, 1);
    compactClipsAfterRemoval(clips, removedIdx, removedDuration);
    rebuildClipAbsoluteTimes(clips);

    expect(clips.map(c => [c.id, c.start, c.end])).toEqual([
      ["c1", 0, 2],
      ["c3", 2, 4],
      ["c4", 4, 6]
    ]);
    // 播放顺序必须跟着时间窗依次推进：不留空档、不跳到最后一段
    expect(clips.map(c => findActiveClipAtElapsed(clips, c.start! + 0.5)?.id)).toEqual([
      "c1",
      "c3",
      "c4"
    ]);
    // 被删片段原先占用的 [2,4) 现在由后一段接管
    expect(findActiveClipAtElapsed(clips, 2.01)?.id).toBe("c3");
    expect(findActiveClipAtElapsed(clips, 4.01)?.id).toBe("c4");
  });

  test("deleting the first clip shifts the rest back to zero without overlap", () => {
    const makeClip = (id: string, start: number, end: number): AnimationClip => ({
      id,
      name: id,
      start,
      end,
      pauseTime: 0,
      animTime: end - start,
      targets: []
    });
    const clips = [makeClip("c1", 0, 1.5), makeClip("c2", 1.5, 3), makeClip("c3", 3, 4.5)];
    rebuildClipAbsoluteTimes(clips);

    const removedDuration = (clips[0].end ?? 0) - (clips[0].start ?? 0);
    clips.splice(0, 1);
    compactClipsAfterRemoval(clips, 0, removedDuration);
    rebuildClipAbsoluteTimes(clips);

    expect(clips.map(c => [c.id, c.start, c.end])).toEqual([
      ["c2", 0, 1.5],
      ["c3", 1.5, 3]
    ]);
  });

  test("migrates legacy chapters when a v2 payload has an empty nodes array", () => {
    const project: ProjectDetail = {
      id: "legacy-empty-v2",
      title: "legacy",
      videoSrc: "/video.mp4",
      videoDuration: 5,
      videoWidth: 640,
      videoHeight: 360,
      videoDisplayWidth: 640,
      createdAt: "",
      updatedAt: "",
      schemaVersion: 2,
      nodes: [],
      models: [],
      subtitles: [],
      chapters: [
        {
          id: "legacy-animation",
          projectId: "legacy-empty-v2",
          name: "legacy animation",
          type: "animation",
          sortOrder: 0,
          subtitle: "",
          startTime: 0,
          endTime: 5,
          color: "#409eff",
          camera: { position: [0, 0, 5], target: [0, 0, 0], fov: 50 },
          modelConfigs: {},
          createdAt: "",
          updatedAt: ""
        }
      ]
    };

    const normalized = ensureProjectNodes(project)!;
    expect(normalized.nodes.some(node => node.type === "video")).toBe(true);
    expect(normalized.nodes.some(node => node.id === "legacy-animation")).toBe(true);
  });
});

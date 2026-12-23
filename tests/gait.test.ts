// Checks that generated walks obey the rules an animator would check by eye.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createWalk, sample, SIZES, type WalkSettings } from "../app/motion/gait.ts";
import type { ChannelName, Part, Walk } from "../app/rigged/walk.ts";

const curve = (w: Walk, part: Part, channel: ChannelName) => {
  const keys = w.channels.find((c) => c.part === part && c.channel === channel)!.keys;
  return (frame: number) => sample(keys, frame, w.fps);
};

const settings: WalkSettings[] = [
  ...SIZES.map((size) => ({ size })),
  { stride: 0.6 }, { stride: 1.4 }, { bounce: 0.5 }, { bounce: 1.5 }, { stride: 1.4, bounce: 0.5 }, { stride: 1.4, bounce: 1.5 },
];

for (const s of settings) {
  test(`walk rules hold for ${JSON.stringify(s)}`, () => {
    const w = createWalk(s);
    const hip = curve(w, "torso", "y");
    const step = w.cycleFrames / 2;
    for (const side of ["left", "right"] as const) {
      const x = curve(w, `${side}_leg`, "x"), y = curve(w, `${side}_leg`, "y");
      for (let f = 0; f < w.cycleFrames; f += 0.25) {
        const reach = Math.hypot(x(f), 1 - hip(f) + y(f));
        assert.ok(reach <= 1.0001, `${side} leg overstretches at frame ${f}: ${reach.toFixed(3)}`);
        assert.ok(y(f) <= 0.0001, `${side} foot goes through the floor at frame ${f}`);
      }
      const start = side === "left" ? 0 : step;
      const speeds = Array.from({ length: Math.floor(step) - 1 }, (_, i) => x(start + i + 1) - x(start + i));
      assert.ok(Math.max(...speeds) - Math.min(...speeds) < 1e-4, `${side} foot skates while planted`);
    }
    // The feet do the same thing, half a cycle apart.
    for (let f = 0; f < w.cycleFrames; f++) {
      assert.ok(Math.abs(curve(w, "left_leg", "x")(f) - curve(w, "right_leg", "x")(f + step)) < 1e-3);
    }
    assert.ok(hip(w.cycleFrames / 8) > hip(w.cycleFrames / 4), "the body should be lower after landing than when passing");
    // Forward is negative X when facing left, and positive arm rotation swings forward.
    assert.ok(curve(w, "left_leg", "x")(0) < 0 && curve(w, "left_arm", "upper")(0) < 0, "arms should oppose legs");
    for (const c of w.channels) assert.equal(c.keys[0]!.v, c.keys.at(-1)!.v, `${c.part} ${c.channel} does not loop`);
  });
}

test("settings change the walk in the expected direction", () => {
  const range = (w: Walk, p: Part, c: ChannelName) => {
    const v = w.channels.find((x) => x.part === p && x.channel === c)!.keys.map((k) => k.v);
    return Math.max(...v) - Math.min(...v);
  };
  assert.ok(createWalk({ size: "large" }).cycleFrames > createWalk({ size: "small" }).cycleFrames);
  assert.ok(range(createWalk({ stride: 1.3 }), "left_leg", "x") > range(createWalk(), "left_leg", "x"));
  assert.ok(range(createWalk({ bounce: 1.5 }), "torso", "y") > range(createWalk({ bounce: 0.5 }), "torso", "y"));
  assert.ok(range(createWalk({ armSwing: 1.5 }), "left_arm", "upper") > range(createWalk(), "left_arm", "upper"));
});

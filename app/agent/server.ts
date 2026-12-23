// The GotMotion MCP server: beginner-level animation tools for Claude.
import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { BridgeClient } from "../after-effects/ae.ts";
import { DemoClient } from "../demo/demo-rig.ts";
import { SIZES } from "../motion/gait.ts";
import { ROLES } from "../rigged/rig.ts";
import { Session } from "../rigged/session.ts";
import { askJudge } from "./judge.ts";
import { SpriteDesk, type Answer } from "./sprite.ts";

const demo = process.env.GOTMOTION_DEMO === "1";
const ae = demo ? new DemoClient() : new BridgeClient();
const session = new Session(ae);
const guide = ["animator-guide", "cutting-guide", "motion-guide"]
  .map((name) => readFileSync(new URL(`../../prompts/${name}.md`, import.meta.url), "utf8")).join("\n");
const demoNote = "\nDEMO MODE: this is a made-up character. After Effects is not connected. Tell the user.";
const server = new McpServer(
  { name: "gotmotion", version: "0.1.0" },
  { instructions: guide + (demo ? demoNote : "") },
);

async function reply(run: () => Promise<object>) {
  try {
    const text = JSON.stringify({ mode: demo ? "demo" : "after-effects", ...(await run()) }, null, 2);
    return { content: [{ type: "text" as const, text }] };
  } catch (e) {
    return { isError: true, content: [{ type: "text" as const, text: e instanceof Error ? e.message : String(e) }] };
  }
}

const comp = z.union([z.string(), z.number()]).describe("Comp name or id from list_comps");
const readOnly = { readOnlyHint: true };

server.registerTool("list_comps", {
  description: "List the comps in the open project. Start here.",
  annotations: readOnly,
}, () => reply(async () => ({
  comps: (await session.listComps()).map(({ id, name, layerCount }) => ({ id, name, layerCount })),
})));

server.registerTool("find_rig_controls", {
  description: "Work out which layers move the hips, head, arms and legs, and list anything to ask the user.",
  inputSchema: { comp },
  annotations: readOnly,
}, (a) => reply(() => session.scan(a.comp)));

server.registerTool("set_control_role", {
  description: "Record the user's answer about which layer controls a body part. Does not change the project.",
  inputSchema: { comp, role: z.enum(ROLES), layer: z.number().int().positive().describe("Layer index") },
}, (a) => reply(() => session.setRole(a.comp, a.role, a.layer)));

server.registerTool("preview_walk", {
  description: "Animate a looping walk for a still, rigged character, built from its own proportions. Only plans it: writes nothing.",
  inputSchema: {
    comp,
    facing: z.enum(["left", "right"]).describe("Which way the character faces on screen. Ask if unsure."),
    size: z.enum(SIZES).default("average").describe("How big the character is meant to feel, not its pixel size. Sets the pace."),
    stride: z.number().min(0.6).max(1.4).default(1).describe("Step length. 1 is normal."),
    bounce: z.number().min(0.5).max(1.5).default(1).describe("Up-and-down movement. 1 is normal."),
    armSwing: z.number().min(0).max(1.5).default(1).describe("1 is normal, 0 is still."),
  },
  annotations: readOnly,
}, ({ comp, facing, ...settings }) => reply(() => session.previewWalk(comp, facing, settings)));

server.registerTool("apply_change", {
  description: "Write a previewed change to the project, then read it back to verify. Call only after the user agrees to the preview.",
  inputSchema: { planId: z.string() },
  annotations: { destructiveHint: true },
}, (a) => reply(() => session.apply(a.planId)));

server.registerTool("undo_change", {
  description: "Remove the last walk GotMotion added and restore the original pose. Refuses if it was edited since.",
}, () => reply(() => session.undo()));

// The demo has no Claude to ask, so it runs without a judge.
// The worker sets limits, because someone is waiting. In a chat with Claude there are none.
const tries = Number(process.env.GOTMOTION_TRIES), good = Number(process.env.GOTMOTION_GOOD);
const sprites = new SpriteDesk((code) => ae.script(code), undefined, demo || process.env.GOTMOTION_JUDGE === "off" ? undefined : askJudge, tries && good ? { tries, good } : undefined, Number(process.env.GOTMOTION_CUTS) || undefined);
async function show(run: () => Answer | Promise<Answer>) {
  try {
    const { info, image } = await run();
    return { content: [
      { type: "text" as const, text: JSON.stringify(info, null, 2) },
      ...(image ? [{ type: "image" as const, data: image.toString("base64"), mimeType: "image/png" }] : []),
    ] };
  } catch (e) {
    return { isError: true, content: [{ type: "text" as const, text: e instanceof Error ? e.message : String(e) }] };
  }
}
const point = z.tuple([z.number(), z.number()]);
const file = z.string().describe("Full path to the character's .ai file");

server.registerTool("find_sprites", {
  description: "Find the .ai characters in the open After Effects project. Start here when the user wants to animate a sprite.",
  annotations: readOnly,
}, () => show(() => sprites.find()));

server.registerTool("look_at_sprite", {
  description: "See a vector character sheet with a ruler. Call without area for the whole page, then with area to see every shape's number.",
  inputSchema: { file, area: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional().describe("[left, top, right, bottom] in page units") },
  annotations: readOnly,
}, (a) => show(() => sprites.look(a.file, a.area)));

server.registerTool("test_cutting_guide", {
  description: "Check a cutting guide and draw the cut-out character standing and walking. Changes nothing in After Effects.",
  inputSchema: {
    file,
    name: z.string().min(1).max(60),
    faces: z.enum(["left", "right"]),
    parts: z.array(z.object({
      name: z.string().min(1),
      parent: z.string().nullish().describe("null only for Torso"),
      joint: point.optional().describe("The part's pivot, on its own artwork. Leave out for Torso."),
      at: point.optional().describe("Where that pivot sits on the parent's artwork. Leave out for Torso."),
      end: point.optional().describe("Wrist, for a forearm with no separate hand"),
      show: z.array(z.number().int().nonnegative()).min(1).describe("Shape numbers from look_at_sprite"),
      clip: z.array(point).min(3).optional().describe("Keep only the artwork inside this outline"),
      looks: z.string().max(60).optional().describe("For hands: what the drawing shows, such as \"closed fist, knuckles out\""),
      swap: z.string().optional().describe("Only for a spare drawing: the part it can replace, such as \"Near Hand\". Its parent and at are filled in"),
      turn: z.number().min(-180).max(180).optional().describe("Only with swap: degrees clockwise to turn the drawing so it hangs like the part it replaces"),
      flip: z.boolean().optional().describe("Only with swap: mirror the drawing left to right first, before the turn"),
    })).min(12).max(40).describe("Front part first"),
  },
  annotations: readOnly,
}, ({ file, ...draft }) => show(() => sprites.test(file, draft)));

const replace = z.boolean().default(false).describe("Only true if the user agreed to replace what is there");
server.registerTool("map_character", {
  description: "Cut the sprite into joined, movable limbs in a new comp in After Effects. Call only after the user says yes to mapping.",
  inputSchema: { file, guideId: z.string().optional().describe("From test_cutting_guide. Leave out to use the saved guide."), replace },
}, (a) => show(() => sprites.map(a.file, a.guideId, a.replace)));

const plan = z.object({
  action: z.string().min(1).describe("What the character is doing, in a few words"),
  frames: z.number().int().min(6).max(240).describe("Length at 24 fps"),
  loop: z.boolean().describe("true if it repeats, like a wave. false if done once, like a jump"),
  keys: z.array(z.object({
    at: z.number().min(0).max(1).describe("When: 0 is the start, 1 the end"),
    lift: z.number().optional().describe("How far the body rises, as a fraction of leg length. Negative sinks it. Left out: 0"),
    angles: z.record(z.string(), z.number()).optional().describe("Degrees each part turns from how it is drawn, clockwise, on top of its parent. Left-out parts keep their last angle"),
    swaps: z.record(z.string(), z.string()).optional().describe("Change a part's drawing from this key on, such as {\"Near Hand\": \"Near Hand open palm\"}. Its own name brings the normal one back"),
  })).min(1).max(40).describe("Key poses in time order. The first is at 0"),
});

server.registerTool("see_character", {
  description: "List a cut-up character's parts and see it standing. Call before planning a motion.",
  inputSchema: { file },
  annotations: readOnly,
}, (a) => show(() => sprites.see(a.file)));

server.registerTool("test_motion", {
  description: "Check a motion plan for anything that would break the animation, draw nine moments of it, and get a score and the biggest flaw from a separate judge. Changes nothing in After Effects.",
  inputSchema: { file, plan },
  annotations: readOnly,
}, (a) => show(() => sprites.testMotion(a.file, a.plan)));

server.registerTool("choose_motion", {
  description: "Pick the tested plan to animate with. Call once, with your best planId.",
  inputSchema: { file, planId: z.string() },
}, (a) => show(() => sprites.choose(a.file, a.planId)));

server.registerTool("cant_animate", {
  description: "Say this action can't be done with this sprite, because it needs parts or drawings the sprite doesn't have.",
  inputSchema: {
    file,
    reason: z.string().min(1).max(300).describe("One plain sentence the user will read"),
    missing: z.array(z.string().min(1)).max(10).describe("What the sprite would need, such as \"a back view\" or \"a separate hand\""),
  },
}, (a) => show(() => sprites.cantAnimate(a.file, a.reason, a.missing)));

server.registerTool("animate_character", {
  description: "Animate a mapped character in After Effects and check the keyframes. Without a planId it does the regular walk.",
  inputSchema: { file, planId: z.string().optional().describe("From test_motion"), replace },
  annotations: { destructiveHint: true },
}, (a) => show(() => sprites.animate(a.file, a.replace, a.planId ? sprites.plan(a.file, a.planId) : undefined)));

await server.connect(new StdioServerTransport());

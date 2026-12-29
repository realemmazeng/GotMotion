// Runs the agent without a chat: cuts a character up, animates it, or makes an animation better.
import { fileURLToPath } from "node:url";
import type Anthropic from "@anthropic-ai/sdk";
import { mcpTools, type MCPClientLike } from "@anthropic-ai/sdk/helpers/beta/mcp";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { CLAUDE, connectClaude, plainError } from "./api.ts";
import { MOST_CUTS, type SpriteDesk, type Limits, type Motion } from "./sprite.ts";

export type Desk = Pick<SpriteDesk, "find" | "map" | "animate" | "chosen" | "refused" | "verdict" | "forget" | "startFresh" | "last" | "remember" | "review">;
/** What the agent tells the user about a character it has just cut up, and actions that would suit it. */
export interface Note { note: string; ideas: string[] }
/** Works out the cuts for a new sprite and saves them. */
export type Cutter = (file: string, say: (text: string) => void) => Promise<Note | void>;
/** The motion to improve, and what the user asked to change, if anything. */
export interface Better { last: Motion; note: string }
/** Has Claude plan, test and choose a motion for a mapped character, or improve the one it has. */
export type Planner = (file: string, action: string, say: (text: string) => void, better?: Better) => Promise<void>;

const find = async (desk: Desk) => ((await desk.find()).info as { sprites: { file: string; savedGuide: string | null }[] }).sprites;

/** Cuts the sprite up, or reuses its saved cuts, and builds it in After Effects. */
export async function prepare(desk: Desk, cutUp: Cutter, file: string, say: (text: string) => void): Promise<{ layers: number } & Note> {
  let about: Note | void = undefined;
  const saved = async () => (await find(desk)).find((s) => s.file === file)?.savedGuide;
  if (!(await saved())) {
    say("Cutting it up. This takes about a minute.");
    about = await cutUp(file, say);
    if (!(await saved())) throw new Error("I couldn't cut this one up.");
  }
  const cut = (await desk.map(file)).info as { comp: string; layers: number };
  say(`Cut into ${cut.layers} moving parts: "${cut.comp}"`);
  return { layers: cut.layers, note: about?.note ?? "", ideas: about?.ideas ?? [] };
}

const root = fileURLToPath(new URL("../..", import.meta.url));
const CUT_TOOLS = ["look_at_sprite", "test_cutting_guide", "map_character"];
const cutGoal = (file: string) => `Cut up this sprite so it is ready to animate: ${JSON.stringify(file)}

The user already chose this file and agreed to the mapping. Nobody can answer questions, so make every decision yourself.
Follow "Cutting up a sprite", but someone is waiting, so work quickly: aim to finish in under a minute.
Look at the page, then zoom in on everything you need in one go: the figure's top half, its legs, and up to two groups of spare hands. Write the guide and test it.
If the test picture has a serious flaw (a missing or misplaced limb, a big gap, a part that stays behind), fix it and test once more.
Add at most 4 spare hands, for Near Hand only: an open palm first, then a fist or a point, then hands holding something useful, such as a phone or a cup.
Leave tiny scraps and hairlines: the user can ask for a new cut. Then call map_character with the best guideId straight away. If the name is taken, test again with a new name.
Watch for parts drawn on top of other parts: a cut shows everything drawn inside its outline, so an arm drawn over the body stays
stuck to the body when it swings. Cover that with an extra part made from clean artwork elsewhere on the sheet.
Do not animate. If there is no two-legged figure you can cut up, don't map anything, and give the reason in one plain sentence.
Once it is mapped, finish with exactly these two lines, for someone who has never animated before:
NOTE: one or two short sentences on what this character can do well, and what it can't do because of how it is drawn.
TRY: three short actions that would suit it, separated by commas`;

/** Reads the agent's closing NOTE and TRY lines. Either can be missing. */
export function readNote(reply: string): Note {
  const line = (name: string) => (new RegExp(`^\\W*${name}\\W+(.+)$`, "im").exec(reply)?.[1] ?? "").replaceAll("*", "").trim();
  const ideas = line("TRY").split(",").map((s) => s.replace(/[|.]/g, "").trim().toLowerCase()).filter((s) => s && s.length <= 24);
  return { note: line("NOTE").slice(0, 300), ideas: [...new Set(ideas)].slice(0, 3) };
}

const MOTION_TOOLS = ["see_character", "test_motion", "choose_motion", "cant_animate"];
const motionGoal = (file: string, action: string) => `Animate this character: ${JSON.stringify(action)}
File: ${JSON.stringify(file)}

Nobody can answer questions, so make every decision yourself. Follow "Animating any action".
Someone is waiting to see this, so work quickly and make your first plan your best one.
Call see_character first. Decide who this character is and how they would do this action, then write a motion plan and test it.
First versions often have the same weak spots, so avoid them from the start: poses too small to read, only the arms moving while the torso and head
stay stiff, no sink before a big move, everything arriving at once instead of the head and hands a little late, and the wrong hand showing.
If the test lists problems, fix them and test again. The first version that passes is shown to the user. If the answer says "final", stop at once.
Make choices for this character and this action, even for something as common as a walk.
If the action needs something this sprite doesn't have, such as a back view, separate face parts, a prop or a hand drawn apart from the arm,
call cant_animate with the reason and what is missing, instead of choosing. Do your best version when the action only needs adapting, not when it would be unrecognisable.`;

const betterGoal = (file: string, action: string, { last, note }: Better) => `Improve this character's animation: ${JSON.stringify(action)}
File: ${JSON.stringify(file)}

Nobody can answer questions, so make every decision yourself. Follow "Animating any action". Someone is waiting, so work quickly.
This is the motion plan it has now:
${JSON.stringify(last.plan)}
${last.verdict ? `A separate judge gave it ${last.verdict.overall}/10. Its biggest flaw: ${JSON.stringify(last.verdict.flaw)} Worth keeping: ${JSON.stringify(last.verdict.strength)}` : "It hasn't been judged yet."}
${note ? `The user asked for this change, which matters most: ${JSON.stringify(note)}` : ""}
Call see_character first. Keep what works, fix the biggest problem properly, and test the whole new plan.
If the test lists problems, fix them and test again. If the answer says "final", stop at once. If not, fix the flaw the judge named and test again.`;

/** The first version that works is shown right away, without a judge. */
export const FIRST: Limits = { tries: 1, good: 1 };
/** What a motion is assumed to score if the judge couldn't look at it. */
const UNJUDGED = 5;
/** Improving stops at the first version that beats the old one. A change the user asked for only has to be as good. */
export function betterLimits({ last, note }: Better): Limits {
  const score = last.verdict?.overall ?? UNJUDGED;
  return note ? { tries: 2, good: score } : { tries: 2, good: Math.min(10, score + 1) };
}

/** Reads what GotMotion's tools answered: whether the job is done, so there is no need to wait for Claude's closing words, and the judge's score. */
export function readResults(content: Anthropic.Beta.Messages.BetaMessageParam["content"]): { final: boolean; score?: number } {
  const found: { final: boolean; score?: number } = { final: false };
  for (const block of Array.isArray(content) ? content : []) {
    if (block.type !== "tool_result" || block.is_error || !Array.isArray(block.content)) continue;
    for (const part of block.content) {
      if (part.type !== "text") continue;
      try {
        const info = JSON.parse(part.text);
        if (info.final === true) found.final = true;
        found.score = info.judge?.overall ?? found.score;
      } catch { /* not JSON */ }
    }
  }
  return found;
}

/** Turns the tools Claude is about to use into something worth showing, or null. */
export function progress(calls: { name: string; input: unknown }[], seen: { tests: number }): string | null {
  const steps = calls.flatMap(({ name, input }) => {
    if (name === "look_at_sprite") return [(input as { area?: unknown })?.area ? "Zooming in on the details" : "Studying the artwork"];
    if (name === "test_cutting_guide") return [++seen.tests === 1 ? "Testing the cuts" : `Fixing the cuts and testing again (${seen.tests})`];
    if (name === "map_character") return ["Building it in After Effects"];
    if (name === "see_character") return ["Getting to know the character"];
    if (name === "test_motion") return [++seen.tests === 1 ? "Trying out the motion" : `Refining the motion (${seen.tests})`];
    if (name === "choose_motion") return ["Picking the best version"];
    if (name === "cant_animate") return ["Checking what this sprite can do"];
    return [];
  });
  return steps.length ? [...new Set(steps)].join("\n") : null;
}

/** Stops an agent that keeps going round in circles, because every turn costs the user money. */
const MOST_TURNS = 30;

/** Lets Claude work without a chat, with only the listed GotMotion tools. Resolves with its last words once it has used the tool that shows real work. */
async function askAgent(prompt: string, tools: string[], worked: string[], say: (text: string) => void, limits?: Limits): Promise<string> {
  const claude = connectClaude();
  const desk = new Client({ name: "gotmotion-worker", version: "0.1.0" });
  try {
    await desk.connect(new StdioClientTransport({
      command: process.execPath, args: ["app/agent/server.ts"], cwd: root, stderr: "ignore",
      env: {
        ...Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined)),
        ...(limits ? { GOTMOTION_TRIES: String(limits.tries), GOTMOTION_GOOD: String(limits.good), ...(limits === FIRST && { GOTMOTION_JUDGE: "off" }) } : { GOTMOTION_CUTS: String(MOST_CUTS) }),
      },
    }));
    const allowed = (await desk.listTools()).tools.filter((tool) => tools.includes(tool.name));
    // The judge and After Effects can both take longer than the usual minute.
    const patient = { callTool: (call: Parameters<MCPClientLike["callTool"]>[0]) => desk.callTool(call, undefined, { timeout: 240_000 }) } as MCPClientLike;
    const runner = claude.beta.messages.toolRunner({
      // Low effort was about as good here, and noticeably quicker. Sonnet was quicker still, but skipped the spare hands.
      ...CLAUDE, max_tokens: 64000, output_config: { effort: "low" }, cache_control: { type: "ephemeral" },
      // The fallback model isn't tried on a message thread.
      thread: false, stream: true, max_iterations: MOST_TURNS,
      system: desk.getInstructions() ?? "", tools: mcpTools(allowed, patient), messages: [{ role: "user", content: prompt }],
    });
    const seen = { tests: 0 };
    let last = "", used = false, words = "", stop: string | null = null;
    const show = (step: string | null) => { if (step && step !== last) say(last = step); };
    for await (const stream of runner) {
      const message = await stream.finalMessage();
      stop = message.stop_reason;
      words = message.content.map((block) => block.type === "text" ? block.text : "").join("").trim();
      if (stop === "pause_turn") continue;
      // Any other ending can leave half a tool call behind, and that must not run.
      if (stop !== "tool_use") break;
      const calls = message.content.filter((block) => block.type === "tool_use");
      show(progress(calls, seen));
      if (calls.some((call) => worked.includes(call.name))) used = true;
      const { final, score } = readResults((await runner.generateToolResponse())?.content ?? []);
      if (score) show(`The judge scored it ${score}/10`);
      if (limits && final) return "";
    }
    if (stop === "refusal") throw new Error("Claude declined this request. Try describing it another way.");
    if (stop !== "end_turn") throw new Error("Claude stopped before it was finished. Try again.");
    if (!used) throw new Error(words || "Claude finished without doing the work. Try again.");
    return words;
  } catch (e) {
    throw plainError(e);
  } finally {
    await desk.close();
  }
}

/** Hands the cutting to Claude. */
export const askClaude: Cutter = async (file, say) => readNote(await askAgent(cutGoal(file), CUT_TOOLS, ["test_cutting_guide"], say));

/** Hands the animating to Claude. Its chosen plan is left for the worker to add. */
export const planWithClaude: Planner = async (file, action, say, better) => {
  await askAgent(better ? betterGoal(file, action, better) : motionGoal(file, action), MOTION_TOOLS, ["test_motion", "cant_animate"], say, better ? betterLimits(better) : FIRST);
};

// run
// The whole prototype in one command: pick a sprite, the agent cuts it up, name an animation, done.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { BridgeClient } from "./ae.ts";
import { SpriteDesk } from "./sprite.ts";

export interface Screen { say(text: string): void; ask(question: string): Promise<string> }
export type Desk = Pick<SpriteDesk, "find" | "map" | "animate">;
/** Works out the cuts for a new sprite and saves them. */
export type Cutter = (file: string, say: (text: string) => void) => Promise<void>;

const NOT_YET = ["wave", "jump"];

const find = async (desk: Desk) => ((await desk.find()).info as { sprites: { file: string; savedGuide: string | null }[] }).sprites;

/** Cuts the sprite up, or reuses its saved cuts, and builds it in After Effects. */
export async function prepare(desk: Desk, cutUp: Cutter, file: string, say: (text: string) => void): Promise<void> {
  const saved = async () => (await find(desk)).find((s) => s.file === file)?.savedGuide;
  if (!(await saved())) {
    say("Cutting it up. This takes a few minutes.");
    await cutUp(file, say);
    if (!(await saved())) throw new Error("I couldn't cut this one up.");
  }
  const cut = (await desk.map(file)).info as { comp: string; layers: number };
  say(`Cut into ${cut.layers} moving parts: "${cut.comp}"`);
}

export async function run(desk: Desk, cutUp: Cutter, { say, ask }: Screen): Promise<void> {
  say("Looking in After Effects...");
  const sprites = await find(desk);
  if (!sprites.length) return say("No sprite sheets found. Import a .ai file into After Effects, then type run again.");

  say("\nFiles I can animate:");
  sprites.forEach((s, i) => say(`  ${i + 1}. ${basename(s.file.replaceAll("\\", "/"))}${s.savedGuide ? `  (${s.savedGuide}, already cut up)` : ""}`));
  let sprite;
  while (!sprite) {
    const answer = (await ask("\nWhich one? Type its number: ")).trim();
    sprite = /^\d+$/.test(answer) ? sprites[Number(answer) - 1] : undefined;
    if (!sprite) say(`Please type a number from 1 to ${sprites.length}.`);
  }

  say("");
  await prepare(desk, cutUp, sprite.file, say);

  for (;;) {
    const wish = (await ask("\nWhat animation? ")).trim().toLowerCase();
    if (/\bwalk(ing|s)?\b/.test(wish)) break;
    say(NOT_YET.some((a) => wish.includes(a)) ? "I can't do that one yet. Only walk works so far." : "I only know walk so far. Type walk.");
  }
  try {
    await desk.animate(sprite.file, "walk");
  } catch (e) {
    if (!(e instanceof Error && /already animated/.test(e.message))) throw e;
    if (!/^y(es)?$/i.test((await ask("It already has an animation. Replace it? (y/n) ")).trim())) return say("OK, I left it alone.");
    await desk.animate(sprite.file, "walk", true);
  }
  say("\nDone. Press Space in After Effects to watch it.");
}

const root = fileURLToPath(new URL("..", import.meta.url));
const TOOLS = ["look_at_sprite", "test_cutting_guide", "map_character"];
const goal = (file: string) => `Cut up this sprite so it is ready to animate: ${JSON.stringify(file)}

The user already chose this file and agreed to the mapping. Nobody can answer questions, so make every decision yourself.
Follow "Cutting up a sprite". Look at the page, zoom in, write a guide and test it. Study each test picture, fix every flaw you can see,
and test again until it is clean, up to 5 tests. Then call map_character with the best guideId. If the name is taken, test again with a new name.
Watch for parts drawn on top of other parts: a cut shows everything drawn inside its outline, so an arm drawn over the body stays
stuck to the body when it swings. Cover that with an extra part made from clean artwork elsewhere on the sheet.
Do not animate. If there is no two-legged figure you can cut up, don't map anything, and give the reason in one plain sentence.`;

/** Turns one line of the agent's work log into something worth showing, or null. */
export function progress(line: string, seen: { tests: number }): string | null {
  let event: any;
  try { event = JSON.parse(line); } catch { return null; }
  if (event.type !== "assistant") return null;
  const calls: { name: string; input: any }[] = (event.message?.content ?? []).filter((c: any) => c.type === "tool_use");
  const steps = calls.flatMap(({ name, input }) => {
    if (name.endsWith("look_at_sprite")) return [input?.area ? "  Zooming in on the details" : "  Studying the artwork"];
    if (name.endsWith("test_cutting_guide")) return [++seen.tests === 1 ? "  Testing the cuts" : `  Fixing the cuts and testing again (${seen.tests})`];
    if (name.endsWith("map_character")) return ["  Building it in After Effects"];
    return [];
  });
  return steps.length ? [...new Set(steps)].join("\n") : null;
}

/** Hands the cutting to Claude Code, which runs without a chat and can only use the cutting tools. */
export const askClaude: Cutter = (file, say) => new Promise((resolve, reject) => {
  mkdirSync(join(root, "out"), { recursive: true });
  // Relative paths, because this folder's own path can contain spaces.
  writeFileSync(join(root, "out", "run-mcp.json"), JSON.stringify({ mcpServers: { gotmotion: { type: "stdio", command: "node", args: ["src/server.ts"] } } }));
  const command = `claude -p --verbose --output-format stream-json --strict-mcp-config --mcp-config out/run-mcp.json --tools "" --allowedTools ${TOOLS.map((t) => `mcp__gotmotion__${t}`).join(",")}`;
  const child = spawn(command, { cwd: root, shell: true, stdio: ["pipe", "pipe", "pipe"] });
  const seen = { tests: 0 };
  let rest = "", errors = "", last = "", result: any;
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    const lines = (rest + chunk).split("\n");
    rest = lines.pop()!;
    for (const line of lines) {
      const step = progress(line, seen);
      if (step && step !== last) say(last = step);
      if (line.includes('"type":"result"')) { try { result = JSON.parse(line); } catch { /* not a whole line */ } }
    }
  });
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => { errors += chunk; });
  child.on("error", reject);
  child.on("close", (code) => {
    if (code !== 0 || !result || result.is_error) return reject(new Error(`The cutting agent stopped: ${result?.result || errors.trim() || `code ${code}`}`));
    if (!seen.tests) return reject(new Error(result.result));
    resolve();
  });
  child.stdin.end(goal(file));
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const ae = new BridgeClient(true);
  const input = createInterface({ input: process.stdin, output: process.stdout });
  try {
    await run(new SpriteDesk((code) => ae.script(code)), askClaude, { say: (t) => console.log(t), ask: (q) => input.question(q) });
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    console.error(`\n${/isn't connected/.test(text) ? "After Effects isn't connected. In After Effects choose File > Scripts > Run Script File, pick out/connect.jsx, click OK, then type run again." : text}`);
    process.exitCode = 1;
  } finally {
    input.close();
    await ae.close();
  }
}

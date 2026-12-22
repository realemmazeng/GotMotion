// The judge: a second Claude that scores a motion from its picture alone. It never sees the plan,
// so it can't be talked into liking it, and it can't change anything: its only tool is reading the picture.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const score = z.number().int().min(1).max(10);
export const Verdict = z.object({
  readable: score, weight: score, appeal: score, polish: score, overall: score,
  flaw: z.string().min(1), strength: z.string().min(1),
});
export type Verdict = z.infer<typeof Verdict>;
/** Scores a picture of a motion. Returns null if the judge couldn't give a verdict, so testing can carry on without one. */
export type Judge = (picture: string, action: string) => Promise<Verdict | null>;

const root = fileURLToPath(new URL("../..", import.meta.url));
const rules = readFileSync(new URL("../../prompts/judge.md", import.meta.url), "utf8");

/** Finds the verdict in the judge's reply, even if it wrapped the JSON in other text. */
export function readVerdict(reply: string): Verdict | null {
  const json = reply.match(/\{[^]*\}/)?.[0];
  if (!json) return null;
  try { return Verdict.parse(JSON.parse(json)); } catch { return null; }
}

/** Runs the judge as its own Claude Code session, allowed only to read files. */
export const askJudge: Judge = (picture, action) => new Promise((resolve) => {
  const prompt = `${rules}\n\nThe action: ${JSON.stringify(action)}\nRead this picture, then reply with the JSON: ${JSON.stringify(picture)}`;
  const child = spawn(`claude -p --output-format json --tools Read --allowedTools Read`, { cwd: root, shell: true, stdio: ["pipe", "pipe", "ignore"] });
  let out = "";
  // A judge that hangs must not hold up the animator.
  const timer = setTimeout(() => child.kill(), 180_000);
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => { out += chunk; });
  child.on("error", () => resolve(null));
  child.on("close", () => {
    clearTimeout(timer);
    try { resolve(readVerdict(JSON.parse(out).result ?? "")); } catch { resolve(null); }
  });
  child.stdin.end(prompt);
});

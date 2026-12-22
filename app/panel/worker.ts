// Started by the GotMotion panel. Does one job without asking anything, and reports to the panel through a file.
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { problem } from "./actions.ts";
import { BridgeClient } from "../after-effects/ae.ts";
import { askClaude, planWithClaude, prepare, type Cutter, type Desk, type Planner } from "../agent/run.ts";
import { SpriteDesk } from "../agent/sprite.ts";

export type State = "working" | "replace" | "done" | "failed";

/** Reads the action the user typed. Plain "walk" is the regular walk. Anything else, Claude animates. */
export function readAction(typed: string): { action: string; regularWalk: boolean } {
  const text = typed.trim().toLowerCase(), why = problem(text);
  if (why) throw new Error(why);
  return { action: text, regularWalk: text === "walk" };
}

/** job.txt holds the job's id, the typed action, "replace" or "keep", and the file. */
export async function work(job: string, desk: Desk, cutUp: Cutter, plan: Planner, report: (id: string, state: State, steps: string[]) => void): Promise<void> {
  const [id, typed, replace, file] = job.replaceAll("\r", "").split("\n");
  const steps: string[] = [];
  const say = (text: string) => { steps.push(text.trim()); report(id!, "working", steps); };
  const end = (state: State, text: string) => report(id!, state, [...steps, "", text]);
  try {
    const { action, regularWalk } = readAction(typed ?? "");
    if (!file) throw new Error("No character was chosen.");
    say("Looking at your character");
    // Every job starts from a fresh cut, so Claude decides again instead of reusing an old guide.
    desk.startFresh();
    await prepare(desk, cutUp, file, say);
    let motion;
    if (!regularWalk) {
      // Clicking "Replace" reuses the plan that was just made, instead of animating it all over again.
      if (replace !== "replace") desk.forget();
      motion = desk.chosen(file);
      if (!motion) {
        say(`Working out how to ${action}`);
        await plan(file, action, say);
        motion = desk.chosen(file);
        const no = desk.refused(file);
        if (no) throw new Error(`Can't animate "${action}" with this sprite. ${no.reason}${no.missing.length ? `\nMissing: ${no.missing.join(", ")}.` : ""}`);
        if (!motion) throw new Error(`I couldn't work out a "${action}" for this character.`);
      }
    }
    say(regularWalk ? "Animating the walk" : "Adding it to After Effects");
    await desk.animate(file, replace === "replace", motion);
    const verdict = regularWalk ? undefined : desk.verdict(file);
    desk.forget();
    end("done", `Done. Press Space to watch it.${verdict ? `\nThe judge gave it ${verdict.overall}/10. Next time: ${verdict.flaw}` : ""}`);
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    if (/already animated/.test(text)) { steps.pop(); end("replace", "This character is already animated. Click the button to replace it."); }
    else end("failed", /^Can't animate/.test(text) ? text : `I had to stop: ${text}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const home = fileURLToPath(new URL("../../out/panel/", import.meta.url));
  const ae = new BridgeClient(true);
  let latest: [string, State, string[]] | null = null, beat = 0;
  /** Swapped in whole, so the panel never reads half a message. */
  const send = (): boolean => {
    if (!latest) return true;
    const [id, state, steps] = latest;
    try {
      writeFileSync(join(home, "status.tmp"), [id, state, ++beat, ...steps].join("\n"));
      renameSync(join(home, "status.tmp"), join(home, "status.txt"));
      return true;
    } catch { return false; } // The panel was reading it. The next beat tries again.
  };
  const pulse = setInterval(send, 2000);
  await work(readFileSync(join(home, "job.txt"), "utf8"), new SpriteDesk((code) => ae.script(code)), askClaude, planWithClaude, (...news) => { latest = news; send(); });
  clearInterval(pulse);
  for (let i = 0; i < 20 && !send(); i++) await new Promise((r) => setTimeout(r, 100));
  await ae.close();
}

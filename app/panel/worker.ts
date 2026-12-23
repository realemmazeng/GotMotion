// Started by the GotMotion panel. Does one job without asking anything, and reports to the panel through a file.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { problem } from "./actions.ts";
import { play } from "./sound.ts";
import { BridgeClient } from "../after-effects/ae.ts";
import { askClaude, planWithClaude, prepare, type Cutter, type Desk, type Planner } from "../agent/run.ts";
import { askJudge } from "../agent/judge.ts";
import { SpriteDesk } from "../agent/sprite.ts";

export type State = "working" | "replace" | "done" | "failed";

/** Reads the action the user typed. Plain "walk" is the regular walk. Anything else, Claude animates. */
export function readAction(typed: string): { action: string; regularWalk: boolean } {
  const text = typed.trim().toLowerCase(), why = problem(text);
  if (why) throw new Error(why);
  return { action: text, regularWalk: text === "walk" };
}

export type Report = (id: string, state: State, lines: string[], ideas?: string[]) => void;

/**
 * job.txt holds the job's id, "cut", "animate" or "better", the typed action (or what to make better), how to treat an old animation, and the file.
 * An old animation is "keep" (stop and ask), "replace" (the user said yes, so use the plan just made), or "again" (make a new plan and replace).
 */
export async function work(job: string, desk: Desk, cutUp: Cutter, plan: Planner, report: Report): Promise<void> {
  const [id, kind, typed, old, file] = job.replaceAll("\r", "").split("\n");
  const steps: string[] = [];
  const say = (text: string) => { steps.push(text.trim()); report(id!, "working", steps); };
  const end = (state: State, text: string, ideas: string[] = []) => report(id!, state, [text], ideas);
  try {
    if (kind !== "cut" && kind !== "animate" && kind !== "better") throw new Error("this window is from an older version. Run out/connect.jsx again.");
    if (!file) throw new Error("no character was chosen.");
    if (kind === "cut") {
      say("Looking at your character");
      // Every character is cut fresh, so Claude decides again instead of reusing an old guide.
      desk.startFresh();
      const cut = await prepare(desk, cutUp, file, say);
      return end("done", `Done! I cut it into ${cut.layers} moving parts. It's open in After Effects, so take a look.${cut.note ? `\n${cut.note}` : ""}`, cut.ideas);
    }
    const last = kind === "better" ? desk.last(file) : undefined, note = typed ?? "";
    if (kind === "better" && !last) throw new Error("I don't have an animation to improve yet. Pick an action first.");
    const { action, regularWalk } = last ? { action: last.action, regularWalk: false } : readAction(note);
    say("Getting your character ready");
    // Uses the cut the user has just seen, and rebuilds its comp if they deleted it.
    await prepare(desk, async () => { throw new Error("I don't have the cuts for this character any more. Type \"cut it again\"."); }, file, () => {});
    // The judge only works when someone wants a better version. With a note, the user has already said what to change.
    if (last && !last.verdict && !note) {
      say("Asking the judge what to improve");
      last.verdict = await desk.review(file, last);
      desk.remember(file, last);
    }
    let motion;
    if (!regularWalk) {
      if (old !== "replace") desk.forget();
      motion = desk.chosen(file);
      if (!motion) {
        say(last ? `Making the ${action} better` : `Working out how to ${action}`);
        await plan(file, action, say, last && { last, note });
        motion = desk.chosen(file);
        const no = desk.refused(file);
        if (no) throw new Error(`Can't animate "${action}" with this sprite. ${no.reason}${no.missing.length ? `\nMissing: ${no.missing.join(", ")}.` : ""}`);
        if (!motion) throw new Error(`I couldn't work out a "${action}" for this character.`);
      }
    }
    const verdict = regularWalk ? undefined : desk.verdict(file), before = last?.verdict?.overall;
    if (before && !note && verdict && verdict.overall <= before) {
      desk.forget();
      return end("done", `I tried again, but nothing beat the ${before}/10 you already have, so I kept that one. Tell me what to change, like "make it better: swing the arm higher".`);
    }
    say(regularWalk ? "Animating the walk" : "Adding it to After Effects");
    await desk.animate(file, !!last || old !== "keep", motion);
    desk.remember(file, motion && { action, plan: motion, verdict: verdict ?? null });
    desk.forget();
    const score = verdict ? `\nThe judge gave it ${verdict.overall}/10${before ? `. It was ${before}/10 before` : ""}. What could be better: ${verdict.flaw}` : "";
    end("done", `Done! Press Space to watch it.${score}`);
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    if (/already animated/.test(text)) end("replace", "This character is already animated. Should I replace that animation?");
    else end("failed", /^Can't animate/.test(text) ? text : `I had to stop: ${text}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const home = fileURLToPath(new URL("../../out/panel/", import.meta.url));
  const job = readFileSync(join(home, "job.txt"), "utf8"), status = join(home, "status.txt");
  // The chat starts a second worker if the first is slow to answer. Only one may do the job.
  if (existsSync(status) && readFileSync(status, "utf8").split("\n")[0] === job.split("\n")[0]!.trim()) process.exit();
  const ae = new BridgeClient(true);
  let latest: Parameters<Report> | null = null, beat = 0;
  /** Swapped in whole, so the panel never reads half a message. */
  const send = (): boolean => {
    if (!latest) return true;
    const [id, state, lines, ideas = []] = latest;
    try {
      writeFileSync(join(home, "status.tmp"), [id, state, ++beat, ideas.join("|"), ...lines].join("\n"));
      renameSync(join(home, "status.tmp"), join(home, "status.txt"));
      return true;
    } catch { return false; } // The panel was reading it. The next beat tries again.
  };
  const pulse = setInterval(send, 2000);
  await work(job, new SpriteDesk((code) => ae.script(code), undefined, askJudge), askClaude, planWithClaude, (...news) => { latest = news; send(); });
  clearInterval(pulse);
  for (let i = 0; i < 20 && !send(); i++) await new Promise((r) => setTimeout(r, 100));
  // The chat already has the news, so the sound never holds it up.
  await play(home, (latest as Parameters<Report> | null)?.[1] === "done" ? "done" : "oops");
  await ae.close();
}

// Started by the GotMotion panel. Does one job without asking anything, and reports to the panel through a file.
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { BridgeClient } from "./ae.ts";
import { askClaude, prepare, type Cutter, type Desk } from "./run.ts";
import { SpriteDesk } from "./sprite.ts";

export type State = "working" | "replace" | "done" | "failed";

/** job.txt holds the job's id, the action, "replace" or "keep", and the file. */
export async function work(job: string, desk: Desk, cutUp: Cutter, report: (id: string, state: State, steps: string[]) => void): Promise<void> {
  const [id, action, replace, file] = job.replaceAll("\r", "").split("\n");
  const steps: string[] = [];
  const say = (text: string) => { steps.push(text.trim()); report(id!, "working", steps); };
  const end = (state: State, text: string) => report(id!, state, [...steps, "", text]);
  try {
    if (action !== "walk" || !file) throw new Error("I can only do walks so far.");
    say("Looking at your character");
    await prepare(desk, cutUp, file, say);
    say("Animating the walk");
    await desk.animate(file, "walk", replace === "replace");
    end("done", "Done. Press Space to watch it.");
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    if (/already animated/.test(text)) { steps.pop(); end("replace", "This character already has a walk. Click the button to replace it."); }
    else end("failed", `I had to stop: ${text}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const home = fileURLToPath(new URL("../out/panel/", import.meta.url));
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
  await work(readFileSync(join(home, "job.txt"), "utf8"), new SpriteDesk((code) => ae.script(code)), askClaude, (...news) => { latest = news; send(); });
  clearInterval(pulse);
  for (let i = 0; i < 20 && !send(); i++) await new Promise((r) => setTimeout(r, 100));
  await ae.close();
}

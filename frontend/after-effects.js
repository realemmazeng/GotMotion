// The link to the real thing: asks After Effects for characters, and starts GotMotion's worker for each job.
(function (scope) {
  "use strict";
  /** root is GotMotion's folder, load is Node's require, evaluate runs a line of script in After Effects, and onStep hears each step. */
  scope.createLink = function ({ root, load, evaluate, onStep }) {
    const fs = load("fs"), path = load("path"), { spawn } = load("child_process");
    const home = path.join(root, "out", "panel");
    const wait = (ms) => new Promise((done) => setTimeout(done, ms));
    const time = (file) => { try { return fs.statSync(file).mtimeMs; } catch { return 0; } };
    const status = () => { try { return fs.readFileSync(path.join(home, "status.txt"), "utf8").split(/\r?\n/); } catch { return []; } };

    /** Keeps After Effects listening. Returns what is wrong, or "". */
    const wake = () => evaluate("GOTMOTION_HOST.wake()");
    return {
      wake,
      async characters() {
        const lines = (await evaluate("GOTMOTION_HOST.characters()")).split("\n").filter((line) => line.includes("\t"));
        return lines.map((line) => { const [file, name] = line.split("\t"); return { file, name }; });
      },
      async mute(off) {
        try {
          const file = path.join(home, "muted.txt");
          if (off) fs.writeFileSync(file, "muted"); else fs.rmSync(file, { force: true });
          return true;
        } catch { return false; }
      },
      async run({ kind, action, old, file }) {
        const trouble = await wake();
        if (trouble) return { state: "failed", text: trouble, ideas: [] };
        const id = `job${Date.now()}`, began = Date.now();
        fs.mkdirSync(home, { recursive: true });
        fs.writeFileSync(path.join(home, "job.txt"), [id, kind, action, old, file].join("\n"));
        let ended = "";
        const worker = spawn("node", [path.join("app", "panel", "worker.ts")], { cwd: root, windowsHide: true, stdio: "ignore" });
        worker.on("error", () => { ended = "I couldn't start. Check that Node.js is installed."; });
        worker.on("exit", () => { ended = ended || "I stopped unexpectedly. Run npm install in the GotMotion folder, then try again."; });
        for (let woke = began; ; await wait(400)) {
          // Read whether it ended first: its last message is always written before that.
          const over = ended, [job, state, , ideas, ...text] = status();
          if (job === id && state !== "working") {
            // The cut and motion tests leave a picture behind. Plain "walk" doesn't make one.
            const picture = path.join(root, "out", kind === "cut" ? "preview.png" : "motion-preview.png");
            return { state, text: text.join("\n"), ideas: ideas ? ideas.split("|") : [], picture: state === "done" && time(picture) >= began ? `file:///${encodeURI(picture.replace(/\\/g, "/"))}?${id}` : undefined };
          }
          if (over) return { state: "failed", text: over, ideas: [] };
          if (job === id && text.length) onStep(text[text.length - 1]);
          if (Date.now() - woke > 5000) { woke = Date.now(); await wake(); }
        }
      },
    };
  };
})(typeof window === "undefined" ? globalThis : window);

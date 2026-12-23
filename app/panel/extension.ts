// npm run panel          makes the files the web panel in frontend/ needs.
// npm run panel:install  also adds the panel to After Effects. npm run panel:remove takes it out again.
import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, rmdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ACTIONS, hint, improve, isAction, WALK, wish } from "./actions.ts";
import { bridgePaths, connectFunction } from "./connect.ts";
import { mascot, MOODS } from "./look.ts";
import { saveSounds } from "./sound.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** What the web page shares with the rest of GotMotion. */
export const sharedScript = (folder: string): string => `// Made by npm run panel. Don't edit.
(function (scope) {
  var WALK = ${WALK}, ACTIONS = ${JSON.stringify(ACTIONS)};
  ${isAction}
  ${hint}
  ${wish}
  ${improve}
  scope.GOTMOTION = { root: ${JSON.stringify(folder)}, wish: wish, hint: hint, improve: improve, mascot: ${JSON.stringify(Object.fromEntries(MOODS.map((m) => [m, mascot(m)])))} };
})(typeof window === "undefined" ? globalThis : window);
`;

/** Runs inside After Effects, so it is old-style JavaScript (ES3). Answers are plain text, because that is all a panel can receive. */
export const hostScript = (connect: string): string => `// Made by npm run panel. Don't edit.
$.global.GOTMOTION_HOST = (function () {
${connect}
  return {
    /** Starts the listener, or restarts its timer if After Effects dropped it. Returns what went wrong, or "". */
    wake: function () {
      var agent = $.global.AE_MCP_AGENT;
      try {
        if (!agent) connect();
        else if (new Date().getTime() - agent.state.lastHeartbeatAt > 15000) {
          try { app.cancelTask(agent.state.taskId); } catch (e1) {}
          agent.state.taskId = app.scheduleTask("$.global.AE_MCP_AGENT.tick()", 250, true);
          agent.tick();
        }
        return "";
      } catch (e2) { return "I couldn't connect to After Effects: " + e2.message; }
    },
    /** One line for each .ai file in the project: its path, a tab, its name. */
    characters: function () {
      var found = [], seen = {}, i, item;
      for (i = 1; i <= app.project.numItems; i++) {
        item = app.project.item(i);
        if (!(item instanceof FootageItem) || !item.file || !/\\.ai$/i.test(String(item.file.name)) || seen[item.file.fsName]) continue;
        seen[item.file.fsName] = true;
        found.push(item.file.fsName + "\\t" + String(item.file.displayName || item.file.name));
      }
      return found.join("\\n");
    }
  };
})();
`;

/** Removes the link to this folder. Never touches a real folder. */
function unlink(place: string): void {
  const found = lstatSync(place, { throwIfNoEntry: false });
  if (!found) return;
  if (!found.isSymbolicLink()) throw new Error(`There is already a real folder at ${place}. Move it away first.`);
  rmdirSync(place);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const what = process.argv[2], place = join(process.env.APPDATA ?? "", "Adobe", "CEP", "extensions", "com.gotmotion.chat");
  if (what && process.platform !== "win32") throw new Error("The panel can only be added to After Effects on Windows so far.");
  if (what === "remove") {
    unlink(place);
    console.log("Removed the GotMotion panel. Restart After Effects to see the change.");
  } else {
    const made = join(root, "frontend", "generated"), sounds = join(root, "out", "panel");
    mkdirSync(made, { recursive: true });
    mkdirSync(sounds, { recursive: true });
    writeFileSync(join(made, "shared.js"), sharedScript(root));
    writeFileSync(join(made, "host.jsx"), hostScript(connectFunction(...await bridgePaths())));
    saveSounds(sounds);
    console.log(`Ready. To design it, open ${join(root, "frontend", "index.html")} in a browser.`);
    if (what === "install") {
      mkdirSync(dirname(place), { recursive: true });
      unlink(place);
      symlinkSync(join(root, "frontend"), place, "junction");
      // Adobe only opens unsigned panels with this on. 11 is After Effects 2024, 12 is 2025.
      for (const version of [11, 12]) execFileSync("reg", ["add", `HKCU\\Software\\Adobe\\CSXS.${version}`, "/v", "PlayerDebugMode", "/t", "REG_SZ", "/d", "1", "/f"], { stdio: "ignore" });
      console.log("Added to After Effects. Restart it, then choose Window > Extensions > GotMotion.");
    }
  }
}

// npm run connect
// Writes out/connect.jsx. Running it in After Effects connects the agent and opens the GotMotion panel.
// Nothing is installed: both end when After Effects closes. Running it again starts them fresh.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { saveMascot } from "./look.ts";
import { panelScript } from "./panel.ts";
import { saveSounds } from "./sound.ts";

/** ASCII-only text that is safe inside an After Effects script. */
const js = (v: string) => JSON.stringify(v.replaceAll("\\", "/")).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** A connect() function for After Effects, which starts the listener or throws what is wrong. */
export const connectFunction = (agent: string, root: string, mailbox: string): string => `  function connect() {
    var running = $.global.AE_MCP_AGENT, agent = new File(${js(agent)}), old, i, f;
    // After Effects can drop the listener's timer without telling it, so never trust an old one.
    if (running) { running.stop(); $.global.AE_MCP_AGENT = undefined; }
    if (!agent.exists) throw new Error("part of it is missing. Run npm install in the project folder, then npm run connect.");
    $.global.AE_MCP_RUNTIME_ROOT_OVERRIDE = ${js(root)};
    $.global.AE_MCP_AGENT_MAILBOX = ${js(mailbox)};
    // One that froze still looks busy for 15 minutes, and would count as a second After Effects.
    old = new Folder(${js(mailbox)} + "/instances").getFiles();
    for (i = 0; i < old.length; i++) { f = new File(old[i].fsName + "/heartbeat.json"); if (f.exists) f.remove(); }
    $.evalFile(agent);
    running = $.global.AE_MCP_AGENT;
    if (!running || running.state.taskId === null) throw new Error("the listener did not start");
    if (running.state.dir === null) {
      running.stop();
      $.global.AE_MCP_AGENT = undefined;
      throw new Error("After Effects can't write files. Turn on Edit > Preferences > Scripting & Expressions > Allow Scripts to Write Files and Access Network");
    }
  }`;

export const connectScript = (agent: string, root: string, mailbox: string, home: string): string => `// Made by GotMotion. In After Effects 2024: File > Scripts > Run Script File.
(function () {
${connectFunction(agent, root, mailbox)}
  if (parseInt(app.version, 10) < 24) { alert("GotMotion needs After Effects 2024 or later."); return; }
  try { connect(); } catch (e) { alert("GotMotion could not connect: " + e.message); return; }
${panelScript(js(home))}
})();
`;

/** The listener's script, its folder and its mailbox. The bridge decides these, so ask it instead of repeating the paths here. */
export async function bridgePaths(): Promise<[string, string, string]> {
  const config = await import(new URL("config.js", import.meta.resolve("@kumoproductions/mcp-aftereffects")).href);
  return [config.AGENT_JSX, config.RUNTIME_ROOT, config.RUNTIME_DIR];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "out"), home = join(out, "panel"), output = join(out, "connect.jsx");
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, "start.cmd"), '@cd /d "%~dp0..\\.."\r\n@start "GotMotion is working" /min node app\\panel\\worker.ts\r\n');
  saveMascot(home);
  saveSounds(home);
  writeFileSync(output, connectScript(...await bridgePaths(), home));
  console.log(`Wrote ${output}\nIn After Effects: File > Scripts > Run Script File, and choose it.`);
}

// The GotMotion panel: old-style JavaScript (ES3) that runs inside After Effects.
// It leaves a job for worker.ts to do, then shows what worker.ts reports back.
import { ACTIONS, hint, isAction, problem, WALK } from "./actions.ts";

/** Expects a connect() function around it. home is the folder shared with the worker. */
export const panelScript = (home: string): string => `
  var HOME = ${home}, STALE = 15000, SILENT = 60000;
  var before = $.global.GOTMOTION;
  if (before) { try { app.cancelTask(before.task); before.win.close(); } catch (e1) {} }
  var WALK = ${WALK}, ACTIONS = ${JSON.stringify(ACTIONS)}, isAction = ${isAction}, problem = ${problem}, hint = ${hint};
  var paths = [], job = null, replace = false, beat = "", heard = 0;

  var win = new Window("palette", "GotMotion");
  win.orientation = "column"; win.alignChildren = ["fill", "top"]; win.margins = 14; win.spacing = 10;
  function row(label, type, start) {
    var g = win.add("group"), t = g.add("statictext", undefined, label), d;
    t.preferredSize.width = 70;
    d = g.add(type, undefined, start);
    d.preferredSize.width = 210;
    return d;
  }
  var files = row("Character", "dropdownlist", []), actions = row("Animation", "edittext", "walk");
  var warning = win.add("statictext", undefined, "");
  warning.preferredSize = [290, 18];
  warning.graphics.foregroundColor = warning.graphics.newPen(warning.graphics.PenType.SOLID_COLOR, [0.95, 0.3, 0.3, 1], 1);
  var button = win.add("button", undefined, "Animate");
  var log = win.add("statictext", undefined, "", { multiline: true });
  log.preferredSize = [290, 190];

  /** Lists the .ai files in the project. Picks one only when there is no choice to make. */
  function list() {
    var found = [], names = [], seen = {}, i, item, chosen = files.selection ? paths[files.selection.index] : null;
    for (i = 1; i <= app.project.numItems; i++) {
      item = app.project.item(i);
      if (!(item instanceof FootageItem) || !item.file || !/\\.ai$/i.test(String(item.file.name)) || seen[item.file.fsName]) continue;
      seen[item.file.fsName] = true;
      found.push(item.file.fsName);
      names.push(String(item.file.displayName || item.file.name));
    }
    if (found.join("|") !== paths.join("|") || !found.length) {
      paths = found;
      files.removeAll();
      for (i = 0; i < names.length; i++) files.add("item", names[i]);
      for (i = 0; i < paths.length; i++) if (paths[i] === chosen || paths.length === 1) files.selection = i;
      if (!job) log.text = !paths.length ? "Import a .ai character sheet into your project, then click here."
        : paths.length > 1 && !files.selection ? "Choose which character to animate." : "Ready.";
    }
    check();
  }
  /** Keeps Animate off only for an empty box. Unknown words get a note, but Claude still tries. */
  function check() {
    warning.text = hint(typed()) || "";
    button.enabled = !job && !!files.selection && !problem(typed());
  }
  /** After Effects sometimes drops repeating timers, so start any that have gone quiet. */
  function wake() {
    var agent = $.global.AE_MCP_AGENT, now = new Date().getTime();
    if (!agent) connect();
    else if (now - agent.state.lastHeartbeatAt > STALE) {
      try { app.cancelTask(agent.state.taskId); } catch (e2) {}
      agent.state.taskId = app.scheduleTask("$.global.AE_MCP_AGENT.tick()", 250, true);
      agent.tick();
    }
    if (now - me.polled > 5000) {
      try { app.cancelTask(me.task); } catch (e3) {}
      me.task = app.scheduleTask("$.global.GOTMOTION.poll()", 1000, true);
      me.polled = now;
    }
  }
  function finish(text) { job = null; log.text = text; list(); }
  function read(name) {
    var f = new File(HOME + "/" + name), text;
    f.encoding = "UTF-8";
    if (!f.exists || !f.open("r")) return null;
    text = f.read(); f.close();
    return text;
  }
  /** What the user typed, on one line. ExtendScript has no trim(). */
  function typed() { return String(actions.text).replace(/\\s+/g, " ").replace(/^ | $/g, "").toLowerCase(); }
  function go() {
    var f, start;
    if (job || !files.selection) return;
    if (problem(typed())) return check();
    wake();
    job = "job" + new Date().getTime();
    f = new File(HOME + "/job.txt");
    f.encoding = "UTF-8"; f.lineFeed = "Unix";
    start = new File(HOME + "/start.cmd");
    if (!start.exists || !f.open("w")) return finish("GotMotion's files are missing. Run npm run connect in its folder, then open this panel again.");
    f.write([job, typed(), replace ? "replace" : "keep", paths[files.selection.index]].join("\\n"));
    f.close();
    replace = false; button.text = "Animate"; button.enabled = false;
    beat = ""; heard = new Date().getTime();
    log.text = "Starting...";
    if (!start.execute()) finish("I couldn't start the agent. Check that Node.js is installed.");
  }
  /** Status file: job, state, counter, then what has happened so far. */
  function poll() {
    var now = new Date().getTime(), text, lines, steps;
    me.polled = now;
    wake();
    if (!job) return;
    text = read("status.txt");
    lines = text ? text.replace(/\\r/g, "").split("\\n") : [];
    if (lines[0] === job) {
      steps = lines.slice(3).join("\\n");
      if (lines[2] !== beat) { beat = lines[2]; heard = now; }
      if (lines[1] === "working") log.text = steps;
      else {
        if (lines[1] === "replace") { replace = true; button.text = "Replace the old animation"; }
        return finish(steps);
      }
    }
    if (now - heard > SILENT) finish("The agent stopped. Check that Node.js and Claude Code are installed and signed in, then try again.");
  }

  var me = { win: win, poll: poll, go: go, task: null, polled: 0 };
  $.global.GOTMOTION = me;
  function changed() { replace = false; button.text = "Animate"; check(); }
  files.onChange = changed; actions.onChanging = changed;
  button.onClick = go;
  win.onActivate = function () { wake(); list(); };
  try { win.addEventListener("mousemove", wake); } catch (e4) {}
  win.onClose = function () { try { app.cancelTask(me.task); } catch (e5) {} };
  list();
  wake();
  win.center();
  win.show();
`;

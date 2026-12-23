// The GotMotion chat: old-style JavaScript (ES3) that runs inside After Effects.
// The questions and suggestions are written here, so they appear at once. Claude does the cutting and animating:
// the chat leaves a job for worker.ts, then shows what worker.ts reports back.
import { ACTIONS, hint, improve, isAction, WALK, wish } from "./actions.ts";
import { COLOURS } from "./look.ts";

/** Expects a connect() function around it. home is the folder shared with the worker. */
export const panelScript = (home: string): string => `
  var HOME = ${home}, STALE = 15000, SILENT = 60000, SLOW = 8000, tries = 0;
  var before = $.global.GOTMOTION;
  if (before) { try { app.cancelTask(before.task); before.win.close(); } catch (e1) {} }
  var WALK = ${WALK}, ACTIONS = ${JSON.stringify(ACTIONS)}, isAction = ${isAction}, hint = ${hint}, wish = ${wish}, improve = ${improve};
  var COLOURS = ${JSON.stringify(COLOURS)};
  var CAN = "I can cut up a two-legged .ai character, then make it walk, wave, jump or try anything else you type.\\n"
    + "I can't use PNG or JPG images, animate animals, or move a character across the screen yet.";
  var OTHER = "Another character", BETTER = "Make it better", YES = "Yes, replace it", NO = "No, keep it";
  /** stage is what the next message answers: "pick" a character, choose an "action", or whether to "replace". */
  var stage = "pick", paths = [], names = [], file = null, action = "", ideas = [], animated = false, polish = false;
  var job = null, kind = "", began = 0, step = "", beat = "", heard = 0, lines = [], offers = [];

  var win = new Window("palette", "GotMotion");
  win.orientation = "column"; win.alignChildren = ["fill", "top"]; win.margins = 14; win.spacing = 10;
  /** Colours are extra: if After Effects refuses one, the chat still works. */
  function paint(item, colour) {
    var g = item.graphics;
    try {
      if (item === win) g.backgroundColor = g.newBrush(g.BrushType.SOLID_COLOR, colour.concat(1));
      else g.foregroundColor = g.newPen(g.PenType.SOLID_COLOR, colour.concat(1), 1);
    } catch (e8) {}
  }
  /** Draws a button as a coloured pill. Falls back to the normal button. */
  function pill(button, normal, over) {
    button.onDraw = function (state) {
      try {
        var g = this.graphics, w = this.size[0], h = this.size[1], text = this.text, on = this.enabled, size;
        var brush = g.newBrush(g.BrushType.SOLID_COLOR, (on ? (state && state.mouseOver ? over : normal) : COLOURS.off).concat(1));
        g.newPath(); g.ellipsePath(0, 0, h, h); g.fillPath(brush);
        g.newPath(); g.ellipsePath(w - h, 0, h, h); g.fillPath(brush);
        g.newPath(); g.rectPath(h / 2, 0, w - h, h); g.fillPath(brush);
        size = g.measureString(text, g.font);
        g.drawString(text, g.newPen(g.PenType.SOLID_COLOR, (on ? COLOURS.text : COLOURS.offText).concat(1), 1), (w - size[0]) / 2, (h - size[1]) / 2, g.font);
      } catch (e9) { this.onDraw = null; try { this.graphics.drawOSControl(); } catch (e10) {} }
    };
  }
  paint(win, COLOURS.window);
  var top = win.add("group"); top.spacing = 12;
  var doll = null, face = "";
  /** Shows one of the mascot's pictures. It's only for fun, so a missing picture is skipped. */
  function mood(name) {
    var f;
    if (name === face) return;
    face = name;
    try {
      f = new File(HOME + "/" + name + ".png");
      if (!f.exists) return;
      if (doll) doll.image = f;
      else { doll = top.add("image", undefined, f); doll.preferredSize = [72, 72]; }
    } catch (e11) {}
  }
  mood("happy");
  var words = top.add("group"); words.orientation = "column"; words.alignChildren = ["left", "center"]; words.spacing = 4;
  var title = words.add("statictext", undefined, "GotMotion");
  try { title.graphics.font = ScriptUI.newFont("Arial", "BOLD", 20); } catch (e12) {}
  paint(title, COLOURS.title);
  var IDLE = "Ready when you are!", progress = words.add("statictext", undefined, IDLE);
  progress.preferredSize = [270, 20];
  paint(progress, COLOURS.status);
  var chat = win.add("edittext", undefined, "", { multiline: true, readonly: true, scrolling: true });
  chat.preferredSize = [360, 300];
  var buttons = [], r, row, b;
  for (r = 0; r < 2; r++) {
    row = win.add("group"); row.spacing = 8;
    for (b = 0; b < 2; b++) {
      buttons.push(row.add("button", undefined, ""));
      buttons[buttons.length - 1].preferredSize = [176, 28];
      pill(buttons[buttons.length - 1], COLOURS.idea, COLOURS.ideaOver);
    }
  }
  var bottom = win.add("group"); bottom.spacing = 8;
  var input = bottom.add("edittext", undefined, "");
  input.preferredSize = [280, 26];
  var send = bottom.add("button", undefined, "Send");
  send.preferredSize = [72, 28];
  pill(send, COLOURS.send, COLOURS.sendOver);

  /** Adds a message, and scrolls to it: text put in through textselection leaves the view at the end. */
  function say(who, text) {
    var all;
    lines.push(who + ": " + text);
    if (lines.length > 60) lines.shift();
    all = lines.join("\\n\\n") + "\\n";
    chat.text = "";
    try { chat.textselection = all; } catch (e2) {}
    if (!chat.text) chat.text = all;
  }
  function bot(text) { say("GotMotion", text); }
  /** Shows up to four suggestions. Each is [label, what clicking it answers]. */
  function offer(list) {
    offers = list;
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].visible = i < list.length;
      buttons[i].text = i < list.length ? (list[i][0].length > 26 ? list[i][0].substring(0, 24) + "..." : list[i][0]) : "";
    }
  }
  /** Finds the .ai files in the project. Returns true if they changed. */
  function list() {
    var found = [], called = [], seen = {}, i, item, changed;
    for (i = 1; i <= app.project.numItems; i++) {
      item = app.project.item(i);
      if (!(item instanceof FootageItem) || !item.file || !/\\.ai$/i.test(String(item.file.name)) || seen[item.file.fsName]) continue;
      seen[item.file.fsName] = true;
      found.push(item.file.fsName);
      called.push(String(item.file.displayName || item.file.name));
    }
    changed = found.join("|") !== paths.join("|");
    paths = found; names = called;
    return changed;
  }
  function askCharacter() {
    var i, text, choices = [];
    stage = "pick"; list();
    for (i = 0; i < names.length; i++) choices.push([names[i], String(i + 1)]);
    if (!names.length) bot("I don't see a character yet. Import a .ai character sheet into your project, then click this window.");
    else if (names.length === 1) bot("I found " + names[0] + ". Should I cut it up? Click it below, or type yes.");
    else {
      text = "Which one would you like to cut up? Click one, or type its name or number.";
      for (i = 0; i < names.length; i++) text += "\\n  " + (i + 1) + ". " + names[i];
      bot(text);
    }
    offer(choices.slice(0, 4));
  }
  function askAction(text) {
    var choices = [], i;
    stage = "action";
    bot(text);
    if (polish) choices.push([BETTER, BETTER]);
    for (i = 0; i < ideas.length && choices.length < 3; i++) choices.push([ideas[i], ideas[i]]);
    choices.push([OTHER, OTHER]);
    offer(choices);
  }
  /** Which file a message means, or -1. Only an unmistakable match counts. */
  function which(text) {
    var i, stem, near = [], same = [];
    if (/^#?[0-9]+$/.test(text)) { i = parseInt(text.replace("#", ""), 10) - 1; if (i >= 0 && i < names.length) return i; }
    if (names.length === 1 && /^(y|yes|yep|yeah|ok|okay|sure|go|cut it( up)?|yes please)$/.test(text)) return 0;
    for (i = 0; i < names.length; i++) {
      stem = names[i].toLowerCase().replace(/\\.ai$/, "");
      if (text === stem || text === stem + ".ai") same.push(i);
      else if (text.indexOf(stem) >= 0 || (text.length > 2 && stem.indexOf(text) >= 0)) near.push(i);
    }
    if (same.length) return same.length === 1 ? same[0] : -1;
    return near.length === 1 ? near[0] : -1;
  }
  function cut() {
    animated = false; polish = false; ideas = [];
    bot("Cutting it up now. This takes about a minute. You'll see it in After Effects before we animate anything.");
    start("cut", "", "keep");
  }
  function animate(old) {
    bot(action === "walk" ? "Adding a walk. This one is quick." : "Working on \\"" + action + "\\". You'll see a first version in under a minute.");
    start("animate", action, old);
  }
  /** Turns sounds off or on. The worker looks for this file before it plays one. */
  function mute(off) {
    var f = new File(HOME + "/muted.txt"), done = false;
    if (!off) done = !f.exists || f.remove();
    else if (f.open("w")) { f.write("muted"); f.close(); done = true; }
    bot(!done ? "I couldn't change the sound setting." : (off ? "Sounds are off. Type \\"unmute\\" to bring them back." : "Sounds are on!"));
  }
  /** Answers one message. */
  function answer(raw) {
    var text = raw.toLowerCase().replace(/[.!?]+$/, ""), i, note;
    if (/^(help|what (else )?can (you|it|he|she|they) do)$/.test(text)) return bot(CAN);
    if (/^(mute|(turn )?(the )?sounds? off|turn off (the )?sounds?)$/.test(text)) return mute(true);
    if (/^(unmute|(turn )?(the )?sounds? on|turn on (the )?sounds?)$/.test(text)) return mute(false);
    if (stage === "pick") {
      list();
      i = which(text);
      if (i < 0) { if (names.length) bot("I'm not sure which one you mean."); return askCharacter(); }
      file = paths[i];
      return cut();
    }
    if (stage === "replace" && /^(y|yes|yep|yeah|ok|okay|sure|replace)\\b/.test(text)) return animate("replace");
    if (stage === "replace" && /^(n|no|nope|keep)\\b/.test(text)) { animated = true; return askAction("OK, I left it alone. If you pick another action, it will replace the old one."); }
    if (/^(another|a different|different|new) (character|one|sprite)$/.test(text)) return askCharacter();
    if (/^(re-?cut|cut)( (it|him|her|them))?( up)?( again)?$/.test(text)) return cut();
    note = improve(raw);
    if (stage === "action" && note !== null) {
      if (!polish) return bot(animated ? "The built-in walk is always the same. Type something like \\"happy walk\\" and I'll make one I can improve." : "There's nothing to improve yet. Tell me an action first.");
      bot(note ? "OK, I'll change that. This takes about a minute." : "I'll ask the judge what to improve, then fix it. This takes about a minute.");
      return start("better", note, "again");
    }
    if (stage === "replace") return bot("Should I replace the old animation? Type yes or no.");
    action = wish(raw);
    if (!action) return bot("Tell me an action, like walk or wave.");
    note = hint(action);
    if (note) bot(note);
    animate(animated ? "again" : "keep");
  }
  /** What a person typed, on one line. ExtendScript has no trim(). */
  function clean(text) { return String(text).replace(/\\s+/g, " ").replace(/^ | $/g, ""); }
  function hear(label, value) {
    if (job || !label) return;
    say("You", label);
    answer(value);
  }
  function submit() {
    var text = clean(input.text);
    if (job || !text) return;
    input.text = "";
    hear(text, text);
  }
  function busy(on) {
    send.enabled = input.enabled = !on;
    if (on) offer([]);
    else progress.text = IDLE;
  }

  /** After Effects sometimes drops repeating timers, so start any that have gone quiet. */
  function wake() {
    var agent = $.global.AE_MCP_AGENT, now = new Date().getTime();
    if (!agent) connect();
    else if (now - agent.state.lastHeartbeatAt > STALE) {
      try { app.cancelTask(agent.state.taskId); } catch (e3) {}
      agent.state.taskId = app.scheduleTask("$.global.AE_MCP_AGENT.tick()", 250, true);
      agent.tick();
    }
    if (now - me.polled > 5000) {
      try { app.cancelTask(me.task); } catch (e4) {}
      me.task = app.scheduleTask("$.global.GOTMOTION.poll()", 1000, true);
      me.polled = now;
    }
  }
  function read(name) {
    var f = new File(HOME + "/" + name), text;
    f.encoding = "UTF-8";
    if (!f.exists || !f.open("r")) return null;
    text = f.read(); f.close();
    return text;
  }
  /** Leaves a job for the worker, and starts it. */
  function start(what, typed, old) {
    var f, launcher = new File(HOME + "/start.cmd");
    wake();
    kind = what; job = "job" + new Date().getTime();
    f = new File(HOME + "/job.txt");
    f.encoding = "UTF-8"; f.lineFeed = "Unix";
    if (!launcher.exists || !f.open("w")) return finish("failed", "My files are missing. Run npm run connect in the GotMotion folder, then open this window again.", []);
    f.write([job, what, typed, old, file].join("\\n"));
    f.close();
    began = heard = new Date().getTime(); beat = ""; step = "Starting"; tries = 1;
    mood("happy");
    busy(true);
    tell(began);
    if (!launcher.execute()) finish("failed", "I couldn't start. Check that Node.js is installed.", []);
  }
  /** The current step, and how long this job has taken. */
  function tell(now) {
    var s = Math.floor((now - began) / 1000), rest = s % 60;
    // It snips while cutting, and dances while animating.
    if (kind === "cut") mood(face === "snip" ? "snap" : "snip");
    else mood(face === "happy" ? "proud" : "happy");
    progress.text = step + "... " + Math.floor(s / 60) + ":" + (rest < 10 ? "0" : "") + rest;
  }
  function finish(state, text, found) {
    job = null;
    busy(false);
    mood(state === "done" ? "proud" : (state === "failed" ? "oops" : "happy"));
    if (state === "replace") { stage = "replace"; bot(text); return offer([[YES, "yes"], [NO, "no"]]); }
    if (kind === "cut") {
      if (state === "failed") { bot(text); return askCharacter(); }
      ideas = found.length ? found : ["walk", "wave", "jump"];
      return askAction(text + "\\n\\nWhat should it do? Click one, or type anything. If a part looks wrong, type \\"cut it again\\".");
    }
    if (state === "done") { animated = true; if (kind === "animate") polish = action !== "walk"; }
    askAction(text + "\\n\\n" + (polish ? "I can make it better, or tell me a new action to replace it." : (animated ? "Want another? A new action replaces this one." : "What else should it do?")));
  }
  /** Status file: job, state, counter, suggestions, then the message. While working, the last line is the current step. */
  function poll() {
    var now = new Date().getTime(), text, parts;
    me.polled = now;
    wake();
    if (!job) return;
    text = read("status.txt");
    parts = text ? text.replace(/\\r/g, "").split("\\n") : [];
    if (parts[0] === job) {
      if (parts[2] !== beat) { beat = parts[2]; heard = now; }
      if (parts[1] !== "working") return finish(parts[1], parts.slice(4).join("\\n"), parts[3] ? parts[3].split("|") : []);
      step = parts[parts.length - 1];
    }
    // Windows sometimes doesn't start the worker, so try again before giving up.
    if (!beat && tries < 3 && now - began > SLOW * tries) { tries++; new File(HOME + "/start.cmd").execute(); }
    if (now - heard > SILENT) return finish("failed", "I stopped unexpectedly. Check that Node.js is installed, then try again.", []);
    tell(now);
  }

  var me = { win: win, poll: poll, task: null, polled: 0 };
  $.global.GOTMOTION = me;
  function tap(i) { return function () { if (offers[i]) hear(offers[i][0], offers[i][1]); }; }
  for (b = 0; b < buttons.length; b++) buttons[b].onClick = tap(b);
  send.onClick = submit;
  // Enter can arrive both ways. The second finds an empty box and does nothing.
  win.defaultElement = send;
  try { input.addEventListener("keydown", function (e) { if (e.keyName === "Enter") submit(); }); } catch (e5) {}
  win.onActivate = function () { wake(); if (!job && stage === "pick" && list()) askCharacter(); };
  try { win.addEventListener("mousemove", wake); } catch (e6) {}
  win.onClose = function () { try { app.cancelTask(me.task); } catch (e7) {} };
  bot("Hi! I cut a character into moving parts, then animate it.\\n" + CAN + "\\nI'll play a sound when I finish. Type \\"mute\\" to turn sounds off.");
  askCharacter();
  wake();
  win.center();
  win.show();
`;

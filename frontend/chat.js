// What GotMotion says, and what it does with each answer. Nothing here knows how the page looks.
(function (scope) {
  "use strict";
  const CAN = "I can cut up a two-legged .ai character, then make it walk, wave, jump or try anything else you type.\n"
    + "I can't use PNG or JPG images, animate animals, or move a character across the screen yet.";
  const OTHER = "Another character", BETTER = "Make it better";

  /**
   * link does the work: characters() lists { name, file }, run(job) resolves to { state, text, ideas, picture }, mute(off).
   * view shows it: say(who, text, picture), offer([[label, answer]]), busy(on, kind), mood(name).
   * words holds wish(), hint() and improve(), shared with the rest of GotMotion.
   */
  scope.createChat = function (link, view, words) {
    // What the next message answers: "pick" a character, choose an "action", or whether to "replace".
    let stage = "pick", found = [], file = "", action = "", ideas = [], animated = false, polish = false, working = false;
    const bot = (text, picture) => view.say("bot", text, picture);

    const look = async () => {
      const before = found.map((c) => c.file).join("|");
      found = await link.characters();
      return before !== found.map((c) => c.file).join("|");
    };
    function askCharacter() {
      stage = "pick";
      if (!found.length) bot("I don't see a character yet. Import a .ai character sheet into your project.");
      else if (found.length === 1) bot(`I found ${found[0].name}. Should I cut it up?`);
      else bot(`Which one would you like to cut up?\n${found.map((c, i) => `${i + 1}. ${c.name}`).join("\n")}`);
      view.offer(found.slice(0, 6).map((c, i) => [c.name, String(i + 1)]));
    }
    function askAction(text, picture) {
      stage = "action";
      bot(text, picture);
      view.offer([...(polish ? [[BETTER, BETTER]] : []), ...ideas.map((idea) => [idea, idea]), [OTHER, OTHER]]);
    }
    /** The character a message means. Only an unmistakable match counts. */
    function which(text) {
      const number = /^#?(\d+)$/.exec(text);
      if (number && found[number[1] - 1]) return found[number[1] - 1];
      if (found.length === 1 && /^(y|yes|yep|yeah|ok|okay|sure|go|cut it( up)?|yes please)$/.test(text)) return found[0];
      const stem = (c) => c.name.toLowerCase().replace(/\.ai$/, "");
      const same = found.filter((c) => text === stem(c) || text === `${stem(c)}.ai`);
      const near = found.filter((c) => text.includes(stem(c)) || (text.length > 2 && stem(c).includes(text)));
      return same.length ? (same.length === 1 ? same[0] : undefined) : (near.length === 1 ? near[0] : undefined);
    }

    async function work(kind, old, note = "") {
      working = true;
      view.offer([]);
      view.busy(true, kind);
      let result;
      try { result = await link.run({ kind, action: kind === "animate" ? action : note, old, file }); }
      catch (e) { result = { state: "failed", text: `I had to stop: ${e.message}`, ideas: [] }; }
      working = false;
      view.busy(false, kind);
      view.mood(result.state === "done" ? "proud" : result.state === "failed" ? "oops" : "happy");
      if (result.state === "replace") {
        stage = "replace";
        bot(result.text);
        return view.offer([["Yes, replace it", "yes"], ["No, keep it", "no"]]);
      }
      if (kind === "cut") {
        if (result.state === "failed") { bot(result.text); await look(); return askCharacter(); }
        ideas = result.ideas.length ? result.ideas : ["walk", "wave", "jump"];
        return askAction(`${result.text}\n\nWhat should it do? If a part looks wrong, type "cut it again".`, result.picture);
      }
      if (result.state === "done") { animated = true; if (kind === "animate") polish = action !== "walk"; }
      askAction(`${result.text}\n\n${polish ? "I can make it better, or tell me a new action to replace it." : animated ? "Want another? A new action replaces this one." : "What else should it do?"}`, result.picture);
    }
    function cut() {
      animated = false; polish = false; ideas = [];
      bot("Cutting it up now. This takes about a minute. You'll see it before we animate anything.");
      return work("cut", "keep");
    }
    function animate(old) {
      bot(action === "walk" ? "Adding a walk. This one is quick." : `Working on "${action}". You'll see a first version in under a minute.`);
      return work("animate", old);
    }

    async function mute(off) {
      const done = await link.mute(off);
      bot(!done ? "I couldn't change the sound setting." : off ? 'Sounds are off. Type "unmute" to bring them back.' : "Sounds are on!");
    }
    async function answer(raw) {
      const text = raw.toLowerCase().replace(/[.!?]+$/, "");
      if (/^(help|what (else )?can (you|it|he|she|they) do)$/.test(text)) return bot(CAN);
      if (/^(mute|(turn )?(the )?sounds? off|turn off (the )?sounds?)$/.test(text)) return mute(true);
      if (/^(unmute|(turn )?(the )?sounds? on|turn on (the )?sounds?)$/.test(text)) return mute(false);
      if (stage === "pick") {
        await look();
        const character = which(text);
        if (!character) { if (found.length) bot("I'm not sure which one you mean."); return askCharacter(); }
        file = character.file;
        return cut();
      }
      if (stage === "replace" && /^(y|yes|yep|yeah|ok|okay|sure|replace)\b/.test(text)) return animate("replace");
      if (stage === "replace" && /^(n|no|nope|keep)\b/.test(text)) { animated = true; return askAction("OK, I left it alone. If you pick another action, it will replace the old one."); }
      if (/^(another|a different|different|new) (character|one|sprite)$/.test(text)) { await look(); return askCharacter(); }
      if (/^(re-?cut|cut)( (it|him|her|them))?( up)?( again)?$/.test(text)) return cut();
      const change = words.improve(raw);
      if (stage === "action" && change !== null) {
        if (!polish) return bot(animated ? 'The built-in walk is always the same. Type something like "happy walk" and I\'ll make one I can improve.' : "There's nothing to improve yet. Tell me an action first.");
        bot(change ? "OK, I'll change that. This takes about a minute." : "I'll ask the judge what to improve, then fix it. This takes about a minute.");
        return work("better", "again", change);
      }
      if (stage === "replace") return bot("Should I replace the old animation? Type yes or no.");
      action = words.wish(raw);
      if (!action) return bot("Tell me an action, like walk or wave.");
      const note = words.hint(action);
      if (note) bot(note);
      return animate(animated ? "again" : "keep");
    }

    return {
      async open() {
        view.mood("happy");
        bot(`Hi! I cut a character into moving parts, then animate it.\n${CAN}\nI'll play a sound when I finish. Type "mute" to turn sounds off.`);
        await look();
        askCharacter();
      },
      /** Takes one message. label is what the person sees, value is what it means. */
      async hear(label, value = label) {
        const text = value.replace(/\s+/g, " ").trim();
        if (working || !text) return;
        view.say("you", label.trim());
        await answer(text);
      },
      /** Call now and then, so newly imported characters show up by themselves. */
      async refresh() { if (!working && stage === "pick" && await look() && !working) askCharacter(); },
    };
  };
})(typeof window === "undefined" ? globalThis : window);

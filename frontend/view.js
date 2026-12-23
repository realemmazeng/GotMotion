// Puts the chat on the page. To change how it looks, start with style.css and index.html.
(function () {
  "use strict";
  const el = (id) => document.getElementById(id);
  const shared = window.GOTMOTION;
  if (!shared) { el("status").textContent = 'Run "npm run panel" in the GotMotion folder first.'; return; }

  let step = "", began = 0, clock = 0, kind = "", face = "";
  function mood(name) { if (name !== face) el("mascot").innerHTML = shared.mascot[face = name]; }
  function tick() {
    const s = Math.floor((Date.now() - began) / 1000);
    el("status").textContent = `${step}... ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    // It snips while cutting, and dances while animating.
    if (kind === "cut") mood(face === "snip" ? "snap" : "snip"); else mood(face === "happy" ? "proud" : "happy");
  }
  /** Keeps the newest message in view, also when the buttons below take up more room. */
  const newest = () => { el("messages").scrollTop = el("messages").scrollHeight; };
  window.addEventListener("resize", newest);
  const view = {
    mood,
    say(who, text, picture) {
      const bubble = document.createElement("div");
      bubble.className = `message ${who}`;
      bubble.textContent = text;
      if (picture) {
        const img = document.createElement("img");
        img.alt = "Preview";
        img.onload = newest;
        img.onerror = () => img.remove();
        img.src = picture;
        bubble.append(img);
      }
      el("messages").append(bubble);
      newest();
    },
    offer(list) {
      el("ideas").replaceChildren(...list.map(([label, answer]) => {
        const button = document.createElement("button");
        button.type = "button"; button.textContent = button.title = label;
        button.onclick = () => chat.hear(label, answer);
        return button;
      }));
      newest();
    },
    busy(on, what) {
      clearInterval(clock);
      el("input").disabled = el("send").disabled = on;
      el("mascot").classList.toggle("working", on);
      if (on) { kind = what; step = "Starting"; began = Date.now(); tick(); clock = setInterval(tick, 700); }
      else { el("status").textContent = "Ready when you are!"; el("input").focus(); }
    },
  };

  const adobe = window.__adobe_cep__, onStep = (text) => { step = text; };
  const link = adobe
    ? window.createLink({ root: shared.root, load: window.cep_node ? window.cep_node.require : window.require, onStep, evaluate: (script) => new Promise((done) => adobe.evalScript(script, done)) })
    : window.createPretendLink({ onStep });
  const chat = window.createChat(link, view, shared);

  el("form").onsubmit = (e) => { e.preventDefault(); const text = el("input").value; el("input").value = ""; chat.hear(text); };
  let told = "";
  async function check() {
    const trouble = await link.wake();
    if (trouble && trouble !== told) view.say("bot", trouble);
    told = trouble;
    if (!trouble) await chat.refresh();
  }
  chat.open().then(() => { check(); setInterval(check, 5000); });
})();

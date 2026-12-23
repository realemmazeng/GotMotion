// The animations GotMotion can do. The panel and the worker both check typed text against this.
// The functions are old-style JavaScript (ES3), because the panel in After Effects runs copies of them.

/** A whole-word walk: "walk", "sneaky walk", "walking". Not "sidewalk". */
export const WALK = /\bwalk(ing|s)?\b/;

/** Things a body can do. Only used to decide whether to show a gentle note. It never blocks anything. */
export const ACTIONS = " walk wave jump run dance hop skip sit stand kneel crouch sneak climb crawl swim fly fall roll spin turn"
  + " kick punch throw catch lift push pull carry reach point clap nod shake bow shrug stretch yawn sleep breathe"
  + " idle look laugh cry cheer celebrate fight dodge block march jog sprint skate ride limp stumble slide land wiggle"
  + " cartwheel flip backflip salute bounce tiptoe stomp flex pose think panic shiver hug swing lean squat sway strut"
  + " tumble trip slip duck jab hit wobble shuffle twirl bob greet beckon shrink ";

/** True for a known action word, in forms like "jumps", "dancing" and "running". */
export function isAction(word: string): boolean {
  var forms = [word, word.replace(/s$/, ""), word.replace(/ing$/, ""), word.replace(/ing$/, "e"), word.replace(/(.)\1ing$/, "$1")];
  for (var i = 0; i < forms.length; i++) if (forms[i] && ACTIONS.indexOf(" " + forms[i] + " ") >= 0) return true;
  return false;
}

/** The action inside a chatty request: "Can you make her jump, please?" is "jump". */
export function wish(text: string): string {
  var t = text.toLowerCase().replace(/\s+/g, " ").replace(/^ | $/g, "").replace(/[.!?]+$/, "");
  t = t.replace(/,? please$/, "").replace(/^please /, "").replace(/^(can|could|would) you (please )?/, "");
  t = t.replace(/^(make|let|have) (it|him|her|them|the character) /, "").replace(/^(a|an) /, "");
  return /^walk(ing|s)?$/.test(t) ? "walk" : t;
}

/** What to change, when someone asks for a better version. "" means no details, and null means they asked for something else. */
export function improve(text: string): string | null {
  var found = /^(?:(?:can|could) you )?(?:please )?(?:make (?:it|him|her|them|this|that) better|improve (?:it|this|that)|improve|better)(?:$|[\s,.:;!?-]+)(.*)$/i.exec(text.replace(/\s+/g, " ").replace(/^ | $/g, ""));
  return found ? found[1]!.replace(/^please[.!?]*$/i, "") : null;
}

/** Why typed text can't be animated, or null when it can. Only an empty box stops it: Claude decides what is possible. */
export function problem(text: string): string | null {
  return text ? null : "Type an animation, like walk or wave.";
}

/** A gentle note for words that aren't known actions. Claude still tries, or says what the sprite is missing. */
export function hint(text: string): string | null {
  if (!text || WALK.test(text)) return null;
  var words = text.split(" ");
  for (var i = 0; i < words.length; i++) if (isAction(words[i]!)) return null;
  return "I don't recognise \"" + text + "\". I'll try, or tell you why I can't.";
}

// Works out which layer controls which body part, whatever the rig is called.
import type { Group, Layer, Prop } from "../after-effects/ae.ts";

export const ROLES = ["torso", "hips", "head", "left_arm", "right_arm", "left_leg", "right_leg"] as const;
export type Role = (typeof ROLES)[number];

const WORDS: Record<string, string[]> = {
  hips: ["hip", "hips", "pelvis", "cog"],
  head: ["head"],
  torso: ["torso", "spine", "chest", "body"],
  arm: ["hand", "wrist", "arm", "forearm"],
  leg: ["foot", "ankle", "leg"],
};

export interface Match { role: Role; layer: Layer; confidence: "high" | "low"; confirmed: boolean }
export interface Scan { matches: Match[]; questions: string[] }

export const words = (name: string): string[] =>
  name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z]+/).filter(Boolean);
export const label = (role: string): string => role.replace("_", " ");

/** Controller layers are what animators touch. Artwork and bones should be left alone. */
function isController(layer: Layer): boolean {
  const w = words(layer.name);
  return w[0] === "c" || w.some((x) => ["ctrl", "control", "controller"].includes(x));
}

function roleOf(layer: Layer): { role?: Role; missingSide?: string } {
  const w = words(layer.name);
  const part = Object.keys(WORDS).find((p) => WORDS[p]!.some((x) => w.includes(x)));
  if (!part) return {};
  if (part !== "arm" && part !== "leg") return { role: part as Role };
  const left = w.includes("l") || w.includes("left");
  const right = w.includes("r") || w.includes("right");
  return left === right ? { missingSide: part } : { role: `${left ? "left" : "right"}_${part}` as Role };
}

export function scanRig(layers: Layer[], confirmed: Map<Role, number> = new Map()): Scan {
  const matches: Match[] = [];
  const questions: string[] = [];
  const named = layers.map((layer) => ({ layer, controller: isController(layer), ...roleOf(layer) }));
  for (const n of named) {
    if (n.missingSide && n.controller) {
      questions.push(`Layer ${n.layer.index} "${n.layer.name}": is this the left or right ${n.missingSide}?`);
    }
  }
  for (const role of ROLES) {
    const chosen = layers.find((l) => l.index === confirmed.get(role));
    if (chosen) {
      matches.push({ role, layer: chosen, confidence: "high", confirmed: true });
      continue;
    }
    const all = named.filter((n) => n.role === role);
    const controllers = all.filter((n) => n.controller);
    const options = controllers.length > 0 ? controllers : all;
    if (options.length === 0) {
      questions.push(`I couldn't find the ${label(role)}. Which layer moves it?`);
      continue;
    }
    const sure = options.length === 1;
    if (!sure) {
      questions.push(`Which layer moves the ${label(role)}? Possible: ${options.map((o) => `${o.layer.index} "${o.layer.name}"`).join(" or ")}`);
    }
    matches.push({ role, layer: options[0]!.layer, confidence: sure ? "high" : "low", confirmed: false });
  }
  return { matches, questions };
}

// Internal match names work in every After Effects language.
export const TRANSFORM = "ADBE Transform Group";
export const EFFECTS = "ADBE Effect Parade";
export const DUIK_IK = "Pseudo/DUIK 2layer ik";

export function findProp(layer: Layer, path: string[]): Prop | undefined {
  const [top, ...rest] = path;
  let group: Group | null | undefined = top === TRANSFORM ? layer.transformGroup : layer.effectsGroup;
  for (const name of rest.slice(0, -1)) group = group?.groups.find((g) => g.matchName === name);
  return group?.properties.find((p) => p.matchName === rest.at(-1));
}

export const vector = (layer: Layer, matchName: string): number[] => {
  const v = findProp(layer, [TRANSFORM, matchName])?.value;
  return Array.isArray(v) ? v as number[] : [0, 0];
};

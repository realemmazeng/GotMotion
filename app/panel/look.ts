// How the chat looks: its colours, and the paper-doll mascot that reacts to what is happening.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { toPng } from "../cutting/draw.ts";

/** Red, green, blue from 0 to 1, as After Effects wants them. */
export const COLOURS = {
  window: [0.17, 0.13, 0.22], title: [1, 0.76, 0.86], status: [0.8, 0.74, 0.92],
  idea: [0.79, 0.71, 0.97], ideaOver: [0.88, 0.82, 1], send: [1, 0.62, 0.77], sendOver: [1, 0.73, 0.84],
  off: [0.32, 0.27, 0.39], text: [0.2, 0.12, 0.28], offText: [0.55, 0.49, 0.63],
};

export const MOODS = ["happy", "snip", "snap", "proud", "oops"] as const;
export type Mood = (typeof MOODS)[number];

const INK = "#3b2450";
const line = (d: string, width = 3.5, color = INK) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
/** Each arm swings from its shoulder pin. 0 hangs down, and a positive turn lifts it outwards. */
const FACE: Record<Mood, { eyes: string; mouth: string; arms: [number, number]; tilt: number }> = {
  happy: { eyes: "dots", mouth: "M55 52q5 5 10 0", arms: [25, 125], tilt: 0 },
  snip: { eyes: "dots", mouth: "M57 53h6", arms: [20, 75], tilt: -5 },
  snap: { eyes: "dots", mouth: "M57 53h6", arms: [30, 95], tilt: 5 },
  proud: { eyes: "smile", mouth: "M54 50q6 9 12 0", arms: [135, 135], tilt: 0 },
  oops: { eyes: "dots", mouth: "M55 55q5 -5 10 0", arms: [10, 10], tilt: 8 },
};

/** The mascot, 120 x 120, on a clear background. */
export function mascot(mood: Mood): string {
  const { eyes, mouth, arms, tilt } = FACE[mood];
  const pin = (x: number, y: number) => `<circle cx="${x}" cy="${y}" r="2.6" fill="#ffd76e" stroke="${INK}" stroke-width="1.5"/>`;
  const limb = (x: number, y: number, turn: number, long: number, held = "") =>
    `<g transform="rotate(${turn} ${x} ${y})"><rect x="${x - 5.5}" y="${y - 5}" width="11" height="${long}" rx="5.5" fill="#c9b5f7" stroke="${INK}" stroke-width="2.5"/>${held}</g>${pin(x, y)}`;
  const open = mood === "snip" ? 24 : 7;
  const scissors = mood === "snip" || mood === "snap"
    ? `<g transform="translate(75 101)">${[1, -1].map((s) => `<g transform="rotate(${open * s})"><path d="M0 0V17" stroke="#eef0fa" stroke-width="4" stroke-linecap="round"/><circle cx="0" cy="-6" r="4" fill="none" stroke="#ff8fb5" stroke-width="3"/></g>`).join("")}</g>` : "";
  const eye = (x: number) => eyes === "smile" ? line(`M${x - 4} 45q4 -5 8 0`) : `<circle cx="${x}" cy="44" r="3.6" fill="${INK}"/><circle cx="${x + 1.2}" cy="42.8" r="1.2" fill="#fff"/>`;
  const hearts = mood === "proud" ? [[20, 22], [100, 22]].map(([x, y]) => `<path d="M${x} ${y! + 6}c-9 -6 -5 -13 0 -8c5 -5 9 2 0 8z" fill="#ff8fb5"/>`).join("") : "";
  const drop = mood === "oops" ? `<path d="M88 24q6 8 0 11q-6 -3 0 -11z" fill="#9fd8ff"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120">
${limb(53, 91, 0, 25)}${limb(67, 91, 0, 25)}
<rect x="45" y="64" width="30" height="32" rx="11" fill="#ff9fc4" stroke="${INK}" stroke-width="2.5"/>
${limb(47, 73, arms[0], 25)}${limb(73, 73, -arms[1], 25, scissors && `<g transform="translate(-2 -8)">${scissors}</g>`)}
<g transform="rotate(${tilt} 60 66)">
<circle cx="60" cy="42" r="27" fill="#ffe9d6" stroke="${INK}" stroke-width="2.5"/>
<path d="M33.500 38C34 8 86 8 86.500 38C76 36 70 30 66 25C58 33 46 37 33.500 38z" fill="#c9b5f7" stroke="${INK}" stroke-width="2.500" stroke-linejoin="round"/>
${eye(50)}${eye(70)}<ellipse cx="42" cy="52" rx="4.500" ry="3" fill="#ffb3c7"/><ellipse cx="78" cy="52" rx="4.500" ry="3" fill="#ffb3c7"/>
${line(mouth, 3)}</g>${hearts}${drop}</svg>`;
}

/** Saves the mascot's pictures where the chat can find them. */
export function saveMascot(folder: string): void {
  for (const mood of MOODS) writeFileSync(join(folder, `${mood}.png`), toPng(mascot(mood).replace('width="120" height="120"', 'width="72" height="72"')));
}

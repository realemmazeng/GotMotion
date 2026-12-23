// The chat's sounds. After Effects scripts can only beep, so the worker plays these when a job ends.
import { spawn } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const RATE = 44100;
/** Notes as [pitch in Hz, start in seconds, length in seconds]. */
const TUNES = {
  // A quick climb that ends on a high note.
  done: [[523.25, 0, 0.35], [659.25, 0.09, 0.35], [783.99, 0.18, 0.4], [1046.5, 0.27, 0.75]],
  // Two soft falling notes: something needs you.
  oops: [[587.33, 0, 0.35], [440, 0.17, 0.6]],
} satisfies Record<string, [number, number, number][]>;
export type Sound = keyof typeof TUNES;

/** A music-box version of a tune, as a WAV file. */
export function wav(sound: Sound): Buffer {
  const notes = TUNES[sound], samples = Math.ceil(Math.max(...notes.map(([, start, long]) => start! + long!)) * RATE);
  const file = Buffer.alloc(44 + samples * 2);
  file.write("RIFF", 0); file.writeUInt32LE(36 + samples * 2, 4); file.write("WAVEfmt ", 8);
  file.writeUInt32LE(16, 16); file.writeUInt16LE(1, 20); file.writeUInt16LE(1, 22);
  file.writeUInt32LE(RATE, 24); file.writeUInt32LE(RATE * 2, 28); file.writeUInt16LE(2, 32); file.writeUInt16LE(16, 34);
  file.write("data", 36); file.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    let level = 0;
    for (const [pitch, start, long] of notes) {
      const t = i / RATE - start!;
      if (t < 0 || t > long!) continue;
      // Starts and ends at silence, so it never clicks.
      const shape = Math.min(1, t / 0.005) * Math.exp(-6 * t) * Math.min(1, (long! - t) / 0.05);
      level += shape * (Math.sin(2 * Math.PI * pitch! * t) + 0.25 * Math.sin(4 * Math.PI * pitch! * t));
    }
    file.writeInt16LE(Math.round(Math.max(-1, Math.min(1, level * 0.22)) * 32767), 44 + i * 2);
  }
  return file;
}

export function saveSounds(folder: string): void {
  for (const sound of Object.keys(TUNES) as Sound[]) writeFileSync(join(folder, `${sound}.wav`), wav(sound));
}

/** Plays a sound unless the user muted them. Resolves to whether it played, and never fails: a job matters more than its chime. */
export function play(folder: string, sound: Sound): Promise<boolean> {
  const file = join(folder, `${sound}.wav`);
  if (process.platform !== "win32" || existsSync(join(folder, "muted.txt")) || !existsSync(file)) return Promise.resolve(false);
  return new Promise((resolve) => {
    // The path goes in through the environment, so no character in it can break the command.
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "$ErrorActionPreference = 'Stop'; (New-Object System.Media.SoundPlayer $env:GOTMOTION_SOUND).PlaySync()"],
      { env: { ...process.env, GOTMOTION_SOUND: file }, stdio: "ignore", windowsHide: true, timeout: 10_000 });
    child.on("error", () => resolve(false));
    child.on("close", (code) => resolve(code === 0));
  });
}

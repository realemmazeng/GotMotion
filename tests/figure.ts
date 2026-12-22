// A made-up stick figure for the tests, built from a few measurements. No real character or saved cut is used.
import type { Recipe } from "../app/cutting/cutout.ts";

/** Hips 280 above the page top, knees 370, ankles 450, floor 460. Legs are 170 long, standing straight. */
export function figure(faces: "left" | "right" = "right"): Recipe {
  const x = 200;
  // The part turns around the same point it sits on, because the figure is drawn assembled.
  const part = (name: string, parent: string | null, y: number, far = false) => {
    const px = far ? x + 6 : x;
    return { name, parent, joint: [px, y] as [number, number], at: [px, y] as [number, number], far, show: [0] };
  };
  const side = (s: "Near" | "Far") => {
    const far = s === "Far";
    return [
      part(`${s} Thigh`, "Torso", 280, far), part(`${s} Shin`, `${s} Thigh`, 370, far), part(`${s} Foot`, `${s} Shin`, 450, far),
      part(`${s} Upper Arm`, "Torso", 180, far), part(`${s} Forearm`, `${s} Upper Arm`, 240, far), part(`${s} Hand`, `${s} Forearm`, 290, far),
    ];
  };
  // Front part first, as a real cut lists them.
  const parts = [...side("Near"), part("Head", "Torso", 170), part("Torso", null, 280), part("Pelvis", "Torso", 280), ...side("Far")];
  return { name: "Stick", sourceNames: ["stick"], page: [750, 500], background: [1, 1, 1], faces, ground: 460, sole: 460, zoom: 2, parts };
}

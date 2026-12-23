// A made-up, still character and a tiny stand-in for After Effects, so GotMotion runs without it.
import type { AeClient, Comp, Key, KeySpec, Layer, Op, Prop } from "../after-effects/ae.ts";
import { DUIK_IK, EFFECTS, findProp, TRANSFORM, vector } from "../rigged/rig.ts";

const prop = (matchName: string, value: unknown): Prop => ({ name: matchName, matchName, value });

export function demoLayers(): Layer[] {
  const layer = (index: number, name: string, x: number, y: number, duikArm = false): Layer => ({
    index, id: 100 + index, name, locked: false, parentIndex: null,
    transformGroup: {
      name: TRANSFORM, matchName: TRANSFORM, groups: [],
      properties: [
        prop("ADBE Anchor Point", [0, 0, 0]), prop("ADBE Position", [x, y, 0]),
        prop("ADBE Position_0", 0), prop("ADBE Position_1", 0), prop("ADBE Rotate Z", 0),
      ],
    },
    effectsGroup: duikArm ? {
      name: EFFECTS, matchName: EFFECTS, properties: [],
      groups: [{
        name: "IK", matchName: DUIK_IK, groups: [],
        properties: [prop(`${DUIK_IK}-0001`, 1), ...["11", "12", "13"].map((n) => prop(`${DUIK_IK}-00${n}`, 0))],
      }],
    } : null,
  });
  return [
    layer(1, "C | Head", 500, 200), layer(2, "Arm Controller L", 580, 500, true), layer(3, "Arm Controller R", 420, 500, true),
    layer(4, "Torso", 500, 480), layer(5, "Hips", 500, 520), layer(6, "Thigh L", 530, 540), layer(7, "Thigh R", 470, 540),
    layer(8, "Leg Controller L", 530, 900), layer(9, "Leg Controller R", 470, 900), layer(10, "head artwork", 0, 0),
  ];
}

export class DemoClient implements AeClient {
  layers: Layer[];
  frameRate: number;
  constructor(layers: Layer[] = demoLayers(), frameRate = 24) { this.layers = layers; this.frameRate = frameRate; }

  async listComps(): Promise<Comp[]> {
    return [{ id: 1, name: "Demo Character", layerCount: this.layers.length, frameRate: this.frameRate }];
  }

  async readLayers(): Promise<Layer[]> { return structuredClone(this.layers); }

  async run(_compId: number, ops: Op[], keepGoing = false): Promise<void> {
    let failed: unknown;
    for (const op of ops) {
      try { this.#one(op); } catch (e) { failed ??= e; if (!keepGoing) break; }
    }
    if (failed) throw failed;
  }

  async script(): Promise<never> { throw new Error("Demo mode has no After Effects, so sprites can't be mapped."); }

  #one({ operation, args }: Op): void {
    const layer = this.layers.find((l) => l.index === args.layer);
    if (!layer) throw new Error("no layers matched");
    if (operation === "layer.set_parent") {
      const move = (index: number | null | undefined, sign: number) => {
        const parent = this.layers.find((l) => l.index === index);
        const p = findProp(layer, [TRANSFORM, "ADBE Position"])!;
        if (!parent) return;
        const at = vector(parent, "ADBE Position"), anchor = vector(parent, "ADBE Anchor Point");
        p.value = (p.value as number[]).map((v, i) => v + sign * ((at[i] ?? 0) - (anchor[i] ?? 0)));
      };
      move(layer.parentIndex, 1);
      layer.parentIndex = args.parentLayer as number | null;
      move(layer.parentIndex, -1);
      return;
    }
    const p = findProp(layer, args.property as string[]);
    if (!p) throw new Error("property path not found on this layer");
    if (operation === "property.set") p.value = structuredClone(args.value);
    else if (operation === "property.separate_dimensions") return;
    else if (operation === "expression.set") p.expression = args.expression as string;
    else if (operation === "expression.remove") delete p.expression;
    else if (operation === "keyframe.remove") {
      if (!p.keyframes?.length) throw new Error("no such keyframe");
      p.keyframes.splice((args.keyIndex as number) - 1, 1);
      if (p.keyframes.length === 0) delete p.keyframes;
    } else if (operation === "keyframe.apply") {
      p.keyframes = (args.keys as KeySpec[]).map((k): Key => ({ time: k.time, value: k.value }));
    } else throw new Error(`the demo does not support ${operation}`);
  }
}

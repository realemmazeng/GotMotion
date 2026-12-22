// One user's working session: scan, preview, apply, verify, undo.
import type { AeClient, Comp } from "../after-effects/ae.ts";
import { scanRig, type Role } from "./rig.ts";
import { createWalk, type WalkSettings } from "../motion/gait.ts";
import { planWalk, stateMatches, type Plan } from "./walk.ts";

export class Session {
  #ae: AeClient;
  #roles = new Map<number, Map<Role, number>>();
  #plans = new Map<string, { comp: Comp; plan: Plan }>();
  #history: { comp: Comp; plan: Plan }[] = [];
  #next = 1;

  constructor(ae: AeClient) { this.#ae = ae; }

  listComps() { return this.#ae.listComps(); }

  async #comp(ref: string | number): Promise<Comp> {
    const hits = (await this.#ae.listComps()).filter((c) => c.id === ref || c.name === ref);
    if (hits.length === 0) throw new Error(`No comp called "${ref}" in the open project.`);
    if (hits.length > 1) {
      throw new Error(`Several comps are called "${ref}". Use an id: ${hits.map((c) => c.id).join(", ")}`);
    }
    return hits[0]!;
  }

  async scan(ref: string | number) {
    const comp = await this.#comp(ref);
    const layers = await this.#ae.readLayers(comp.id);
    const { matches, questions } = scanRig(layers, this.#roles.get(comp.id));
    return {
      comp: comp.name,
      controls: matches.map((m) => ({
        role: m.role, layer: m.layer.index, name: m.layer.name, confidence: m.confidence, confirmed: m.confirmed,
      })),
      questions,
      layers: layers.map((l) => ({ index: l.index, name: l.name })),
    };
  }

  async setRole(ref: string | number, role: Role, layerIndex: number) {
    const comp = await this.#comp(ref);
    const layer = (await this.#ae.readLayers(comp.id)).find((l) => l.index === layerIndex);
    if (!layer) throw new Error(`There is no layer ${layerIndex} in "${comp.name}".`);
    const roles = this.#roles.get(comp.id) ?? new Map<Role, number>();
    this.#roles.set(comp.id, roles.set(role, layerIndex));
    return { role, layer: layer.name, confirmed: true };
  }

  async previewWalk(ref: string | number, facing: "left" | "right" = "left", settings: WalkSettings = {}) {
    const comp = await this.#comp(ref);
    const layers = await this.#ae.readLayers(comp.id);
    const { matches } = scanRig(layers, this.#roles.get(comp.id));
    const walk = createWalk(settings);
    const plan = planWalk(layers, matches, comp.frameRate, walk, facing);
    const planId = `plan-${this.#next++}`;
    this.#plans.set(planId, { comp, plan });
    return {
      planId, comp: comp.name, facing, settings,
      loop: `${walk.cycleFrames} frames at ${walk.fps} fps`, changes: plan.changes, skipped: plan.skipped,
    };
  }

  async apply(planId: string) {
    const item = this.#plans.get(planId);
    if (!item) throw new Error(`There is no waiting preview called "${planId}".`);
    this.#plans.delete(planId);
    const { comp, plan } = item;
    const state = async (which: "before" | "after") => stateMatches(await this.#ae.readLayers(comp.id), plan, which);
    if (!(await state("before"))) {
      throw new Error("The character changed since this preview. Nothing was written. Preview it again.");
    }
    try {
      await this.#ae.run(comp.id, plan.forward);
      if (!(await state("after"))) throw new Error("the values read back did not match");
    } catch (cause) {
      const why = cause instanceof Error ? cause.message : String(cause);
      // Steps that never ran have nothing to undo, so errors here are expected. The check decides.
      await this.#ae.run(comp.id, plan.inverse, true).catch(() => {});
      const restored = await state("before").catch(() => false);
      throw new Error(`The walk could not be added: ${why}. ` + (restored
        ? "The character was put back as it was."
        : "I could NOT confirm the character was put back. Check it, and press Ctrl+Z in After Effects."));
    }
    this.#history.push(item);
    return { applied: true, verified: true, changes: plan.changes, skipped: plan.skipped };
  }

  async undo() {
    const last = this.#history.at(-1);
    if (!last) throw new Error("There is no GotMotion change to undo.");
    const { comp, plan } = last;
    if (!stateMatches(await this.#ae.readLayers(comp.id), plan, "after")) {
      throw new Error("The walk was edited after GotMotion added it. Nothing was undone, so that work is safe.");
    }
    await this.#ae.run(comp.id, plan.inverse);
    if (!stateMatches(await this.#ae.readLayers(comp.id), plan, "before")) {
      throw new Error("Undo ran, but I could not confirm the original pose. Check the character.");
    }
    this.#history.pop();
    return { undone: true, verified: true };
  }
}

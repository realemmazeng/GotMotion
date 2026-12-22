// What the agent can do with a sprite: find it, look at it, test a cutting guide, then map and animate it in After Effects.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readArtwork, type Artwork } from "../cutting/ai-shapes.ts";
import { animateScript, characterData, FIND_SPRITES, keyed, mapScript } from "../after-effects/ae-sprite.ts";
import type { Recipe } from "../cutting/cutout.ts";
import { posesSvg, shapesIn, spriteSvg, toPng, walkSvg, type Area } from "../cutting/draw.ts";
import { completeGuide, type Draft } from "../cutting/guide.ts";
import type { Judge, Verdict } from "./judge.ts";
import { checkPlan, planPoses, type MotionPlan } from "../motion/motion.ts";

const LIST_LIMIT = 200;
export interface Answer { info: object; image?: Buffer }

export class SpriteDesk {
  private home: string;
  private drafts = new Map<string, { recipe: Recipe; file: string }>();
  private plans = new Map<string, { plan: MotionPlan; file: string; verdict: Verdict | null }>();
  private judge?: Judge;
  private run: (code: string) => Promise<any>;
  /** run sends a script to After Effects. */
  /** judge scores each motion that passes the mechanics check. Without one, the animator judges its own work. */
  constructor(run: (code: string) => Promise<any>, home = process.env.GOTMOTION_FILES ?? fileURLToPath(new URL("../..", import.meta.url)), judge?: Judge) {
    this.run = run;
    this.home = home;
    this.judge = judge;
  }

  /** Cuts are kept only for the current job, so Claude cuts every character fresh instead of reusing an old guide. */
  private get cuts() { return join(this.home, "out", "cuts"); }

  /** Forgets every cut from earlier jobs. Call at the start of each job. */
  startFresh(): void { rmSync(this.cuts, { recursive: true, force: true }); }

  /** This job's cutting guide for an artwork file, if Claude has made one. */
  private saved(file: string): Recipe | undefined {
    const folder = this.cuts, name = basename(file, extname(file)).toLowerCase();
    if (!existsSync(folder)) return undefined;
    return readdirSync(folder).filter((f) => f.endsWith(".json")).sort()
      .map((f): Recipe => JSON.parse(readFileSync(join(folder, f), "utf8"))).find((r) => r.sourceNames.includes(name));
  }

  async find(): Promise<Answer> {
    const files: string[] = await this.run(FIND_SPRITES);
    return { info: { sprites: files.map((file) => ({ file, savedGuide: this.saved(file)?.name ?? null })) } };
  }

  private open(file: string): Artwork {
    if (extname(file).toLowerCase() !== ".ai") throw new Error("I can only cut up vector .ai files so far, not images such as PNG or JPG.");
    if (!existsSync(file)) throw new Error(`I can't find ${file}`);
    return readArtwork(file);
  }

  look(file: string, area?: Area): Answer {
    const art = this.open(file);
    const view: Area = area ?? [0, 0, ...art.page];
    if (view[0] >= view[2] || view[1] >= view[3]) throw new Error("area must be [left, top, right, bottom].");
    const found = shapesIn(art, view);
    return {
      info: {
        page: art.page, totalShapes: art.shapes.length, shapesInArea: found.length,
        ...(area
          ? {
            columns: "number, kind, [left, top, right, bottom], colour",
            shapes: found.slice(0, LIST_LIMIT).map(({ n, s, box }) => `${n} ${s.kind} [${box.map((v) => Math.round(v * 10) / 10)}] rgb(${s.color.map((v) => Math.round(v * 255))})`),
            ...(found.length > LIST_LIMIT && { note: `Only the first ${LIST_LIMIT} are listed. Look at a smaller area.` }),
          }
          : { next: "Choose the best figure, then look again with its area to see the shape numbers." }),
      },
      image: toPng(spriteSvg(art, view, !!area)),
    };
  }

  test(file: string, draft: Draft): Answer {
    const art = this.open(file);
    const recipe = completeGuide(draft, art, basename(file));
    const image = toPng(walkSvg(art, recipe));
    const guideId = `guide-${this.drafts.size + 1}`;
    this.drafts.set(guideId, { recipe, file });
    return { info: { guideId, parts: recipe.parts.length, picture: this.keep("preview.png", image), next: "Look at the picture closely. Fix the guide and test again if anything is missing, cut wrong or joined in the wrong place." }, image };
  }

  private save(guideId: string, replace: boolean): Recipe {
    const draft = this.drafts.get(guideId);
    if (!draft) throw new Error("I don't have that guide any more. Test it again first.");
    const { recipe } = draft;
    const slug = recipe.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (!slug) throw new Error("Give the character a name with letters or numbers in it.");
    const guide = join(this.cuts, `${slug}.json`), text = JSON.stringify(recipe, null, 2) + "\n";
    if (!replace && existsSync(guide) && readFileSync(guide, "utf8") !== text) {
      throw new Error(`There is already a different guide called "${recipe.name}". Ask the user before replacing it, or use another name.`);
    }
    mkdirSync(this.cuts, { recursive: true });
    writeFileSync(guide, text);
    return recipe;
  }

  private data(file: string, recipe = this.saved(file)) {
    if (!recipe) throw new Error("There is no cutting guide for this sprite yet. Look at it and test a guide first.");
    return characterData(recipe, this.open(file).shapes);
  }

  async map(file: string, guideId?: string, replace = false): Promise<Answer> {
    if (guideId && this.drafts.get(guideId)?.file !== file) throw new Error("That guide was tested on a different file, or I don't have it any more. Test it again first.");
    const data = this.data(file, guideId ? this.save(guideId, replace) : undefined);
    return { info: { ...(await this.run(mapScript(data, file))), character: data.name, next: "Ask which action they want, such as walk, wave or jump." } };
  }

  /** Leaves a copy of a picture the user can open, because they can't always see pictures in the chat. */
  private keep(name: string, image: Buffer): string {
    const picture = join(this.home, "out", name);
    mkdirSync(dirname(picture), { recursive: true });
    writeFileSync(picture, image);
    return picture;
  }

  /** The cut-out character's parts, and a picture of it standing. */
  see(file: string): Answer {
    const recipe = this.saved(file);
    if (!recipe) throw new Error("There is no cutting guide for this sprite yet.");
    const { poses, frames } = planPoses(recipe, { action: "standing", frames: 6, loop: false, keys: [{ at: 0 }] });
    return {
      info: {
        name: recipe.name, faces: recipe.faces,
        parts: recipe.parts.map((p) => `${p.name}${p.parent ? ` (moves with ${p.parent})` : " (the root: lift moves it)"}`),
      },
      image: toPng(posesSvg(this.open(file), recipe, poses, frames)),
    };
  }

  /** Checks a motion plan's mechanics, draws it, and has the judge score it. Changes nothing in After Effects. */
  async testMotion(file: string, plan: MotionPlan): Promise<Answer> {
    const recipe = this.saved(file);
    if (!recipe) throw new Error("There is no cutting guide for this sprite yet.");
    const problems = checkPlan(recipe, plan);
    if (problems.length) throw new Error(`This plan would break the animation. Fix these and test again:\n- ${problems.join("\n- ")}`);
    const { poses, frames } = planPoses(recipe, plan);
    const image = toPng(posesSvg(this.open(file), recipe, poses, frames));
    const planId = `plan-${this.plans.size + 1}`;
    // Each plan keeps its own picture, so the judge reads exactly the one it is scoring.
    const picture = this.keep(join("judge", `${planId}.png`), image);
    this.keep("motion-preview.png", image);
    const verdict = this.judge ? await this.judge(picture, plan.action) : null;
    this.plans.set(planId, { plan, file, verdict });
    const next = verdict
      ? `A separate judge scored it ${verdict.overall}/10. Fix its flaw if you agree, and test again. Choose the plan with the best score unless you have a clear reason not to.`
      : "Judge the picture as an animator. Does it read as the action, with weight and personality? Fix and test again if not.";
    return { info: { planId, picture, ...(verdict && { judge: verdict }), next }, image };
  }

  private get choice() { return join(this.home, "out", "motion-choice.json"); }

  /** A tested plan for this file. */
  plan(file: string, planId: string): MotionPlan {
    const found = this.plans.get(planId);
    if (!found || found.file !== file) throw new Error("I don't have that plan for this file. Test it first.");
    return found.plan;
  }

  /** Picks the plan to animate. The worker reads it once the agent is done. */
  choose(file: string, planId: string): Answer {
    const found = { plan: this.plan(file, planId), file, verdict: this.plans.get(planId)!.verdict };
    mkdirSync(join(this.home, "out"), { recursive: true });
    writeFileSync(this.choice, JSON.stringify(found));
    return { info: { chosen: planId, next: "Done. Stop here: the animation is added for you." } };
  }

  /** Says the action can't be done with this sprite, and what it is missing. The worker shows this to the user. */
  cantAnimate(file: string, reason: string, missing: string[]): Answer {
    mkdirSync(join(this.home, "out"), { recursive: true });
    writeFileSync(this.choice, JSON.stringify({ file, refused: { reason, missing } }));
    return { info: { next: "Done. Stop here: the user will see your reason." } };
  }

  private read(file: string): { plan?: MotionPlan; verdict?: Verdict | null; refused?: { reason: string; missing: string[] } } {
    if (!existsSync(this.choice)) return {};
    const found = JSON.parse(readFileSync(this.choice, "utf8"));
    return found.file === file ? found : {};
  }

  /** The plan the agent chose for this file, if any. */
  chosen(file: string): MotionPlan | undefined { return this.read(file).plan; }

  /** The judge's verdict on the chosen plan, if it gave one. */
  verdict(file: string): Verdict | undefined { return this.read(file).verdict ?? undefined; }

  /** Why the agent said this file can't do the action, if it did. */
  refused(file: string): { reason: string; missing: string[] } | undefined { return this.read(file).refused; }

  /** Drops the chosen plan, so an old one is never used for a new job. */
  forget(): void { rmSync(this.choice, { force: true }); }

  /** Animates the character with a motion plan, or with the regular walk when there is none. */
  async animate(file: string, replace = false, plan?: MotionPlan): Promise<Answer> {
    const recipe = this.saved(file);
    let motion;
    if (plan && recipe) {
      const problems = checkPlan(recipe, plan);
      if (problems.length) throw new Error(`The plan would break the animation: ${problems.join(" ")}`);
      const { poses, frames } = planPoses(recipe, plan);
      motion = { ...keyed(poses, frames), loop: plan.loop };
    }
    return { info: { ...(await this.run(animateScript(this.data(file, recipe), replace, motion))), next: "Ask the user to press the spacebar in After Effects and say what looks off." } };
  }
}

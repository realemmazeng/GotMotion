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
import { checkPlan, giveTime, planPoses, type MotionPlan } from "../motion/motion.ts";

const LIST_LIMIT = 200;
/** When to stop testing motions: at a score of good, or after this many scored versions. */
export interface Limits { tries: number; good: number }
/** How many cuts Claude may test while someone is waiting. Guides with mistakes in them don't count. */
export const MOST_CUTS = 2;
/** The motion a character has now, kept so it can be improved. */
export interface Motion { action: string; plan: MotionPlan; verdict: Verdict | null }
/** Tests that break the mechanics aren't scored, but they can't go on for ever either. */
const MOST_TESTS = 10;
export interface Answer { info: object; image?: Buffer }

export class SpriteDesk {
  private home: string;
  private drafts = new Map<string, { recipe: Recipe; file: string }>();
  private plans = new Map<string, { plan: MotionPlan; file: string; verdict: Verdict | null }>();
  private judge?: Judge;
  private limits?: Limits;
  private tests = 0;
  private best = -1;
  private finished = false;
  private mostCuts: number;
  private run: (code: string) => Promise<any>;
  /** run sends a script to After Effects. */
  /** judge scores each motion that passes the mechanics check. Without one, the animator judges its own work. */
  /** limits stop the testing in code, and choose the best version by themselves. */
  /** mostCuts stops the testing of cuts in the same way. */
  constructor(run: (code: string) => Promise<any>, home = process.env.GOTMOTION_FILES ?? fileURLToPath(new URL("../..", import.meta.url)), judge?: Judge, limits?: Limits, mostCuts = Infinity) {
    this.mostCuts = mostCuts;
    this.limits = limits;
    this.run = run;
    this.home = home;
    this.judge = judge;
  }

  /** Cuts are kept only for the current job, so Claude cuts every character fresh instead of reusing an old guide. */
  private get cuts() { return join(this.home, "out", "cuts"); }

  /** Forgets every cut from earlier jobs. Call at the start of each job. */
  startFresh(): void { rmSync(this.cuts, { recursive: true, force: true }); rmSync(this.current, { force: true }); }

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
    if (this.drafts.size >= this.mostCuts) throw new Error(`Testing is over. Call map_character now with the best guideId: ${[...this.drafts.keys()].join(" or ")}.`);
    const art = this.open(file);
    const recipe = completeGuide(draft, art, basename(file));
    const image = toPng(walkSvg(art, recipe));
    const guideId = `guide-${this.drafts.size + 1}`;
    this.drafts.set(guideId, { recipe, file });
    return { info: { guideId, parts: recipe.parts.length, picture: this.keep("preview.png", image), next: this.drafts.size >= this.mostCuts ? "That was the last test. Call map_character now with the best guideId." : "Look at the picture closely. Fix the guide and test again if anything is missing, cut wrong or joined in the wrong place." }, image };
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
        spareDrawings: recipe.parts.filter((p) => p.swap).map((p) => `${p.name}${p.looks ? ` (${p.looks})` : ""}: can replace ${p.swap}`),
        parts: recipe.parts.filter((p) => !p.swap).map((p) => `${p.name}${p.parent ? ` (moves with ${p.parent})` : " (the root: lift moves it)"}${p.looks ? `, drawn as: ${p.looks}` : ""}`),
      },
      image: toPng(posesSvg(this.open(file), recipe, poses, frames)),
    };
  }

  /** The hands this character has, and which ones a motion shows. For the judge, because hands are small in the picture. */
  private hands(recipe: Recipe, poses: { swaps?: Record<string, string> }[]): string | undefined {
    const lines = recipe.parts.filter((p) => / Hand$/.test(p.name)).map((p) => {
      const looks = (name: string) => { const q = recipe.parts.find((x) => x.name === name)!; return q.looks ?? (q.swap ? q.name.slice(q.swap.length + 1) : "as drawn"); };
      const seen = [...new Set(poses.map((pose) => pose.swaps?.[p.name] ?? p.name))];
      const spare = recipe.parts.filter((q) => q.swap === p.name && !seen.includes(q.name));
      return `- ${p.name}: shows ${seen.map(looks).join(", then ")}. ${spare.length ? `Could also be: ${spare.map((q) => looks(q.name)).join(", ")}.` : "No other drawings."}`;
    });
    return lines.length ? `Hands:\n${lines.join("\n")}` : undefined;
  }

  private draw(file: string, recipe: Recipe, plan: MotionPlan) {
    const { poses, frames } = planPoses(recipe, plan);
    return { image: toPng(posesSvg(this.open(file), recipe, poses, frames)), hands: this.hands(recipe, poses) };
  }

  /** Has the judge look at the motion a character has now. First versions are shown without a score, so this happens only when someone wants a better one. */
  async review(file: string, { action, plan }: Motion): Promise<Verdict | null> {
    const recipe = this.saved(file);
    if (!recipe || !this.judge) return null;
    const { image, hands } = this.draw(file, recipe, plan);
    return this.judge(this.keep(join("judge", "current.png"), image), action, hands);
  }

  /** Checks a motion plan's mechanics, draws it, and has the judge score it. Changes nothing in After Effects. */
  async testMotion(file: string, asked: MotionPlan): Promise<Answer> {
    const recipe = this.saved(file);
    if (!recipe) throw new Error("There is no cutting guide for this sprite yet.");
    if (this.finished) throw new Error("Testing is over, and the best version is already chosen. Stop here.");
    if (this.limits && ++this.tests > MOST_TESTS) throw new Error("That was the last test. If a version passed, it is already chosen. Stop here.");
    // Small slips are fixed here, because sending the plan back costs the user another 20 seconds.
    const plan = giveTime(recipe, asked), problems = checkPlan(recipe, plan);
    if (problems.length) throw new Error(`This plan would break the animation. Fix these and test again:\n- ${problems.join("\n- ")}`);
    const { image, hands } = this.draw(file, recipe, plan);
    const planId = `plan-${this.plans.size + 1}`;
    // Each plan keeps its own picture, so the judge reads exactly the one it is scoring.
    const picture = this.keep(join("judge", `${planId}.png`), image);
    this.keep("motion-preview.png", image);
    const verdict = this.judge ? await this.judge(picture, plan.action, hands) : null;
    this.plans.set(planId, { plan, file, verdict });
    if (this.limits) {
      const score = verdict?.overall ?? 0;
      if (score > this.best) { this.best = score; this.choose(file, planId); }
      // Without a verdict there is nothing to aim for, so the first version that works is the one.
      this.finished = !verdict || score >= this.limits.good || this.plans.size >= this.limits.tries;
      if (this.finished) return { info: { planId, ...(verdict && { judge: verdict }), final: true, next: "Done. The best version is chosen. Stop here." } };
    }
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
    return { info: { chosen: planId, final: true, next: "Done. Stop here: the animation is added for you." } };
  }

  /** Says the action can't be done with this sprite, and what it is missing. The worker shows this to the user. */
  cantAnimate(file: string, reason: string, missing: string[]): Answer {
    mkdirSync(join(this.home, "out"), { recursive: true });
    writeFileSync(this.choice, JSON.stringify({ file, refused: { reason, missing } }));
    return { info: { final: true, next: "Done. Stop here: the user will see your reason." } };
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

  private get current() { return join(this.home, "out", "motion-current.json"); }

  /** Keeps the motion a character has now. Without one, forgets it: the regular walk has no plan to improve. */
  remember(file: string, motion?: Motion): void {
    if (!motion) return rmSync(this.current, { force: true });
    mkdirSync(join(this.home, "out"), { recursive: true });
    writeFileSync(this.current, JSON.stringify({ file, ...motion }));
  }

  /** The motion this character has now, if Claude made it. */
  last(file: string): Motion | undefined {
    if (!existsSync(this.current)) return undefined;
    const found = JSON.parse(readFileSync(this.current, "utf8"));
    return found.file === file ? found : undefined;
  }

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

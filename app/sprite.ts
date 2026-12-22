// What the agent can do with a sprite: find it, look at it, test a cutting guide, then map and animate it in After Effects.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readArtwork, type Artwork } from "./ai-shapes.ts";
import { animateScript, characterData, FIND_SPRITES, mapScript } from "./ae-sprite.ts";
import type { Recipe } from "./cutout.ts";
import { shapesIn, spriteSvg, toPng, walkSvg, type Area } from "./draw.ts";
import { completeGuide, type Draft } from "./guide.ts";

const LIST_LIMIT = 200;
export interface Answer { info: object; image?: Buffer }

export class SpriteDesk {
  private home: string;
  private drafts = new Map<string, { recipe: Recipe; file: string }>();
  private run: (code: string) => Promise<any>;
  /** run sends a script to After Effects. */
  constructor(run: (code: string) => Promise<any>, home = process.env.GOTMOTION_FILES ?? fileURLToPath(new URL("..", import.meta.url))) {
    this.run = run;
    this.home = home;
  }

  /** The saved cutting guide for an artwork file, if there is one. */
  private saved(file: string): Recipe | undefined {
    const folder = join(this.home, "characters"), name = basename(file, extname(file)).toLowerCase();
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
    // The user can't always see pictures in the chat, so leave a copy they can open.
    const picture = join(this.home, "out", "preview.png");
    mkdirSync(join(this.home, "out"), { recursive: true });
    writeFileSync(picture, image);
    return { info: { guideId, parts: recipe.parts.length, picture, next: "Look at the picture closely. Fix the guide and test again if anything is missing, cut wrong or joined in the wrong place." }, image };
  }

  private save(guideId: string, replace: boolean): Recipe {
    const draft = this.drafts.get(guideId);
    if (!draft) throw new Error("I don't have that guide any more. Test it again first.");
    const { recipe } = draft;
    const slug = recipe.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    if (!slug) throw new Error("Give the character a name with letters or numbers in it.");
    const guide = join(this.home, "characters", `${slug}.json`), text = JSON.stringify(recipe, null, 2) + "\n";
    if (!replace && existsSync(guide) && readFileSync(guide, "utf8") !== text) {
      throw new Error(`There is already a different guide called "${recipe.name}". Ask the user before replacing it, or use another name.`);
    }
    mkdirSync(join(this.home, "characters"), { recursive: true });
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
    return { info: { ...(await this.run(mapScript(data, file))), character: data.name, next: "Ask which action they want: Walk, Wave or Jump. Say that only Walk is built so far." } };
  }

  async animate(file: string, action: "walk", replace = false): Promise<Answer> {
    return { info: { ...(await this.run(animateScript(this.data(file), action, replace))), next: "Ask the user to press the spacebar in After Effects and say what looks off." } };
  }
}

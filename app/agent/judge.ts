// The judge: a second Claude that scores a motion from its picture alone. It never sees the plan,
// so it can't be talked into liking it, and it can't change anything: it has no tools.
import { readFileSync } from "node:fs";
import { z } from "zod";
import { CLAUDE, connectClaude } from "./api.ts";

const score = z.number().int().min(1).max(10);
export const Verdict = z.object({
  readable: score, weight: score, appeal: score, polish: score, overall: score,
  flaw: z.string().min(1), strength: z.string().min(1),
});
export type Verdict = z.infer<typeof Verdict>;
/** Scores a picture of a motion. Returns null if the judge couldn't give a verdict, so testing can carry on without one. */
export type Judge = (picture: string, action: string, hands?: string) => Promise<Verdict | null>;

const rules = readFileSync(new URL("../../prompts/judge.md", import.meta.url), "utf8");

/** Finds the verdict in the judge's reply, even if it wrapped the JSON in other text. */
export function readVerdict(reply: string): Verdict | null {
  const json = reply.match(/\{[^]*\}/)?.[0];
  if (!json) return null;
  try { return Verdict.parse(JSON.parse(json)); } catch { return null; }
}

/** Shows the judge the picture. */
export const askJudge: Judge = async (picture, action, hands) => {
  try {
    const reply = await connectClaude().beta.messages.create({
      ...CLAUDE, max_tokens: 16000, output_config: { effort: "medium" }, system: rules,
      messages: [{ role: "user", content: [
        { type: "image", source: { type: "base64", media_type: "image/png", data: readFileSync(picture).toString("base64") } },
        { type: "text", text: `The action: ${JSON.stringify(action)}\n${hands ? `${hands}\n` : ""}Reply with the JSON.` },
      ] }],
      // A judge that hangs must not hold up the animator.
    }, { timeout: 90_000, maxRetries: 1 });
    return readVerdict(reply.content.map((block) => block.type === "text" ? block.text : "").join(""));
  } catch { return null; }
};

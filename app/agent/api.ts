// How GotMotion reaches Claude: straight through the Claude API, with the user's own API key.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import Anthropic from "@anthropic-ai/sdk";

const root = fileURLToPath(new URL("../..", import.meta.url));

/** Sent with every request. If a safety check wrongly stops a request, "default" lets another Claude model finish it. */
export const CLAUDE = { model: "claude-opus-5-6", betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } satisfies Partial<Anthropic.Beta.Messages.MessageCreateParams>;

/** The key from the environment, or from the .env file in GotMotion's folder. It is never copied into the environment, so other programs don't receive it. */
export function apiKey(env: NodeJS.ProcessEnv = process.env, file = join(root, ".env")): string {
  const key = env.ANTHROPIC_API_KEY?.trim() || (existsSync(file) && parseEnv(readFileSync(file, "utf8")).ANTHROPIC_API_KEY?.trim());
  if (!key) throw new Error("I need a Claude API key. In the GotMotion folder, copy .env.example, name the copy .env, and put your key after ANTHROPIC_API_KEY=. Then try again.");
  return key;
}

/** Uses only the API key, never another sign-in that happens to be on this computer. */
export const connectClaude = (): Anthropic => new Anthropic({ apiKey: apiKey(), authToken: null });

/** Says what went wrong with the API in words a beginner can act on. */
export function plainError(e: unknown): Error {
  if (e instanceof Anthropic.AuthenticationError) return new Error("Claude didn't accept your API key. Check ANTHROPIC_API_KEY in the .env file.");
  if (e instanceof Anthropic.RateLimitError) return new Error("Your API key has reached its limit for now. Wait a minute, then try again.");
  if (e instanceof Anthropic.APIConnectionError) return new Error("I couldn't reach Claude. Check your internet connection, then try again.");
  if (e instanceof Anthropic.APIError) return new Error(`Claude couldn't answer: ${(e.error as { error?: { message?: string } } | undefined)?.error?.message ?? e.message}`);
  return e instanceof Error ? e : new Error(String(e));
}

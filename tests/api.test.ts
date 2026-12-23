// The API key, and whole runs of the agent and the judge against a pretend Claude API on this computer.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { apiKey } from "../app/agent/api.ts";
import { askJudge } from "../app/agent/judge.ts";
import { planWithClaude } from "../app/agent/run.ts";

const home = mkdtempSync(join(tmpdir(), "gotmotion-api-"));
const asked: { key: unknown; body: any }[] = [];
let replies: { status?: number; stop?: string; content?: any[] }[] = [];

const server = createServer((req, res) => {
  let text = "";
  req.on("data", (chunk) => { text += chunk; }).on("end", () => {
    const body = JSON.parse(text), { status = 200, stop = "end_turn", content = [] } = replies.shift()!;
    asked.push({ key: req.headers.authorization, body });
    res.writeHead(status, { "content-type": body.stream && status === 200 ? "text/event-stream" : "application/json" });
    if (status !== 200) return res.end(JSON.stringify({ type: "error", error: { type: "error", message: "Your credit balance is too low" } }));
    const message = { id: "msg_1", type: "message", role: "assistant", model: body.model, content, stop_reason: stop, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
    if (!body.stream) return res.end(JSON.stringify(message));
    const send = (event: { type: string } & Record<string, unknown>) => res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    send({ type: "message_start", message: { ...message, content: [], stop_reason: null } });
    content.forEach((block, index) => {
      const tool = block.type === "tool_use";
      send({ type: "content_block_start", index, content_block: tool ? { ...block, input: {} } : { ...block, text: "" } });
      send({ type: "content_block_delta", index, delta: tool ? { type: "input_json_delta", partial_json: JSON.stringify(block.input) } : { type: "text_delta", text: block.text } });
      send({ type: "content_block_stop", index });
    });
    send({ type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 1 } });
    send({ type: "message_stop" });
    res.end();
  });
});
const old = { ...process.env };
before(async () => {
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  Object.assign(process.env, { ANTHROPIC_API_KEY: "test-key", ANTHROPIC_BASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, GOTMOTION_FILES: home });
});
after(() => { process.env = old; server.closeAllConnections(); server.close(); });

const refuse = { type: "tool_use", id: "toolu_1", name: "cant_animate", input: { file: "a.ai", reason: "It needs a back view.", missing: ["a back view"] } };

test("needs an API key, from the environment or the .env file", () => {
  const file = join(home, ".env");
  assert.throws(() => apiKey({}, file), /need a Claude API key/);
  writeFileSync(file, "# a note\nANTHROPIC_API_KEY=\n");
  assert.throws(() => apiKey({}, file), /need a Claude API key/, "an empty key is no key");
  writeFileSync(file, "ANTHROPIC_API_KEY=from-file\r\n");
  assert.equal(apiKey({}, file), "from-file");
  assert.equal(apiKey({ ANTHROPIC_API_KEY: "from-env" }, file), "from-env");
});

test("the agent uses the key, sees only its own tools, and stops as soon as the job is final", async () => {
  asked.length = 0;
  replies = [{ stop: "tool_use", content: [refuse] }];
  const said: string[] = [];
  await planWithClaude("a.ai", "turn around", (text) => said.push(text));
  assert.equal(asked.length, 1, "it doesn't wait for closing words");
  assert.equal(asked[0]!.key, "Bearer test-key");
  assert.deepEqual(asked[0]!.body.tools.map((t: { name: string }) => t.name).sort(), ["cant_animate", "choose_motion", "see_character", "test_motion"]);
  assert.match(asked[0]!.body.system, /Animating any action/);
  assert.deepEqual(said, ["Checking what this sprite can do"]);
  assert.equal(JSON.parse(readFileSync(join(home, "out", "motion-choice.json"), "utf8")).refused.reason, "It needs a back view.");
});

test("a tool's mistake goes back to Claude, which can try again", async () => {
  asked.length = 0;
  replies = [{ stop: "tool_use", content: [{ ...refuse, name: "see_character", input: { file: "a.ai" } }] }, { stop: "tool_use", content: [{ ...refuse, id: "toolu_2" }] }];
  await planWithClaude("a.ai", "turn around", () => {});
  assert.equal(asked[1]!.body.messages.at(-1).content[0].is_error, true);
});

test("a cut-off tool call never runs", async () => {
  const choice = join(home, "out", "motion-choice.json");
  writeFileSync(choice, "untouched");
  replies = [{ stop: "max_tokens", content: [refuse] }];
  await assert.rejects(planWithClaude("a.ai", "wave", () => {}), /stopped before it was finished/);
  assert.ok(existsSync(choice));
  assert.equal(readFileSync(choice, "utf8"), "untouched");
});

test("says what is wrong with the key in plain words", async () => {
  replies = [{ status: 401 }];
  await assert.rejects(planWithClaude("a.ai", "wave", () => {}), /didn't accept your API key/);
  replies = [{ status: 400 }];
  await assert.rejects(planWithClaude("a.ai", "wave", () => {}), /^Error: Claude couldn't answer: Your credit balance is too low$/);
});

test("the judge sees the picture, and a failed judge is no verdict", async () => {
  const picture = join(home, "p.png"), verdict = { readable: 7, weight: 5, appeal: 6, polish: 4, overall: 6, flaw: "Lift the hand.", strength: "Clear" };
  writeFileSync(picture, "png");
  asked.length = 0;
  replies = [{ content: [{ type: "text", text: JSON.stringify(verdict) }] }];
  assert.deepEqual(await askJudge(picture, "wave", "Hands: a fist"), verdict);
  assert.equal(asked[0]!.body.messages[0].content[0].source.data, Buffer.from("png").toString("base64"));
  assert.match(asked[0]!.body.messages[0].content[1].text, /"wave"\nHands: a fist/);
  replies = [{ status: 401 }];
  assert.equal(await askJudge(picture, "wave"), null);
});

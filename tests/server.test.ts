import assert from "node:assert/strict";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

test("the MCP server runs the whole flow in demo mode", async () => {
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: ["app/agent/server.ts"],
    env: { ...process.env, GOTMOTION_DEMO: "1" } as Record<string, string>,
  }));
  try {
    const call = async (name: string, args = {}) => {
      const r = await client.callTool({ name, arguments: args });
      const text = (r.content as { text: string }[])[0]!.text;
      assert.ok(!r.isError, text);
      return JSON.parse(text);
    };
    assert.match(client.getInstructions()!, /DEMO MODE/);
    assert.equal((await client.listTools()).tools.length, 15);
    assert.equal((await call("list_comps")).comps[0].name, "Demo Character");
    assert.equal((await call("find_rig_controls", { comp: "Demo Character" })).controls.length, 7);
    const p = await call("preview_walk", { comp: 1, facing: "right" });
    assert.equal((await call("apply_change", { planId: p.planId })).verified, true);
    assert.equal((await call("undo_change")).undone, true);
  } finally {
    await client.close();
  }
});

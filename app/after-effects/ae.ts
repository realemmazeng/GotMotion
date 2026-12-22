// How GotMotion reaches After Effects: through the kumoproductions MCP bridge.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

export interface Ease { speed: number; influence: number }
export interface Key {
  time: number;
  value: number | number[];
  inInterpName?: string | null;
  outInterpName?: string | null;
  inEase?: Ease[] | null;
  outEase?: Ease[] | null;
}
export interface Prop { name: string; matchName: string; value?: unknown; expression?: string; keyframes?: Key[] }
export interface Group { name: string; matchName: string; properties: Prop[]; groups: Group[] }
export interface Layer {
  index: number;
  id: number | null;
  name: string;
  locked?: boolean;
  parentIndex?: number | null;
  transformGroup?: Group | null;
  effectsGroup?: Group | null;
}
export interface Comp { id: number; name: string; layerCount: number; frameRate: number }
export interface KeySpec {
  time: number;
  value: number | number[];
  inType?: string;
  outType?: string;
  inInfluence?: number;
  outInfluence?: number;
  inSpeed?: number;
  outSpeed?: number;
}
/** One bridge operation. The comp is filled in when it is sent. */
export interface Op { operation: string; args: { layer: number } & Record<string, unknown> }

export interface AeClient {
  listComps(): Promise<Comp[]>;
  readLayers(compId: number): Promise<Layer[]>;
  /** Runs everything as one After Effects undo step. Throws if any step fails. */
  run(compId: number, ops: Op[], keepGoing?: boolean): Promise<void>;
  /** Runs one of GotMotion's own scripts as one undo step, and returns its result. */
  script(code: string): Promise<any>;
}

const DEFAULT_EXE = "C:/Program Files/Adobe/Adobe After Effects 2024/Support Files/AfterFX.exe";

/** GotMotion never falls back to another version: 2024 or later, or nothing. */
export function checkAePath(exe: string, exists: (p: string) => boolean = existsSync): string {
  const year = Number(/Adobe After Effects (\d{4})/.exec(exe)?.[1]);
  if (!(year >= 2024)) throw new Error(`GotMotion needs After Effects 2024 or later. Refusing to use: ${exe}`);
  if (!exists(exe)) throw new Error(`After Effects was not found at ${exe}. Set AE_MCP_EXE to your 2024+ install.`);
  return exe;
}

/** The bridge would otherwise try to start After Effects itself, which is slow and unreliable. */
async function checkConnected(): Promise<void> {
  const bridge = import.meta.resolve("@kumoproductions/mcp-aftereffects");
  const { listInstances } = await import(new URL("transport/instances.js", bridge).href);
  const live = (await listInstances()).filter((i: { alive: boolean }) => i.alive);
  if (!live.length) {
    throw new Error("After Effects isn't connected. Ask the user to open After Effects, choose File > Scripts > Run Script File, and pick out/connect.jsx " +
      "(npm run connect makes it). If they already did, a message box may be open in After Effects: ask them to close it.");
  }
  if (live.some((i: { heartbeat: { aeVersion?: string } }) => parseInt(i.heartbeat.aeVersion ?? "0", 10) < 24)) throw new Error("GotMotion needs After Effects 2024 or later.");
}

export class BridgeClient implements AeClient {
  #client: Promise<Client> | null = null;
  #quiet: boolean;
  /** quiet hides the bridge log, for when a person is reading the terminal. */
  constructor(quiet = false) { this.#quiet = quiet; }

  #connect(): Promise<Client> {
    this.#client ??= (async () => {
      const exe = checkAePath(process.env.AE_MCP_EXE ?? DEFAULT_EXE);
      const env = Object.fromEntries(
        Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined),
      );
      const client = new Client({ name: "gotmotion", version: "0.1.0" });
      await client.connect(new StdioClientTransport({
        command: process.execPath,
        args: [fileURLToPath(import.meta.resolve("@kumoproductions/mcp-aftereffects"))],
        // Scripts are switched on only for this private connection, and only GotMotion's own are sent.
        env: { ...env, AE_MCP_EXE: exe, AE_MCP_ENABLE_EVAL: "1" },
        stderr: this.#quiet ? "ignore" : "inherit",
      }));
      client.onclose = () => { this.#client = null; };
      return client;
    })().catch((e) => { this.#client = null; throw e; });
    return this.#client;
  }

  async call(name: string, args: Record<string, unknown> = {}): Promise<any> {
    await checkConnected();
    const client = await this.#connect();
    const res = await client.callTool({ name, arguments: args }, undefined, { timeout: 150_000 });
    if (res.isError) {
      const text = (res.content as { text?: string }[]).map((c) => c.text ?? "").join("\n");
      throw new Error(`After Effects bridge error: ${text}`);
    }
    return res.structuredContent;
  }

  async close(): Promise<void> {
    if (this.#client) await (await this.#client).close();
  }

  async listComps(): Promise<Comp[]> {
    const { result } = await this.call("ae_project_info");
    return result.items.filter((i: { type: string }) => i.type === "CompItem");
  }

  async readLayers(compId: number): Promise<Layer[]> {
    const { result } = await this.call("ae_layer_info", { compNameOrId: compId, layerIndex: "all", detail: "full" });
    return result.layers;
  }

  async run(compId: number, ops: Op[], keepGoing = false): Promise<void> {
    await this.call("ae_do", { operation: "batch.run", args: toBatch(compId, ops, keepGoing) });
  }

  async script(code: string): Promise<any> {
    return (await this.call("ae_do", { operation: "eval.run", args: { code } })).result;
  }
}

export const toBatch = (compId: number, ops: Op[], keepGoing = false) => ({
  stopOnError: !keepGoing,
  ops: ops.map((o) => ({ operation: o.operation, args: { comp: compId, ...o.args } })),
});

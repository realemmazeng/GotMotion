// npm run demo: the whole flow on a made-up character, without After Effects or Claude.
import { DemoClient } from "./demo-rig.ts";
import { Session } from "../rigged/session.ts";

const session = new Session(new DemoClient());

console.log("DEMO MODE: made-up character, After Effects is not used\n\n1. Controls found");
for (const c of (await session.scan("Demo Character")).controls) {
  console.log(`   ${c.role.padEnd(10)} <- layer ${c.layer} "${c.name}" (${c.confidence})`);
}

const preview = await session.previewWalk("Demo Character");
console.log(`\n2. Request: "make him walk"\n   A new walk, ${preview.loop}, facing ${preview.facing}`);
for (const change of preview.changes) console.log(`   - ${change}`);

const applied = await session.apply(preview.planId);
console.log(`\n3. Applied: ${applied.applied}, read back and verified: ${applied.verified}`);

const undone = await session.undo();
console.log(`4. Undone: ${undone.undone}, original pose verified: ${undone.verified}`);

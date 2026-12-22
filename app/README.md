# app

Everything that runs when you use GotMotion, grouped by job.

- `panel/`: the panel in After Effects, and the worker it starts for each job.
- `agent/`: the tools Claude uses, the headless runs that cut and animate, and the judge that scores each motion.
- `cutting/`: reading an `.ai` drawing and cutting it into joined limbs.
- `motion/`: the formula walk, and checking Claude's motion plans.
- `after-effects/`: talking to After Effects, and the scripts that build and keyframe the character there.
- `rigged/`: the walk for characters that are already rigged in After Effects.
- `demo/`: a made-up character and a fake After Effects, so it runs anywhere.

## How a job travels

```mermaid
flowchart LR
    P["panel/panel.ts<br/>in After Effects"] -- "job.txt" --> WK["panel/worker.ts"]
    WK -- "claude -p, GotMotion tools only" --> AG["Claude"]
    AG -- "tool calls" --> S["agent/server.ts<br/>agent/sprite.ts"]
    S -- "picture" --> JG["agent/judge.ts<br/>second Claude, read-only"]
    JG -- "score + flaw" --> S
    S -- "chosen plan" --> WK
    WK -- "script code" --> AE["after-effects/ae.ts"]
    AE -- "MCP: ae_do eval.run" --> BR["kumoproductions bridge"]
    BR --> R["After Effects"]
    WK -- "status.txt" --> P
```

Claude never sends code to After Effects itself. It calls GotMotion's tools, and GotMotion decides what script runs.

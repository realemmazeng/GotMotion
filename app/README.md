# app

Everything that runs when you use GotMotion, grouped by job.

- `panel/`: the worker that does each job, the simpler chat window, the mascot and sounds, and the script that installs the web panel. The web panel itself is in `../frontend/`.
- `agent/`: the tools GotMotion's agent uses, the runs that cut and animate through the Claude API (`api.ts` reads the key), and the judge that scores each motion.
- `cutting/`: reading an `.ai` drawing and cutting it into joined limbs.
- `motion/`: the formula walk (for checking cuts, and for rigged characters), and checking the agent's motion plans.
- `after-effects/`: talking to After Effects, and the scripts that build and keyframe the character there.
- `rigged/`: the walk for characters that are already rigged in After Effects.
- `demo/`: a made-up character and a fake After Effects, so it runs anywhere.

## How a job travels

```mermaid
flowchart LR
    P["frontend/ or panel/panel.ts<br/>in After Effects"] -- "job.txt" --> WK["panel/worker.ts"]
    WK -- "Claude API, GotMotion tools only" --> AG["GotMotion's agent"]
    AG -- "tool calls" --> S["agent/server.ts<br/>agent/sprite.ts"]
    S -- "picture" --> JG["agent/judge.ts<br/>a second agent, read-only"]
    JG -- "score + flaw" --> S
    S -- "chosen plan" --> WK
    WK -- "script code" --> AE["after-effects/ae.ts"]
    AE -- "MCP: ae_do eval.run" --> BR["kumoproductions bridge"]
    BR --> R["After Effects"]
    WK -- "status.txt" --> P
```

The agent never sends code to After Effects itself. It calls GotMotion's tools, and they decide what script runs.

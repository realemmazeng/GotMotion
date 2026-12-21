# GotMotion

An AI agent that turns a flat character sheet into a walking character in After Effects.

## The problem

Frame-by-frame sprite animation is one of the big bottlenecks in 2D game development. Every action is drawn one frame
at a time, and a change to the character means redrawing those frames.

Cut-out animation avoids the redrawing: split one drawing into parts, join them and move the joints. But someone still
has to do the cutting, layering and joint placement by hand for every character, before anything moves.

## What GotMotion does

GotMotion hands that setup to an AI agent. It looks at the artwork, decides where to cut and where the joints go, tests its own cuts and fixes its mistakes.
The walk comes from animation principles and the character's own proportions. Every limb is a normal masked layer with
normal keyframes, so you can edit anything afterwards.

> **Status: working prototype.** Tried on two characters in After Effects 2024 on Windows.

## Use it

You need After Effects 2024 or later, Node.js 22.18 or later, and Claude Code, signed in.

**Once:** run `npm install`, then `npm run connect`. In After Effects, turn on **Edit > Preferences > Scripting &
Expressions > Allow Scripts to Write Files and Access Network**.

**Each time:**
1. Open a saved project and import your character sheet (.ai).
2. Choose **File > Scripts > Run Script File** and pick `out/connect.jsx`. The GotMotion panel opens.
3. Choose the Action (Ex: Walk, Wave, Jump)
4. Choose the character and click **Animate**. A new character takes about a minute.
5. Press Space to watch it.

Side or three-quarter views with clear arms and legs work best. PNG and JPG are not supported.
Prefer a terminal? Connect the same way, then type `.\run`.

## How it works

```
Panel -> worker -> Claude cuts up the artwork -> code checks the cuts -> After Effects
```

- **Agent** decides which view to use, where to cut, where the joints go and what to patch. Then the code animates it using animator principles.

| Files | Job |
|---|---|
| **The app** | |
| `src/connect.ts`, `src/panel.ts` | Connect After Effects and show the panel |
| `src/worker.ts`, `src/run.ts` | Do one job from the panel or the terminal, and start the agent |
| `src/server.ts` | The eleven tools the agent can use |
| `src/ae.ts` | Live connection to After Effects |
| **Cutting up a sprite** | |
| `knowledge/cutting-guide.md` | The agent's instructions |
| `src/ai-shapes.ts`, `src/draw.ts` | Read the artwork, and draw it so the agent can see it |
| `src/guide.ts` | Checks a cutting guide and explains mistakes |
| `src/sprite.ts`, `src/cutout.ts`, `src/ae-sprite.ts` | Join the parts, pose the walk and build it in After Effects |
| `characters/` | Saved cuts, without the artwork |
| **The walk** | |
| `knowledge/walk-principles.json` | The animation rules, with reasons (draft values) |
| `src/gait.ts`, `src/walk.ts` | Make a walk from those rules and fit it to the character |
| **Characters that are already rigged** | |
| `knowledge/animator-guide.md` | The agent's instructions |
| `src/rig.ts`, `src/session.ts` | Find the controls, then preview, apply, verify and undo |
| `src/aep.ts`, `src/export-script.ts` | Read a saved project and make a one-time script |
| `src/demo.ts`, `src/demo-rig.ts` | Try it without After Effects |

# GotMotion

An AI assistant that turns a 2 dimensional character sheet into an animated character in After Effects.

## The problem

Sprite animation is notoriously known to be time consuming for After Effects Motion Designers.

Someone has to chop up sprites, layer them, place the joints and then keyframe every movement by hand.

Both jobs can be automated. GotMotion can look at the artwork to decide where to chop it, then figure out how the character should move.

## Demo 

https://github.com/user-attachments/assets/a5ced046-b95e-4a1e-b646-8c2a00a08621


## What GotMotion does

GotMotion hands that setup to an AI agent. It looks at the artwork, decides where to cut and where the joints go, tests its own cuts and fixes its mistakes.
Every character is cut fresh, so the agent decides again each time instead of reusing an old cut.

Then you type any action. The agent decides how this character would do it, writes key poses, and tests them.
Code checks the mechanics (feet stay on the floor, knees bend the right way, nothing snaps) and draws the motion
so the agent can refine it. A separate judge agent scores each version from the picture alone and names its biggest flaw.
If the sprite is missing something the action needs, such as a back view, the agent says what is missing instead.
Every limb is a normal masked layer with normal keyframes, so you can edit anything afterwards.

## How it works

Claude makes the creative choices. Code checks the mechanics. A separate judge scores the result.

```mermaid
flowchart TD
    A["You type an action in the panel"] --> B{"Plain walk?"}
    B -- yes --> W["Formula walk"]
    B -- no --> C["Claude cuts the character fresh"]
    C --> D["Claude looks at the parts"]
    D --> E{"Possible with these parts?"}
    E -- no --> X["Panel says what is missing"]
    E -- yes --> F["Claude writes a motion plan"]
    F --> G{"Code checks mechanics:<br/>feet, knees, snapping"}
    G -- problems --> F
    G -- passes --> H["Code draws 9 moments"]
    H --> J["Judge scores the picture<br/>and names the biggest flaw"]
    J -- "fix and retry, up to 6 tests" --> F
    J --> K["Claude picks the best plan"]
    K --> L["Keyframes go into After Effects"]
    W --> L

    classDef you fill:#e5e7eb,stroke:#6b7280,color:#111
    classDef claude fill:#ddd6fe,stroke:#7c3aed,color:#111
    classDef code fill:#bfdbfe,stroke:#2563eb,color:#111
    classDef judge fill:#fde68a,stroke:#d97706,color:#111
    class A,X,L you
    class C,D,E,F,K claude
    class B,W,G,H code
    class J judge
```

Grey is you and After Effects, purple is Claude, blue is code, and yellow is the judge.

## Limits so far

- The panel runs on Windows only.
- Characters move on the spot: no travelling across the screen, and no squash and stretch.
- The agent judges a drawn preview, not the final render from After Effects.
- The terminal version (`.\run`) only does the walk.

## Instructions

You need Windows, After Effects 2024 or later, Node.js 22.18 or later, and Claude Code, signed in.

**Once:** run `npm install`, then `npm run connect`. In After Effects, turn on **Edit > Preferences > Scripting &
Expressions > Allow Scripts to Write Files and Access Network**.

1. Open a saved project and import your character sheet (.ai).
2. Choose **File > Scripts > Run Script File** and pick `out/connect.jsx`. The GotMotion panel opens.
3. Type an action, like walk, wave or jump. Plain "walk" uses the built-in walk. Anything else, the agent animates itself.
4. Choose the character and click **Animate**. It takes a few minutes: the agent cuts the character, then plans and tests the motion.
5. Press Space to watch it.

Side or three-quarter views with clear arms and legs work best. PNG and JPG are not supported.
Prefer a terminal? Connect the same way, then type `.\run`.

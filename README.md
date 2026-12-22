# GotMotion

An AI assistant that turns a 2 dimensional character sheet into an animated character in After Effects.

## The problem

Frame-by-frame sprite animation is one of the big bottlenecks in 2D game development. Every action is drawn one frame
at a time, and a change to the character means redrawing those frames.

Cut-out animation avoids the redrawing, but the setup in After Effects is still manual. Someone has to chop each sprite into parts, layer them, place the joints and then keyframe every movement by hand.

Both jobs can be automated. An AI agent can look at the artwork to decide where to chop it, then figure out how the character should move.

## Demo 

https://github.com/user-attachments/assets/a5ced046-b95e-4a1e-b646-8c2a00a08621


## What GotMotion does

GotMotion hands that setup to an AI agent. It looks at the artwork, decides where to cut and where the joints go, tests its own cuts and fixes its mistakes.
The animations comes from animation principles and the character's own proportions. Every limb is a normal masked layer with
normal keyframes, so you can edit anything afterwards.


## Instructions

You need After Effects 2024 or later, Node.js 22.18 or later, and Claude Code, signed in.

**Once:** run `npm install`, then `npm run connect`. In After Effects, turn on **Edit > Preferences > Scripting &
Expressions > Allow Scripts to Write Files and Access Network**.

1. Open a saved project and import your character sheet (.ai).
2. Choose **File > Scripts > Run Script File** and pick `out/connect.jsx`. The GotMotion panel opens.
3. Choose the Action (Ex: Walk, Wave, Jump)
4. Choose the character and click **Animate**. A new character takes about a minute.
5. Press Space to watch it.

Side or three-quarter views with clear arms and legs work best. PNG and JPG are not supported.
Prefer a terminal? Connect the same way, then type `.\run`.

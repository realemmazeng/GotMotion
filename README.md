# GotMotion

An AI assistant that turns a 2 dimensional character sheet into an animated character in After Effects.

## The problem

Sprite animation is notoriously known to be time consuming for After Effects Motion Designers.

Someone has to chop up sprites, layer them, place the joints and then keyframe every movement by hand.

Both jobs can be automated. GotMotion can look at the artwork to decide where to chop it, then figure out how the character should move.

## Demo 

https://github.com/user-attachments/assets/7848d508-f4a4-4420-9c5d-f2ea455cb638


## What GotMotion does

GotMotion hands that setup to an AI agent. It looks at the artwork, decides where to cut and where the joints go, tests its own cuts and fixes its mistakes.
Every character is cut fresh, so GotMotion decides again each time instead of reusing an old cut.

You talk to it in a chat panel inside After Effects. It cuts the character first, so you see a result before you choose an animation.

Then you type any action. GotMotion decides how this character would do it, writes key poses, and tests them.
Code keeps feet on the floor, slows down moves that are too fast, rejects knees that bend backwards, and draws the motion.
The first version that passes goes straight into After Effects, so you see it quickly.
If the sprite is missing something the action needs, such as a back view, GotMotion says what is missing instead.
Every limb is a normal masked layer with normal keyframes, so you can edit anything afterwards.

- **Make it better:** a [separate judge](#the-judge) names the biggest flaw, and GotMotion fixes it. You can also say what to change, like `make it better: swing the arm higher`.
- **Matching hands:** it collects spare hands from the sheet, such as an open palm, a point or a phone, and switches to the one the action needs.
- **A chat with personality:** a paper-doll mascot shows what it's doing, and a sound plays when a job ends. Type `mute` to turn sounds off.

| Step | Usual time | Most tries |
|---|---|---|
| Cutting a character | 45 to 80 seconds | 2 test cuts |
| A new animation | 25 to 40 seconds | 1, the first that passes the checks |
| Make it better | 45 to 70 seconds | 2, stopping at the first that beats the old score |
| Plain `walk` | a few seconds | uses a formula, no judge |

Times are from a few test runs on two characters.

## How it works

GotMotion makes the creative choices, powered by Claude. Code checks the mechanics. A separate judge helps when you ask for a better version.

```mermaid
flowchart LR
    P["Pick a character<br/>in the chat"] --> C["GotMotion cuts it<br/>and finds spare hands"]
    C --> A["See the cut, then<br/>type an action"]
    A --> F["GotMotion plans<br/>the motion"]
    A -- "plain walk" --> L
    F --> G["Code checks and<br/>fixes small slips"]
    G --> L["Watch it in<br/>After Effects"]
    L -- "make it better" --> J["Judge names the<br/>biggest flaw"]
    J --> F

    classDef you fill:#e5e7eb,stroke:#6b7280,color:#111
    classDef agent fill:#ddd6fe,stroke:#7c3aed,color:#111
    classDef code fill:#bfdbfe,stroke:#2563eb,color:#111
    classDef judge fill:#fde68a,stroke:#d97706,color:#111
    class P,A,L you
    class C,F agent
    class G code
    class J judge
```

Grey is you, purple is GotMotion thinking, blue is code, and yellow is the judge.
Plain "walk" uses a formula, so it skips the thinking.
If the sprite is missing parts the action needs, the chat says what is missing instead.

## The judge

The judge is a second AI agent that reviews the animation. **It only appears when you click Make it better**, so speed comes first:

- **Happy with the first version?** The judge never runs. An action usually takes under a minute, and so does a simple cut. A tricky cut can take up to 80 seconds.
- **Want more polish?** Click **Make it better**. The judge's look takes about 5 seconds, and the whole improvement adds about 45 to 70 seconds.

How it works:

1. It gets a picture of the character standing and nine moments from the motion, plus the name of the action and which hands are showing.
   It never sees the plan behind the motion, so it judges only what a viewer would see.
2. It scores four things from 1 to 10, then gives an overall score:
   - **Readable:** would a stranger know what the action is?
   - **Weight:** does the body sink, push off and land as if it has mass?
   - **Appeal:** is there personality and a clear pose?
   - **Polish:** is there a wind-up before big moves, and do the head and hands arrive a little late?
3. It names the one change that would help most, and GotMotion makes a new version around it.
4. It scores the new version. If that beats the old score, it replaces the old one in After Effects. If not, GotMotion tries once more.
   If nothing beats the old one, you keep it.

The judge is strict on purpose: 5 is passable, 7 is good and 9 is rare. If you say what to change yourself, like `make it better: swing the arm higher`,
GotMotion skips the first look and starts from your note. The judge still scores the result.

## Limits so far

- The panel runs on Windows only.
- Characters move on the spot: no travelling across the screen, and no squash and stretch.
- Faces are one drawing, so expressions can't change.
- GotMotion judges a drawn preview, not the final render from After Effects.

## Instructions

You don't need to know how to animate. GotMotion is an AI agent: you chat with it in After Effects, and it does the cutting and keyframing.

### Set up once

You need Windows, After Effects 2024 or later, Node.js 22.18 or later, and a [Claude API key](https://platform.claude.com/settings/keys).
Each cut and animation uses the credits on that key. You don't need Claude Code or a Claude sign-in.

1. In After Effects, turn on **Edit > Preferences > Scripting & Expressions > Allow Scripts to Write Files and Access Network**.
2. In this folder, run `npm install`, then `npm run panel:install`. This adds the panel, and turns on Adobe's developer setting that
   allows unsigned panels for your Windows account.
3. Copy `.env.example`, name the copy `.env`, and put your key after `ANTHROPIC_API_KEY=`. Keep this file private: git ignores it.
4. Restart After Effects.

### Chat with GotMotion

1. Open a saved project and import your character sheet (.ai).
2. In the top menu, choose **Window > Extensions > GotMotion**. You can dock it like any other After Effects panel.
3. GotMotion says hello and asks what it needs to know. Click a suggestion or type your answer.

| GotMotion | You can say |
|---|---|
| Asks which character to cut up | its name, or `yes` if there is only one |
| Shows you the cut and suggests actions that suit the character | `wave`, or `can you make her jump?` |
| Adds the animation. Press Space to watch it | `make it better`, or `make it better: swing the arm higher` |
| Asks what's next | a new action, `cut it again` or `another character` |

Type `help` to hear what it can do, or `mute` to turn sounds off. If it can't do an action with your character, it tells you why.

Side or three-quarter views with clear arms and legs work best. PNG and JPG are not supported.

To change how the chat looks, see [frontend/README.md](frontend/README.md).

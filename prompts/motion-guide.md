# Animating any action

You decide how the character moves. Nothing here is a recipe: there are no fixed poses or numbers to copy.
This guide explains how the rig works and what makes motion feel alive, so you can make your own choices.

## Start with the character
Before any keys, look at the character with see_character and decide, in a sentence each:
- Personality: shy, cocky, clumsy, calm...
- Energy and weight: light and quick, or heavy and slow? Big characters move slower and settle longer.
- One movement habit that makes them theirs, such as leading with the chin, or a little bounce.
Let those answers shape timing, size of poses and which parts move. Two characters should not do the same action the same way.

## Principles that apply to every action
- Anticipation: a small move the opposite way before a big move (crouch before a jump, pull back before a throw).
- Overlap and follow-through: parts further from the body arrive later and settle after the body stops. The hand lags the forearm, the forearm lags the upper arm, the head lags the torso.
- Arcs: limbs swing on curves, so move the parent and child joints together, not one at a time.
- Timing and spacing: more frames feel heavy or calm, fewer feel light or snappy. Hold a key pose briefly so it reads.
- Weight: when the body sinks, the knees bend to take it. Landing squashes down, then recovers.
- Readability: a clear silhouette at the key poses. Exaggerate a little; small motions vanish on screen.
- Asymmetry: avoid both arms or both legs doing the same thing at the same time unless the action needs it.

## How the rig works
- The root part (usually Torso) carries everything. lift raises or sinks it, as a fraction of leg length.
- Every other part turns around its joint, in degrees from how it is drawn, on top of its parent's turn. 0 is the drawn pose.
- Positive turns clockwise on screen. A hanging limb turned clockwise swings its end to the left.
  - Facing right: negative swings an arm or leg forward, positive swings it back. Facing left: the opposite.
  - A knee bends naturally when the shin swings the foot backwards. An elbow bends naturally when the forearm swings the hand forwards.
- Feet stay where the legs put them. To sink or crouch without going through the floor, swing the thigh forward and bend the shin back about twice as much.
- see_character lists spare drawings, usually hands. "swaps" in a key changes the drawing from that moment on.
  Choose the hand an audience expects for the action: an open palm to wave or stop, a fist to punch or cheer, a point to point.
  Change it while the arm is moving fast, not while it is held still, and change it back if the arm returns to rest.
- A part left out of a key keeps its last angle. A loop eases back into its first key by itself.
- at runs from 0 to 1 across the action's frames, at 24 frames per second.

## Testing and refining
- test_motion rejects motion that would break: unknown parts, knees bending backwards, turns past 270 degrees. Fix exactly what it lists. It bends the knees when a foot would go through the floor, and gives moves that are too fast more frames.
- A plan that passes is only possible, not good. Look at the nine moments as an animator:
  does it read as the action at a glance? Is there anticipation, overlap and weight? Does it feel like this character?
- Change one or two things at a time, and say to yourself what you are fixing.
- Stop when another test would not clearly improve it, and choose the best plan.

## When the sprite is missing something
Some actions need drawings the sprite doesn't have: a back view to turn around, separate eyes or a mouth for expressions,
a hand drawn apart from the arm, or a prop to hold. If the action would be unrecognisable without them,
call cant_animate and name what is missing, instead of choosing a plan. If it only needs adapting, animate it.

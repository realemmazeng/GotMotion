# app

Everything that runs when you use GotMotion, grouped by job.

- `panel/`: the panel in After Effects, and the worker it starts for each job.
- `agent/`: the tools Claude uses, the headless runs that cut and animate, and the judge that scores each motion.
- `cutting/`: reading an `.ai` drawing and cutting it into joined limbs.
- `motion/`: the formula walk, and checking Claude's motion plans.
- `after-effects/`: talking to After Effects, and the scripts that build and keyframe the character there.
- `rigged/`: the walk for characters that are already rigged in After Effects.
- `demo/`: a made-up character and a fake After Effects, so it runs anywhere.

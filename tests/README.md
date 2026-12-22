# Tests

These check that GotMotion's code works. They run only when you type `npm test`, never while the app is animating.

- `*.test.ts`: each file runs real code from `app/` and checks the result. No After Effects or Claude needed: `fake-ae.ts` stands in for After Effects.
- `figure.ts`: a made-up stick figure for the tests to animate. There are no saved characters: the app always cuts each character fresh.

`walk.test.ts` also tries the walk on a real rig. Set `WALK_RIG_AEP` to an `.aep` file path to run it. Otherwise it is skipped.

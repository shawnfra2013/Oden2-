# Thread clean-clone milestone

Recorded 2026-12-13. This distinguishes a clean source checkout, a second inference instance, and a separately trained model.

## Verified

- Fresh clean GitHub checkout, pinned to `5eeacbd2f02bd2e2f34fefbd47e2d3f0e0a33789`: 258 tracked files. No keys, chats or weights paths. Eleven focused checks passed on Samsung and the tree remained clean at that checkpoint. Windows embeddable Python needed the checkout root added explicitly to its import path.
- A second offline, loopback-only inference instance loaded the original model read-only, used fresh empty state, rejected anonymous inference, answered the exact probe, and stopped. The original Workstation and model stayed running. No weights were changed.
- `/inspect server.py` returned a deterministic index of the installed file and stated that it did not execute it. `/about` gives a bounded inventory but some mounted profile labels are stale. Unsupported inspection input can fall through to an unverified model reply.
- The full Linux project run for the subsequent UI-only [pause merge](https://github.com/shawnfra2013/Thread/actions/runs/49179883686) ran 487 core and 43 Workstation tests successfully. Running both suites directly with the pinned Samsung embeddable runtime is **not green**: the core suite uses POSIX-only interfaces such as `fcntl` and `os.O_DIRECTORY`; the Workstation batch had 2 errors in 43, including a `killpg` dependency and an aborted test HTTP connection. Keep platform-specific evidence separate from the installed app’s live smoke checks.

## Scratch coding gate

The first code probe passed 1 of 4 tests; its short-response repair was incomplete. On a smaller Python candidate, the local model passed 5 of 8 cases initially and 8 of 8 after one round of concrete failure feedback. This verifies one fixture-based correction, not autonomous building, a larger app, training, or production permission.

`python -I -B scripts/thread_candidate_gate.py CANDIDATE.py` runs only the fixed title-validation fixture. It restricts the syntax and functions to the exact task, returns a nonzero exit code for a rejected candidate, and never authorizes production promotion. Those now-disclosed cases must not be reused as a training holdout.

Next release gate: a separate non-production workspace, one explicit changed file, an independent compatible runner and an unseen task set. Evaluate a second model on those same tasks before experimenting with any compatible adapter. Do not copy production state or self-train the running model.

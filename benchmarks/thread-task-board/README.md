# Thread task-board benchmark

This scratch candidate was generated from an empty file by Cloudflare-hosted
Gemma 4 26B with thinking disabled. Dev wrote the independent acceptance harness,
not the application. The host model was called directly for this experiment;
this is not proof of Thread autonomously running a job or shipping an app.

Model requirements: one local-only phone-first HTML page; accessible task entry
and checkboxes; add, toggle, undo, clear completed, reload/persist; no external
requests or user text parsed as markup. The fixture blocks all network, uses an
isolated browser origin, and checks a 390px viewport. It also checks recovery
after corrupted local storage. GitHub browser CI is the acceptance authority
for the candidate, separate from iPhone Safari and any deployment.

## Independent failure and model repair

- Baseline generation: 182 input and 1,917 output tokens. The first app is
  retained in the prior commit for comparison.
- Dev independently reproduced a startup `SyntaxError` when the existing
  saved state was malformed. The browser case remains unchanged.
- The model generated the replacement for the single unsafe storage-read line
  on the first repair request (122 input, 76 output tokens). Dev applied that
  replacement verbatim. An independent isolated JavaScript test verified
  recovery from malformed and non-array data and preservation of a valid task
  from mixed data. GitHub browser acceptance is checked on the repaired head.
- This is a synthetic candidate, not a production release or a proof of iPhone
  Safari, autonomous orchestration, or training.

## Stress-test checklist

Run the existing free GitHub browser workflow on the exact candidate revision.
Every case uses temporary browser state and an offline route.

| Test | Passing behavior |
| --- | --- |
| Empty and whitespace input | No task is saved, empty message is visible |
| Create / keyboard toggle / undo | Adds rows, toggles one row, permits undo |
| Refresh and clear completed | Valid state survives reload; only completed rows are removed |
| Literal text and offline operation | Markup is shown as text; no external request executes |
| Malformed JSON at startup | Board stays usable and can save a new task |
| Mixed-format saved rows | Valid row is preserved; invalid rows are not rendered |
| Frozen clock and random source | Same-timestamp tasks keep distinct IDs, including after reload |
| Narrow and desktop widths | No horizontal overflow at 320, 390, or 1280 pixels |

Independent red evidence for the ID test: the original wall-clock ID reused
the same value for two tasks, and toggling one marked both done. The first
model revision added a random suffix, which still failed with a repeatable
random source; it was not accepted. The sharpened browser case freezes both
sources and checks the persisted identities after reloading. No production
runtime or personal data is touched.

Added acceptance: storage write denial retains the last saved task list,
preserves the text draft, and shows a visible and announced error. Verify
add, toggle, clear, reload and successful recovery; also maintain focus when
a keyboard toggle rerenders the checkbox. Conflicting edits across tabs
remain a proposed stress case, not a pass.

Gemma's second ID proposal did not yield unique persisted string identities
and was also rejected. Dev then made the small deterministic repair: choose
an ID not already used by a stored task. New records do not depend on wall
clock or random draws. This change is Dev-authored, not a model pass.

The failed-save warning is sticky in the current tab until a confirmed
write. A single non-sensitive warning bit in session storage carries the
warning across a reload in that same tab. No inputs or task records are
copied there. If the browser blocks both stores, the warning still appears
on the open page, but persistence across refresh is unavailable. This
benchmark never pushes code on its own. Its proposed changes remain in the
draft PR and must pass independent checks before being considered for use.

## Verification roles

- The candidate can edit only its own browser-local task data. It has no Git
  or release role. Model output is a proposal, not evidence.
- The independent fixture verifies that task writes actually fail before it
  checks the visible warning, reload and retry. A fixture that fails to inject
  the error is a failed check, not a passing app.
- GitHub Actions reports the result for the exact commit. Keep failed runs
  linked in #222; a new run does not erase an earlier failure. Only a reviewed
  change with passing required checks is eligible for release consideration.

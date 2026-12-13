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

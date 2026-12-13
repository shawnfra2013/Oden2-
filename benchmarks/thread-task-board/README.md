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

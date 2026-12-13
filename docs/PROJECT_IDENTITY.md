# Thread identity and compatibility

**Thread** is the software project and assistant, formerly called **Odin**.
**AYN Odin 2** is the handheld hardware. **Dev** is the assistant that coordinates
the project with Shawn. A model such as Qwen is an interchangeable inference
engine; its name is not the project name.

| Name | What it refers to |
| --- | --- |
| Thread Workstation | The workstation UI; its Samsung and handheld installs have separate runtime evidence. |
| Thread Control Center | The existing repository's optional browser dashboard for the handheld. |
| Thread Mobile | The separate private iPhone-first web app (previously published as Odin Mobile). It is not the repository dashboard and is not renamed by a source PR. |
| GitHub work bridge | Issues, task scope, branches, PRs and exact-commit checks for an authorized worker. It does not require a device or a particular model. |
| Handheld mailbox | The existing asynchronous, device-specific request/reply path, not a requirement for GitHub source work. |

Use Thread on current product-facing copy. When describing older evidence, keep
the historical name and date. Keep the GitHub repository `shawnfra2013/Oden2-`,
legacy private mailbox and branch names, `stage5/`, `ODIN_*` environment keys,
`odin-*` services and commands, API routes and headers, browser storage keys,
database paths, and model identifiers unchanged until a separately reviewed
migration proves compatibility. Do not create a second workspace or reset state
as part of a display-name change. Update the supported UI labels and tests
together; a source edit is not a published or installed rename.

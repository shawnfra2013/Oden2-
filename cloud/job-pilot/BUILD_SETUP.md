# Job Pilot staging build

This branch is for an upload-only Cloudflare Workers Builds connection. It is not the source of production deployments.

- Repository: `shawnfra2013/Thread`; branch: `staging/job-pilot-cloudflare`.
- Existing Worker: `thread-supervised-job-pilot`; root directory: `cloud/job-pilot`.
- Build command can be blank. In Cloudflare's **Deploy command** field use `npx --yes wrangler@4.173.1 versions upload`.
- Keep preview builds off. Enable builds on this selected branch only.
- Do not use `wrangler deploy` for this connection. An uploaded version is not an active deployment. Verify the upload against the exact commit and verify that the previously active version is unchanged. Activation remains a separate approved step and requires runtime parity, the expected bindings, and the Test One evidence gates.

Local verification (from the repository root): `node --test cloud/job-pilot/*.test.mjs cloud/threader-native-identity/*.test.mjs`. Run the same upload command with `--dry-run` from `cloud/job-pilot` to verify bundling without credentials or mutation.

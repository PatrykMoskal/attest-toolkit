# Releasing

Releases run from CI (`.github/workflows/release.yml`) on every push to `main`, using Changesets.
The repo is in `rc` pre mode. `1.0.0-rc.1` is published. From the next release, trusted publishers (step 4) are the only supported way to publish.

## Owner steps

Steps 1 to 3 were for the first publish (`rc.0`) and are done.

1. Create the npm org `attest-toolkit` on npmjs.com.
2. In the GitHub repo: Settings, Actions, General, Workflow permissions, tick "Allow GitHub Actions to create and approve pull requests". Without it the action cannot open the Version Packages PR.
3. Done, first publish only. Do not create a new token. It was a granular npm token: permission "Read and write (publish and stage)" on scope `@attest-toolkit` (not stage-only), "Bypass 2FA" ticked, expiry about 7 days. Add it as repository secret `NPM_TOKEN`. The first publish needs it because a trusted publisher can only be set on a package that already exists. npm plans to remove direct publishing with bypass-2FA tokens around January 2027, so publish before then.
4. On npmjs.com, for each of the seven packages, Settings, Trusted Publisher: Publisher "GitHub Actions", Organization or user `PatrykMoskal`, Repository `attest-toolkit`, Workflow filename `release.yml`, Environment empty, Allowed actions tick `npm publish` (publishers created after 2026-09-03 default to `npm stage publish` only). Optionally set Publishing access to "Require 2FA and disallow tokens". Do this before you merge the next Version PR: `rc.1` was published with a short-lived token, the `NPM_TOKEN` secret was deleted after it, and a publish without a trusted publisher fails. Keep the `NODE_AUTH_TOKEN` line in the workflow: empty, it is treated as no token and npm uses OIDC.
5. Merge to `main`. The workflow opens a "Version Packages (rc)" PR. If the run failed because step 2 or 4 was skipped, fix it and use Re-run failed jobs.
6. Pushes and PRs made with `GITHUB_TOKEN` do not trigger CI, so required checks never run. Close and reopen the PR to run CI under your identity, then merge it when `main` is green and nothing merged after its CI ran. Do the same whenever the action updates that PR with new changesets. The merge publishes `1.0.0-rc.<N>` with provenance.
7. Verify, in a clean directory, for each of the six server packages (example for core). Replace `<N>` with the rc number before you run a command. A new version can take a few minutes to appear; if npm reports `ETARGET`, add `--prefer-online`:
   `npm i @attest-toolkit/core@1.0.0-rc.<N>`
   `node -e "require('@attest-toolkit/core')"`
   `node --input-type=module -e "await import('@attest-toolkit/core')"`
   `npm view @attest-toolkit/core dist-tags` (`rc` points at the new version; see step 8 for `latest`)
   For `@attest-toolkit/native` (React Native only), run `npm view @attest-toolkit/native@1.0.0-rc.<N> dist.tarball`. Confirm the provenance badge on each of the seven npmjs.com package pages.
8. Later rcs: add changesets and merge, then repeat steps 5 to 7. Each rc moves the `rc` tag. `latest` does not move by itself (it was moved to `rc.1` by hand on 2026-12-27). After each rc, run `npm dist-tag add @attest-toolkit/<pkg>@<version> latest` for each package; it needs `npm login` and 2FA on the account. For GA, run `pnpm changeset pre exit`, commit and merge. That opens a new Version PR, which needs the close and reopen step again.

## Notes

- If a publish fails partway (for example an expired token), fix the cause and use Re-run failed jobs on the failed Release run. Versions already on npm are skipped. The failed run already tagged and released the packages it published, but a cancelled or timed-out run, or a publish npm accepted while reporting failure, leaves a version with no tag, and the re-run will not create it (next note). Never publish by hand and never unpublish.
- After a re-run, check that every released version has its git tag and GitHub release. Tags are named `@attest-toolkit/<pkg>@<version>`. `git ls-remote --tags origin '@attest-toolkit/*@<version>'` must list every package the Version PR bumped to `<version>` (all seven for `rc.0`), and `gh release view '@attest-toolkit/<pkg>@<version>'` must succeed for each. Create any missing one at the released commit (the Version PR merge commit, `<sha>`): `git tag '<tag>' <sha> && git push origin '<tag>'`, then `gh release create '<tag>' --verify-tag --prerelease --notes-from-tag` (`--prerelease` only for `-rc.N` versions) (or `--notes` with that package's CHANGELOG section). The native podspec needs its tag.
- A local `pnpm release` fails by design: provenance needs the GitHub Actions OIDC identity. Never publish by hand.
- Checked against npm 11.21.1 source: in CI, `npm publish` tries the OIDC exchange before it reads any stored token, and a success overrides `NPM_TOKEN`. An empty `NODE_AUTH_TOKEN` in `.npmrc` resolves without error.
- The workflow needs `id-token: write` for both provenance and OIDC.

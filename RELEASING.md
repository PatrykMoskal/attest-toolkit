# Releasing

Releases run from CI (`.github/workflows/release.yml`) on every push to `main`, using Changesets.
The repo is in `rc` pre mode, so the first publish is `1.0.0-rc.0`.

## Owner steps

1. Create the npm org `attest-toolkit` on npmjs.com.
2. Create a granular npm access token: read and write on `@attest-toolkit`, short expiry. Add it as the repository secret `NPM_TOKEN` (Settings, Secrets and variables, Actions). The first publish needs it because a trusted publisher can only be set on a package that already exists.
3. Merge to `main`. The workflow opens a "Version Packages" PR.
4. A PR opened by `GITHUB_TOKEN` does not trigger CI, so the required checks never run. Close and reopen the PR to run CI under your identity, then merge it. The merge publishes `1.0.0-rc.0` with provenance.
5. On npmjs.com, open each of the seven packages, Settings, Trusted Publisher: repository `PatrykMoskal/attest-toolkit`, workflow `release.yml`. Then delete the `NPM_TOKEN` secret. Keep the `NODE_AUTH_TOKEN` line in the workflow: with no secret it resolves to an empty string, which npm treats as no token, so it falls back to OIDC (checked against npm 11.21 source, see below).
6. Verify: in a clean directory run `npm i @attest-toolkit/<package>@1.0.0-rc.0` for each package, run the import and require checks, and confirm the provenance badge on each npmjs.com package page.
7. Later rcs: add changesets and merge as in steps 3 and 4. For GA, run `pnpm changeset pre exit`, commit, and merge.

## Notes

- A local `pnpm release` fails by design: provenance needs the GitHub Actions OIDC identity. Never publish by hand.
- OIDC check: `npm publish` calls its OIDC exchange in CI before it reads any stored token. A successful exchange replaces the token, so a trusted publisher wins over `NPM_TOKEN`. An empty `NODE_AUTH_TOKEN` in `.npmrc` (`_authToken=${NODE_AUTH_TOKEN}`) resolved without error on npm 11.21.1.
- The workflow needs `id-token: write` for both provenance and OIDC.

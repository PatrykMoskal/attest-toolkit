# PR #18 CodeRabbit Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the CodeRabbit findings on PR #18 (`feature/1.0-release`) that hold against the code. Each fix is small.

**Architecture:** Two tasks:
- Task 1 hardens the two workflows: pinned action SHAs in the privileged release job, and a tighter `changeset` waiver in CI.
- Task 2 corrects `RELEASING.md`: the token permission, recovery after a partial publish, and how dist-tags behave in pre mode.

**Tech Stack:** GitHub Actions, changesets 2.31 (`@changesets/cli`), npm 11.

**Spec:** the CodeRabbit review of PR #18 (commit a5ada93): 3 inline findings and 4 architecture findings. The code is the authority. Each finding below was checked against it.

## Global Constraints

- Work in `.worktrees/feature-1.0-release`, on branch `feature/1.0-release`.
- Do not change behaviour beyond what each fix names.
- Gate: `pnpm lint && pnpm format:check`, plus a `node -e` check with the installed `yaml` package, run on every workflow you edit.
- Concision: a 35-line direct fix beats a 350-line abstraction. Reviewers treat avoidable abstraction as Important.
- Commit trailer: `Co-Authored-By: <model that wrote the commit> <noreply@anthropic.com>`.

## Triage

| # | Finding | Verdict |
|---|---|---|
| 1 | The plan's Step 2 scratch copy would version uncommitted edits | **Skip.** The plan is a historical record, and the implementer committed before Step 2 (task-1 report). |
| 2 | The token must allow direct publish, not stage-only | **Fix** (Task 2). |
| 3 | Rerunning after a partial publish does not create missing tags or releases | **Fix** (Task 2). The native podspec resolves its source from the `@attest-toolkit/native@<v>` tag. |
| 4 | Mutable action tags run with write and OIDC permissions; pack-smoke is not a security boundary | **Partly fix** (Task 1, R-a). |
| 5 | An interrupted run can leave a published native version with no tag | Covered by fix 3: a documented tag check and repair. |
| 6 | The `changeset` waiver covers any same-repo PR from `changeset-release/main` | **Fix** (Task 1, R-b). |
| 7 | In pre mode, later rcs go to `latest`, and `rc` goes stale | **Fix** (Task 2). Confirmed in `@changesets/cli` `getReleaseTag` (`changesets-cli.esm.js:972-977`, `:1055-1056`): once every published version is an rc (`only-pre`), publish uses `latest`. |

## Rulings in this plan

- **R-a:** pin every action in `release.yml` to a full commit SHA, with the tag as a trailing comment, e.g. `uses: changesets/action@<sha> # v1.x.y`. `ci.yml` keeps its tags: its token is `contents: read`. Splitting pack-smoke into an unprivileged job is out of scope. pack-smoke is a quality gate, not a security boundary, and `changeset publish` rebuilds in the publish job anyway. The fix-wave ruling records this as a residual risk.
- **R-b:** the waiver also requires that the bot authored the PR:
  `if: ${{ !(github.head_ref == 'changeset-release/main' && github.event.pull_request.head.repo.full_name == github.repository && github.event.pull_request.user.login == 'github-actions[bot]') }}`.
  On `push` events, `head_ref` is empty, so the job runs. Closing and reopening the PR does not change its author. One residual risk remains: someone with write access can push to the bot's branch. Branch rules are the owner's call.
- **R-c:** the dist-tags are documented, not automated:
  - `rc.0` is a first publish, so npm sets both `rc` and `latest`;
  - from `rc.1` on, changesets publishes to `latest`, and `rc` stays at `rc.0`;
  - consumers should install the exact version or `@latest` during the rc phase.

## Review Focus

1. **A normal feature PR from a fork or a same-repo branch:** the `changeset` job still runs. Test: Task 1's yaml check evaluates the condition for three event shapes.
2. **The bot's Version PR after close and reopen:** the job is skipped. Test: the same check.
3. **A push to `main`:** the job runs. Test: the same check.
4. **Pinned SHAs that don't exist or don't match the tag:** check each one with `git ls-remote https://github.com/<owner>/<repo> refs/tags/<tag>`. Test: Task 1, Step 1.
5. **An owner following the recovery step after a partial publish:** they end with all 7 tags on the remote, at the commit that was released. Test: Task 2, Step 2 checks the commands against `changesets/action` and `@changesets/cli` behaviour (tag format `@attest-toolkit/<pkg>@<version>`).

---

### Task 1: Pin release actions; tighten the changeset waiver

**Files:** modify `.github/workflows/release.yml` and `.github/workflows/ci.yml:127`.

- [ ] **Step 1: Pin the actions (R-a).**
  - For each `uses:` in `release.yml` (`actions/checkout@v6`, `pnpm/action-setup@v4`, `actions/setup-node@v4`, `changesets/action@v1`), resolve the tag to a commit with `git ls-remote https://github.com/<owner>/<repo> 'refs/tags/<tag>*'`.
  - Use the peeled `^{}` commit when one exists. For a moving major tag (`v4`), pin the commit it points to now, and comment the exact release, e.g. `# v4.1.0`, found via `git ls-remote --tags` on the same commit.
  - Record each tag → SHA pair in the report.
- [ ] **Step 2: Apply R-b** to the `changeset` job in `ci.yml`.
- [ ] **Step 3: Verify.**
  - Write a one-off `node -e` that parses both workflows with `yaml`.
  - It asserts that every `uses:` in `release.yml` matches `@[0-9a-f]{40}`.
  - It evaluates the R-b condition as a JS expression for three cases:
    - a push, with `head_ref` `''`: run;
    - a fork PR from `changeset-release/main`, by a user: run;
    - a same-repo PR from `changeset-release/main`, by `github-actions[bot]`: skip.
  - Then run `pnpm lint && pnpm format:check`. Expected: all pass. Paste the output into the report.
- [ ] **Step 4: Commit.** `fix(T6): pin release actions to SHAs; changeset waiver only for the bot's Version PR`

### Task 2: RELEASING.md corrections

**Files:** modify `RELEASING.md`.

- [ ] **Step 1: Edit the guide.**
  - **Step 3 (token):** the permission is "Read and write (publish and stage)", not stage-only.
  - **Partial-publish note:** after re-running, check that every released version has its git tag and GitHub release:
    - `git ls-remote --tags origin '@attest-toolkit/*@<version>'` shows all seven;
    - `gh release view '@attest-toolkit/<pkg>@<version>'` succeeds.

    Create any that are missing at the released commit (the Version PR merge commit) with `git tag <tag> <sha> && git push origin <tag>`, plus `gh release create <tag> --prerelease --notes-from-tag` or with notes from that package's CHANGELOG section. The native podspec needs its tag.
  - **Verify step and later rcs (R-c):**
    - after `rc.0`, both `rc` and `latest` point at it;
    - from `rc.1` on, `latest` moves and `rc` stays at `rc.0`;
    - install with the exact version or `@latest`.
- [ ] **Step 2: Check each command** against the tag format that `changesets/action` creates (`@attest-toolkit/<pkg>@<version>`, from `changesets-cli` `New tag:` lines) and against the `gh` flags (`gh release create --help`). Then run `pnpm format:check`. Expected: pass.
- [ ] **Step 3: Commit.** `docs(T6): token permission, tag recovery and rc dist-tags in RELEASING`

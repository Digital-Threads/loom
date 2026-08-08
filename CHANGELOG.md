# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [0.7.6] - 2026-08-08

### Fixed

- **The implementation gate actually runs the tests now** — it was built to verify
  a "DONE" with `build + test`, but the pass key is `tests` (plural) everywhere
  else, and the singular had no branch in the check builder: it fell through to
  "no default runner for this pass", which reports success. So on EVERY repo the
  gate only ever ran the build, and the half that catches a broken implementation
  never ran at all.
- **The gate is no longer npm-only** — on a repo with no matching `package.json`
  script it now detects the real toolchain from its marker files (Cargo, Go
  modules, Maven, Gradle, Python, or a Makefile that declares the target) and runs
  its build/test. Previously every check silently skipped, so a hallucinated
  "cargo test 310/310 passed" produced a vacuous pass. A toolchain that isn't
  installed on the machine is reported as *not verified* rather than as a failure,
  so a missing binary can't park a task forever.
- **The PR body is written, not assembled** — the description was the task title
  plus the spec verbatim, which reads like a copy of the ticket. The agent now
  writes it following the bundled `pr-description-format` skill, from the actual
  diff, with the mechanical body as fallback. The manual "generate description"
  button and the autopilot PR stage produce the same artifact — before, they
  disagreed, because only one of the two paths built the body.
- **The web test suite runs again** — `npm run test:web` resolved vitest from the
  root while `jsdom` lives in `web/`, so all 16 web test files errored out instead
  of running. It now runs through the web package's own runner (73 tests).
- **Three tests no longer depend on the machine they run on** — the session
  launcher and L4 integration tests failed on any checkout without `token-pilot`
  on PATH, because an environment-driven degradation marker leaked into assertions
  about unrelated behaviour. Both now inject the probe.

### Added

- **The review fix-loop has a method** — it now works findings by the bundled
  `receiving-code-review` skill: verify each finding against the code first,
  implement what holds up, and push back on what doesn't. Blindly "fixing" a
  reviewer's non-issue is its own defect.
- **Command-policy parity test** — the policy that gates the agent's shell exists
  twice: as `checkCommand` (TypeScript, previously exercised only by tests) and as
  the inline CommonJS hook Claude actually spawns. They shared the deny-list but
  not the matching logic. A new test runs the real hook script as a subprocess and
  asserts both reach the same verdict across the floor patterns, user allow/deny
  rules, and precedence — so the enforced copy can no longer drift from the tested
  one.

### Changed

- **Reply watchdog is a true inactivity timeout** — bumped aimux to 0.19.1, whose
  reply watchdog resets on every streamed event. A long but actively-working stage
  turn is no longer killed; only a genuinely silent/stuck one is (after the
  30-minute inactivity bound). The flat 30-minute cap from 0.7.2 was a band-aid;
  this is the real fix (aimux #18).
- **Cross-CLI provider switch** — switching a task to a profile on a different CLI
  is no longer impossible: the task's own context is handed off as a compact seed
  to a fresh session on the target CLI, and the task is flagged degraded so the
  loss of the raw transcript is visible rather than silent (loom-yzmk).
- **A "DONE" is verified, not believed** — the implementation stage runs the
  repo's build and tests itself and feeds failures back through the impl loop
  instead of trusting the agent's word, and refuses a "DONE" whose worktree has no
  real changes at all. That empty-diff guard reuses the commit path's artifact
  exclusion, since a spawned agent leaks `.claude/` into the cwd and a raw
  `git status --porcelain` is non-empty even when nothing was edited.
- **Plain-English output is delegated to a skill** — the session preamble pointed
  at plain language in its own words while the bundled `natural-language-response`
  skill said the same thing better. The preamble now references the skill.
- **`ink`, `react` and `ink-testing-library` dropped** — the terminal UI is gone
  from the entry point and no host file imports any of them, but they were still
  runtime dependencies, so every `npm i -g` pulled React and a terminal renderer
  for nothing.

## [0.7.5] - 2026-06-28

### Changed

- **Onboarding no longer installs a Rust toolchain** — task-journal was built from
  source with `cargo`, which pulled the whole Rust toolchain just to get one
  binary. It now installs task-journal's prebuilt binaries straight from its
  GitHub release (download + sha256 verify + extract to `~/.local/bin`),
  cross-platform. The `cargo` install step is gone entirely.

### Fixed

- **The agent resolves a PR-stage rebase conflict** — when syncing the task branch
  onto the live base hit a conflict, Loom told the user to "resolve the branch
  manually". A rebase conflict is a coding task, so it's now handed to an agent
  pass (resolve → continue → verify) instead of the human; the human is the
  last-resort fallback.
- **"Push anyway (skip rebase)" escape hatch** — if the agent still can't resolve
  a conflict, the PR result card now offers a button to push the branch as-is
  (skipping the rebase) from the UI, instead of a dead-end error.

## [0.7.4] - 2026-06-26

### Fixed

- **"Fix all findings" appears as soon as review has findings** — the button was
  gated on all three reviewers (self → ralph → adversarial) having run, so a user
  who saw bugs after the first reviewer had no obvious way to fix them and assumed
  the button was missing. It now shows whenever findings exist, next to the "run
  next reviewer" action — fix now, or keep accumulating.
- **The board and task view never show a stale stage** — the polls (and a reload)
  could serve a browser-cached API response, so a running task kept showing an old
  stage and only a fresh tab was current. Every GET is now fetched with
  `no-store`.

## [0.7.3] - 2026-06-26

### Fixed

- **Autopilot can run commands on macOS** — the OS sandbox (sandbox-exec) denied
  all writes outside the worktree, but the agent's temp dir lives elsewhere
  (`/private/tmp/claude-<uid>` and the resolved per-user `TMPDIR` under
  `/private/var/folders`). So on a Mac EVERY command died with "EPERM: operation
  not permitted, mkdir" — the agent couldn't run git/npm/tests, asked the user to
  run them, and the task stalled in implementation. The sandbox profile now keeps
  those temp paths writable (the passed `os.tmpdir()` didn't match because of the
  `/var`→`/private/var` symlink). Linux (bubblewrap) was unaffected — it already
  binds `/tmp` writable.

## [0.7.2] - 2026-06-26

### Fixed

- **A long stage turn no longer dies on the reply watchdog** — a single turn (a
  deep analysis that explores + delegates to a subagent, a long implementation,
  especially at high effort) can run past aimux's 10-minute default reply
  watchdog and get killed mid-work with "the agent did not respond within the
  time limit". The per-turn timeout for pipeline sessions is raised to 30
  minutes. (The proper fix — a watchdog that resets on streamed activity instead
  of a hard cap — is in aimux and lands in a later release.)

## [0.7.1] - 2026-06-26

### Fixed

- **Account authorization works on macOS** — the in-UI "Authorize" used
  Linux-only `script` flags, so on a Mac it ended with "authorization did not
  complete". The invocation is now platform-correct (BSD form on darwin).
- **An auth failure offers re-authorize / switch** — a 401 / invalid-credentials
  error now shows an account banner (re-authorize or switch account), like a rate
  limit, instead of a silent "degraded" park.
- **No false "switch subscription" prompt** — the rate-limit detector matched bare
  "rate limit" / "429" / "too many requests" in the agent's own output (e.g. an
  analysis discussing HTTP codes), popping a switch prompt at low usage. Narrowed
  to the provider's actual block phrasing.
- **Onboarding installs cleanly** — task-journal's marketplace used a `github:`
  prefix the CLI rejects (now an `https://` URL); a plugin "update" at the wrong
  scope no longer fails the whole install (best-effort).

### Changed

- **Readable system log** — each tool burst is labelled with a human action
  (📖 Reading code / 🧪 Running tests / ✏️ Editing files / 🔍 Searching …), with the
  raw tool name kept beside it; the analysis stage is steered to token-pilot
  exploration instead of raw recursive `find`/`grep`.

## [0.7.0] - 2026-06-26

### Added

- **Ultracode raises reasoning effort** — an ultracode task now runs its agent
  sessions at `--effort xhigh` (the heavier-reasoning half of the mode), threaded
  through the whole pipeline: the main stage lanes, the spec swarm, and the impl
  swarm. A normal task uses the CLI default. Requires aimux ≥ 0.18 (which exposes
  the per-session effort flag) — loom-34th / loom-daeq.
- **Ultracode (preview)** — a per-task toggle at creation that opts a big task into
  fan-out: the hard stages (spec + implementation) run as a swarm of candidates and
  a judge picks the best, even when the global swarm toggles are off. Shown as an
  ⚡ badge on the task. Autopilot only, N× the cost; the cost cap still applies.
  Heavier reasoning (effort) for ultracode tasks is tracked separately (loom-34th).
- **Spec stage as a swarm (preview)** — the spec stage can draft several candidate
  SDDs in parallel (each through a different lens) and let a judge elect the best,
  the same "ask for N approaches, pick the winner" idea as the implementation
  swarm but for the design doc. Off by default, autopilot only, N× the cost;
  configured per-stage on the Swarm page next to the impl swarm (loom-dmha).
- **One-line binary installer** — `curl -fsSL …/install.sh | sh` downloads the
  latest self-contained binary for your platform (Linux x64, macOS Apple
  Silicon), unpacks it with the web UI beside it, and puts `loom` on your PATH —
  no Node required. The README now documents both install paths (npm and binary).

### Fixed

- **Impl-swarm winner always gets the full QA safety net** — swarm candidates are
  gated only on `build` (the test suite is fragile in a worktree), with the full
  suite meant to run in the QA stage after the winner is promoted. But a chore
  route skips QA, so a swarm-elected chore was never fully tested. Now, when a
  swarm promotes a winner, QA is forced back into the route — the promoted change
  is always verified by the full suite (loom-287h).
- **PRs no longer reimplement already-merged work** — before opening (or pushing)
  a PR, Loom now fetches `origin` and rebases the task branch onto the *live* base
  (`origin/master`), not a stale local copy. A task that branched off an older
  master and redid work merged during the run now surfaces as a rebase conflict
  and parks for a human, instead of producing a redundant/conflicting PR
  (loom-bovz).
- **Clearer "mentioned file" chips** — the 📄 chips under a turn are file paths
  the agent *mentioned*, not necessarily files it changed. Clicking one that isn't
  in the task's working tree (e.g. a path quoted from another project during
  analysis) now shows "mentioned but not in the task's tree" instead of a raw 404.

## [0.6.0] - 2026-06-22

### Added

- **Network egress allowlist** — a task's agent can be confined to a set of
  allowed hosts; anything off the list is refused. Off by default: first you
  **observe** (the agent's outbound hosts are logged and shown in the Security
  panel's Egress tab), then you turn on enforcement with a toggle and a hosts
  editor (defaults cover the model API, npm, GitHub, PyPI). Fails closed — if the
  filtering proxy can't start while enforcement is on, the agent gets no network
  rather than open network.
- **Provider presets** — add DeepSeek, GLM, Kimi, Qwen, MiniMax, or MiMo as a
  one-token profile from Accounts → "Add provider". They run on the Claude CLI
  against the provider's Anthropic-compatible endpoint, so they keep the full
  toolset and resume natively; pick a provider per task from the task's account
  selector.

### Changed

- **aimux 0.17** — provider presets and the cross-CLI handoff.

### Fixed

- **token-pilot allowed by default** (gated/manual) — the agent no longer needs
  approval to use the token-efficient tools it's instructed to use.
- **Retired the dead command-mode** — an old soft/enforce check that was never
  wired; the OS sandbox plus the command policy are the real enforcement.
- **Per-stage model for non-Claude profiles** — a Codex/GLM profile runs its own
  model instead of being handed a Claude tier.

## [0.5.0] - 2026-06-20

### Added

- **Self-contained binary** — `npm run compile` produces a single executable
  (`release/loom`) that runs the full app — API, web UI, database — with no
  Node, no npm, and no dependency tree to install.
- **Cross-platform release build** — pushing a `v*` tag builds the binary for
  Linux, macOS, and Windows and attaches each to the GitHub Release.
- **Implementation swarm (preview)** — the implementation stage can run several
  candidate solutions in parallel and let a judge promote the best one. Off by
  default; autopilot only.
- **Russian UI** — the whole web interface is translated; the language follows
  the interface-language setting.
- **Auto-fallback on rate limit** — when no replacement account is picked
  manually, Loom automatically moves the task to a healthy subscription after
  a short grace window.

### Fixed

- **One run per task** — a double-click, a second tab, or a racing client can
  no longer start two stages at once and leave the board in a corrupt state
  (e.g. two stages both showing "active").
- **Board declutter** — removed the per-column model picker from the board
  headers; the model is still set per task and by the per-stage default.
- **Rate-limit recovery** — when an account hits its usage limit, the task
  continues the *same* session on another account that still has headroom;
  when no account is free, the task is parked honestly instead of pretending
  to switch.
- **Reliable Stop** — stopping an agent is final and never auto-resumes;
  restarting is always an explicit action.
- **File viewer returns 404 instead of 403** — requesting a missing in-tree
  file now responds with "not found" rather than a misleading "forbidden".
- **Host-agnostic PR link** — the PR stage pushes the branch and returns a
  PR/MR link without assuming a specific git host.
- **Task-journal availability** — every session reaches task-journal, so
  reasoning-chain events are recorded; confirmed working end-to-end.

[Unreleased]: https://github.com/Digital-Threads/loom/compare/v0.7.5...master
[0.7.5]: https://github.com/Digital-Threads/loom/releases/tag/v0.7.5
[0.7.4]: https://github.com/Digital-Threads/loom/releases/tag/v0.7.4
[0.7.3]: https://github.com/Digital-Threads/loom/releases/tag/v0.7.3
[0.7.2]: https://github.com/Digital-Threads/loom/releases/tag/v0.7.2
[0.7.1]: https://github.com/Digital-Threads/loom/releases/tag/v0.7.1
[0.7.0]: https://github.com/Digital-Threads/loom/releases/tag/v0.7.0
[0.6.0]: https://github.com/Digital-Threads/loom/releases/tag/v0.6.0
[0.5.0]: https://github.com/Digital-Threads/loom/releases/tag/v0.5.0

---
name: surgical-change
description: Use when modifying, fixing, refactoring, or extending existing/legacy code that you did not write — bug fixes, refactors, small features in an unfamiliar codebase, or any change where breaking existing behavior is a risk. Triggers on "fix", "refactor", "why is this broken", "make the test pass", or working in a repo with an existing test suite. Do NOT use for greenfield code or throwaway scripts.
---

# Surgical Change Discipline

Core principle: **fix the problem, not the neighborhood.** Genuine understanding before edits. The smallest change that satisfies the goal.

## Before touching anything
1. Establish the baseline. Run the existing test suite + build. Know what "green" looks like BEFORE editing. Record which tests pass/fail now — so you can tell what *you* broke vs. what was already broken.
2. Read end-to-end at skim level: architecture, data flow, build system, test infra, naming/style conventions. Build a mental model of how the system is wired before changing it.

## Per change: Audit → Diagnose → Decide → Verify
1. **Audit** — locate the relevant code, trace the actual data/control flow involved.
2. **Diagnose** — state the root cause as a hypothesis BEFORE writing a fix. Distinguish symptom from cause. If unsure, instrument/read more — do not guess-patch.
3. **Decide** — pick the smallest change that fixes the root cause. If two approaches, state the tradeoff in one line, pick lower-risk.
4. **Verify** — run targeted tests first, then the FULL suite. Never assume a fix works — confirm it green.

## Hard constraints
- Surgical only. No reformatting, no renaming, no "while I'm here" cleanups, no touching unrelated files.
- Match existing conventions — your change should be invisible in style.
- Every change gets a brief written justification: what was wrong, why this fix, why it's minimal (inline comment or markdown).
- Do not edit tests to make them pass unless the task explicitly asks. If you must, flag it loudly and justify.

## Stop signals (re-diagnose if any fire)
- The fix balloons past a few lines or spans multiple modules → you're probably patching a symptom, not the cause.
- You're changing code you don't understand → read it first.
- A test goes red that the task didn't mention → you introduced a regression; revert and rethink.

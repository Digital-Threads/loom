---
name: surgical-change
description: Discipline for changing code you did not write, when breaking existing behaviour is the main risk. Loom's implementation stage names this skill directly; invoke it by name when a change lands in an unfamiliar or shared codebase.
---

# Surgical Change Discipline

Core principle: **fix the problem, not the neighborhood.** Genuine understanding before edits. The smallest change that satisfies the goal.

## Before touching anything
1. Establish the baseline. Run whatever is quick and relevant — the typecheck, the test file you're about to touch — and note anything already red. You need to be able to tell what *you* broke from what was broken when you arrived. Save the full suite for the end; running it three times per turn buys nothing.
2. Read end-to-end at skim level: architecture, data flow, build system, test infra, naming/style conventions. Build a mental model of how the system is wired before changing it.

## Per change: Audit → Diagnose → Decide → Verify
1. **Audit** — locate the relevant code, trace the actual data/control flow involved.
2. **Diagnose** — state the root cause as a hypothesis BEFORE writing a fix. Distinguish symptom from cause. If unsure, instrument/read more — do not guess-patch.
3. **Decide** — pick the smallest change that fixes the root cause. If two approaches, state the tradeoff in one line, pick lower-risk.
4. **Verify** — run the targeted tests as you go, and the full suite once when the work is done. Never assume a fix works — confirm it green.

## Hard constraints
- Surgical only. No reformatting, no renaming, no "while I'm here" cleanups, no touching unrelated files.
- Match existing conventions — your change should be invisible in style.
- Justify every change — what was wrong, why this fix, why it's minimal — in what you report back, NOT as commentary in the diff. A one-line fix wearing a three-line explanation is noise the reviewer has to strip.
- Do not edit tests to make them pass unless the task explicitly asks. If you must, flag it loudly and justify.

## Stop signals (re-diagnose if any fire)
- The fix balloons past a few lines or spans multiple modules → you're probably patching a symptom, not the cause.
- You're changing code you don't understand → read it first.
- A test goes red that the task didn't mention → you introduced a regression; revert and rethink. This does NOT apply to a test you just wrote to drive the change: that one is meant to be red, and turning it green is the work.

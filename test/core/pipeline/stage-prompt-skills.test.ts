import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { BUNDLED_SKILLS } from "../../../src/core/install/bundled-skills.js";
import { RD_PROMPT, IMPL_PROMPT, IMPL_BUG_PROMPT, PR_PROMPT } from "../../../src/core/pipeline/stage-prompts.js";

// Loom is self-contained: a stage prompt may only name skills Loom itself ships
// (skills/, installed into ~/.claude/skills on first run). A `/plugin:command`
// works only if the user happens to have that plugin installed — on someone
// else's machine the stage silently loses that step.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");

/** Slash-commands that come from a plugin — `/canary:verify`, `/qa-skills:run-qa`.
 *  Claude Code's own commands (`/simplify`, `/security-review`) have no colon. */
const PLUGIN_COMMAND = /\/[a-z][a-z0-9-]*:[a-z][a-z0-9-]*/g;

/** Files that carry the prompts injected into a task session. */
const PROMPT_FILES = [
  "src/web/api.ts",
  "src/core/pipeline/stage-prompts.ts",
  "src/core/pipeline/stage-runners.ts",
  "src/core/automation/task-session.ts",
  "src/core/layers/quality/review.ts",
];

/** Skills no prompt names directly — they exist because another bundled skill
 *  links to them, so the agent reaches them by following a cross-reference. */
const REFERENCED_BY_OTHER_SKILLS = [
  "using-git-worktrees",
  "using-superpowers",
  // Ships because five other skills link to it, NOT for a stage to run: its
  // Step 5 offers "merge into base locally" and "delete the branch", which an
  // unattended stage running with bypassPermissions must never pick for itself.
  "finishing-a-development-branch",
];

/** Shipped but not yet wired, each with the ticket that wires it. An entry here
 *  is a debt with a name, not a licence to leave a skill dead. Empty is the
 *  healthy state. */
const PENDING: string[] = [];

describe("stage prompts", () => {
  it("the detector recognises a plugin command", () => {
    expect("run `/qa-skills:run-qa smoke` for checks".match(PLUGIN_COMMAND)).toEqual(["/qa-skills:run-qa"]);
    expect("then run `/simplify` to flag overcomplication".match(PLUGIN_COMMAND)).toBeNull();
  });

  // loom-lv1w — the two halves drift apart silently in both directions: a skill
  // added to skills/ but not to BUNDLED_SKILLS never reaches the user's machine,
  // so the prompt naming it degrades to nothing; and a skill in the list with no
  // directory is a copy failure at install time.
  it("ships exactly the skills in skills/ — no more, no fewer", () => {
    const onDisk = readdirSync(join(ROOT, "skills"), { withFileTypes: true })
      .filter((e) => e.isDirectory()).map((e) => e.name).sort();
    expect([...BUNDLED_SKILLS].sort()).toEqual(onDisk);
  });

  it("names every bundled skill in some prompt — a skill nobody calls is dead weight", () => {
    // Drop backslashes first: inside a TS template literal a backtick is escaped,
    // so the source carries \`receiving-code-review\`.
    const prompts = PROMPT_FILES.map((f) => readFileSync(join(ROOT, f), "utf8")).join("\n").replace(/\\/g, "");
    const exempt = [...REFERENCED_BY_OTHER_SKILLS, ...PENDING];
    // Match the backticked form a prompt uses to name a skill. A bare substring
    // check passes for free on any common-word name — `implement` is inside
    // "implemented" — so the guard would be vacuous exactly where it matters.
    const unused = BUNDLED_SKILLS.filter((s) => !exempt.includes(s) && !prompts.includes(`\`${s}\``));
    expect(unused, `bundled but never named in a prompt: ${unused.join(", ")}`).toEqual([]);
  });

  // loom-iba3 — Loom always works in someone else's repository, so the
  // implementation stage has to name the discipline for exactly that.
  it("the implementation stage names surgical-change and implement", () => {
    expect(IMPL_PROMPT).toContain("`surgical-change`");
    expect(IMPL_PROMPT).toContain("`implement`");
  });

  // loom-n8m3 — R&D produces the plan the implementation stage executes, so it
  // needs the slicing method, not just the document shape.
  it("the R&D stage names to-tickets alongside writing-plans", () => {
    expect(RD_PROMPT).toContain("`to-tickets`");
    expect(RD_PROMPT).toContain("`writing-plans`");
    // …and the slicing method belongs to planning, not to implementation.
    expect(IMPL_PROMPT).not.toContain("`to-tickets`");
  });

  // loom-fpyn — the PR body is the one artifact a human outside the run reads,
  // so it is written, not assembled from the task's own fields.
  it("the PR stage names the skills that shape its text", () => {
    expect(PR_PROMPT).toContain("`pr-description-format`");
    expect(PR_PROMPT).toContain("`natural-language-response`");
  });

  // finishing-a-development-branch ends by offering to merge the branch into
  // base locally or delete it. The PR stage has nobody to answer that menu and
  // in autopilot runs with bypassPermissions, so it must never be told to.
  it("the PR stage never tells the agent to finish the branch itself", () => {
    expect(PR_PROMPT).not.toContain("finishing-a-development-branch");
    expect(PR_PROMPT).toContain("do NOT merge it, delete it");
  });

  // loom-jyhv — focused-fix says outright it is NOT for a single bug; that's
  // systematic-debugging's job. So the bug prompt offers both and lets the agent
  // say which case it is, rather than applying one against its own boundary.
  it("the bug prompt distinguishes one defect from a broken module", () => {
    expect(IMPL_BUG_PROMPT).toContain("`focused-fix`");
    expect(IMPL_BUG_PROMPT).toContain("`systematic-debugging`");
    expect(IMPL_PROMPT).not.toContain("`focused-fix`"); // feature work doesn't carry it
  });

  // loom-aprb — a browser failure the human can't see is a failure they can't
  // act on. playwright-cli records traces and video itself, so the evidence
  // costs nothing beyond asking for it.
  it("full QA captures evidence when a browser flow fails", () => {
    const api = readFileSync(join(ROOT, "src/web/api.ts"), "utf8");
    expect(api).toMatch(/trace|video/);
  });

  it("name no plugin command — only skills Loom ships", () => {
    for (const rel of PROMPT_FILES) {
      const hits = readFileSync(join(ROOT, rel), "utf8").match(PLUGIN_COMMAND) ?? [];
      expect(hits, `${rel} names plugin commands: ${hits.join(", ")}`).toEqual([]);
    }
  });
});

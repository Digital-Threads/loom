import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// Loom is self-contained: a stage prompt may only name skills Loom itself ships
// (skills/, installed into ~/.claude/skills on first run). A `/plugin:command`
// works only if the user happens to have that plugin installed — on someone
// else's machine the stage silently loses that step.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");

/** Slash-commands that come from a plugin — `/canary:verify`, `/qa-skills:run-qa`.
 *  Claude Code's own commands (`/simplify`, `/security-review`) have no colon. */
const PLUGIN_COMMAND = /\/[a-z][a-z0-9-]*:[a-z][a-z0-9-]*/g;

/** Files that carry the prompts injected into a task session. */
const PROMPT_FILES = ["src/web/api.ts", "src/core/pipeline/stage-runners.ts", "src/core/automation/task-session.ts"];

describe("stage prompts", () => {
  it("the detector recognises a plugin command", () => {
    expect("run `/qa-skills:run-qa smoke` for checks".match(PLUGIN_COMMAND)).toEqual(["/qa-skills:run-qa"]);
    expect("then run `/simplify` to flag overcomplication".match(PLUGIN_COMMAND)).toBeNull();
  });

  it("name no plugin command — only skills Loom ships", () => {
    for (const rel of PROMPT_FILES) {
      const hits = readFileSync(join(ROOT, rel), "utf8").match(PLUGIN_COMMAND) ?? [];
      expect(hits, `${rel} names plugin commands: ${hits.join(", ")}`).toEqual([]);
    }
  });
});

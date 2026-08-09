// Skills Loom ships in the package and installs into the user's ~/.claude/skills
// on first run, so the agent has Loom's review / PR / output skills out of the
// box (Loom is self-contained — it carries what its pipeline needs). A skill that
// already exists in the target is never overwritten.

import { readdirSync, existsSync, mkdirSync, copyFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

// Loom ships one skill per pipeline stage so a fresh install has the full method
// out of the box (no plugin hunt). Stage → skill mapping is wired into each
// stage's prompt; these are the bundled bodies. superpowers/* are vendored from
// the superpowers plugin (markdown methods, no deps).
export const BUNDLED_SKILLS = [
  // review stage
  "requesting-code-review", // drive a rigorous review pass
  "receiving-code-review", // work the fix loop on returned findings
  "adversarial-review", // break the change before it ships
  "named-persona-adversarial-review", // the persona panel — several senior lenses in turn
  "code-review-format", // consistent finding format
  // brainstorm → spec → rd
  "brainstorming", // brainstorm stage — turn the idea into a design
  "grilling", // …and its deep pass: interview until nothing is left to decide
  "writing-plans", // spec + rd stages — design doc / task breakdown
  "to-tickets", // rd stage — slice the plan into tracer bullets with blocking edges
  // impl stage
  "test-driven-development", // failing test → minimal code → refactor
  "executing-plans", // work the plan step by step
  "implement", // agree the seams, then build across them
  "surgical-change", // the task's repo belongs to someone else — change only what it needs
  "subagent-driven-development", // fan work out to subagents when it fits
  "using-git-worktrees", // referenced by the plan/execute skills above
  "using-superpowers", // ditto — how the method-skills fit together
  // qa stage
  "verification-before-completion", // prove it works before calling done
  "canary-verify", // read the diff → which user-facing flows are at risk
  "adversarial-audit", // try to break limits/pricing/quotas on a web app
  // pr / done stage
  "finishing-a-development-branch", // wrap up + land the branch cleanly
  "pr-description-format", // the PR text Loom writes
  // cross-cutting
  "systematic-debugging", // any stage that hits a bug
  "focused-fix", // …and a bug task where the whole module needs repairing
  "api-design-reviewer", // review pass for a change that moves a public contract
  "natural-language-response", // human-readable output (matches the session rules)
];

/**
 * Where the shipped skills live, across the ways Loom runs. The package layout
 * (src for tests, dist when published) puts them three levels up — but a
 * `bun build --compile` binary reports a virtual path for its own module, so
 * there the skills sit next to the executable instead. Getting this wrong is
 * silent: installBundledSkills skips a skill whose source isn't there.
 */
export function resolveSkillsDir(env: {
  moduleDir: string;
  exeDir: string;
  cwd: string;
  exists: (p: string) => boolean;
}): string {
  const candidates = [
    join(env.moduleDir, "../../../skills"), // node dist / src checkout
    join(env.exeDir, "skills"), // compiled single binary
    join(env.cwd, "skills"), // running from the package root
  ];
  return candidates.find(env.exists) ?? candidates[0];
}

/** The package's bundled skills directory for THIS process. */
export function bundledSkillsDir(): string {
  return resolveSkillsDir({
    moduleDir: dirname(fileURLToPath(import.meta.url)),
    exeDir: dirname(process.execPath),
    cwd: process.cwd(),
    exists: existsSync,
  });
}

/** The user's global skills directory (where Claude Code reads skills). */
export function userSkillsDir(): string {
  return join(homedir(), ".claude", "skills");
}

export interface SkillsInstallResult {
  installed: string[];
  skipped: string[];
}

/**
 * Copy each bundled skill into the target skills dir, skipping any that already
 * exist (never clobber a user's own skill of the same name). Defensive: a copy
 * failure on one skill doesn't stop the others. Idempotent — safe to re-run.
 */
export function installBundledSkills(
  target: string = userSkillsDir(),
  source: string = bundledSkillsDir(),
): SkillsInstallResult {
  const installed: string[] = [];
  const skipped: string[] = [];
  for (const name of BUNDLED_SKILLS) {
    const dest = join(target, name);
    const src = join(source, name);
    if (existsSync(dest) || !existsSync(src)) {
      skipped.push(name);
      continue;
    }
    try {
      copyDir(src, dest);
      installed.push(name);
    } catch {
      skipped.push(name);
    }
  }
  return { installed, skipped };
}

function copyDir(src: string, dest: string): void {
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src)) {
    const s = join(src, entry);
    const d = join(dest, entry);
    if (statSync(s).isDirectory()) copyDir(s, d);
    else copyFileSync(s, d);
  }
}

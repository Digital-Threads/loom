import type { DetectSpec, RecipeStep, InstallRecipe } from "../plugins/contract.js";
import type { InstallDeps } from "./types.js";
import type { RecipeCtx } from "./recipe.js";
import { detect, runRecipe } from "./recipe.js";
import { validateManifest } from "../plugins/manifest.js";
import tokenPilotManifest from "../plugins/token-pilot/plugin.json" with { type: "json" };
import taskJournalManifest from "../plugins/task-journal/plugin.json" with { type: "json" };

// One thing the onboarding auto-installer can install: a system tool (cargo,
// claude) or a bundled plugin (token-pilot, task-journal). `why` is shown in the
// UI so the user understands what each piece is for. `requires` lists unit ids
// that must be present first (a plugin that needs cargo/claude).
export interface InstallUnit {
  id: string;
  title: string;
  why: string;
  detect: DetectSpec;
  steps: RecipeStep[];
  /** Steps run when the unit is ALREADY present, to refresh it to the latest
   *  (e.g. `claude plugin update`). Omit → an already-present unit is just
   *  skipped. So Loom keeps its mandatory plugins current, not only installs
   *  the missing ones. */
  update?: RecipeStep[];
  requires?: string[];
}

// A claude plugin's "update" step: refresh it to the marketplace's latest. The
// command is a no-op when already current, so it's safe to run every onboarding.
// Refreshing a plugin is best-effort: `claude plugin update` fails when the
// plugin is present at a different scope (project, not user), already current, or
// offline — none of which should fail onboarding, since the plugin IS installed.
// Marked optional so a failed update is a warning, not a hard failure (loom-isd).
const pluginUpdate = (ref: string): RecipeStep[] => [{ cmd: "claude", args: ["plugin", "update", ref], optional: true }];

// Pull a bundled plugin's install recipe straight from its plugin.json — the
// single source of truth, so we never duplicate the steps here.
function pluginRecipe(raw: unknown): InstallRecipe {
  const v = validateManifest(raw);
  if (!v.ok || !v.manifest.install) throw new Error("invalid bundled plugin manifest");
  return v.manifest.install;
}

const tokenPilot = pluginRecipe(tokenPilotManifest);
const taskJournal = pluginRecipe(taskJournalManifest);

// Ordered: system tools first (they are prerequisites), then the plugins that
// build on them. task-journal installs prebuilt binaries from its GitHub release
// (no Rust toolchain) plus the claude plugin (loom-hwfu).
export const INSTALL_UNITS: InstallUnit[] = [
  {
    id: "claude",
    title: "Claude Code CLI",
    why: "Runs the AI agent that powers every task in Loom.",
    detect: { probe: { cmd: "which", args: ["claude"] } },
    steps: [{ cmd: "npm", args: ["install", "-g", "@anthropic-ai/claude-code"] }],
  },
  {
    id: "token-pilot",
    title: "Token Pilot",
    why: "Token-efficient code reading so the agent uses far fewer tokens.",
    detect: tokenPilot.detect,
    steps: tokenPilot.install,
    update: pluginUpdate("token-pilot@token-pilot"),
    requires: ["claude"], // its steps call `claude plugin add/install`
  },
  {
    id: "task-journal",
    title: "Task Journal",
    why: "Persistent task memory that survives across sessions.",
    detect: taskJournal.detect,
    steps: taskJournal.install,
    update: pluginUpdate("task-journal@task-journal"),
    requires: ["claude"],
  },
  // Loom installs a plugin ONLY for something that cannot travel inside the npm
  // package — a binary or an MCP server. Everything a stage prompt names is a
  // skill we ship ourselves (skills/, see skills/README.md), so the pipeline
  // works on a machine that has no plugins at all. caveman / qa-skills / canary /
  // superpowers used to be installed here; their skills are vendored instead.
  {
    id: "context-mode",
    title: "Context Mode",
    why: "Context-management tools Token Pilot uses to keep the agent's context lean.",
    detect: { probe: { cmd: "claude", args: ["plugin", "list"] }, presenceMatch: "context-mode@context-mode" },
    steps: [
      { cmd: "claude", args: ["plugin", "marketplace", "add", "https://github.com/mksglu/context-mode"] },
      { cmd: "claude", args: ["plugin", "install", "--scope", "{scope}", "context-mode@context-mode"], scoped: true },
    ],
    update: pluginUpdate("context-mode@context-mode"),
    requires: ["claude"],
  },
  // The one thing browser QA needs that cannot be an npm file in this package:
  // a browser. `playwright-cli` describes its own commands (`--help`), so the QA
  // stage drives it directly — no skill in between. Chromium only: the stage
  // exercises this change's flows, it does not certify cross-browser support,
  // and the other two engines would triple the download.
  //
  // `install-browser`, NOT `install` — the latter only initialises a workspace
  // (and writes a config file into whatever directory it runs from), so it would
  // report success while leaving no browser on disk. Downloading the browser is
  // optional: a machine with no network still gets a working Loom, and the QA
  // prompt makes the agent say the browser part was skipped. It also runs as the
  // `update` step, so a machine that has the CLI but never got a browser retries
  // on the next onboarding instead of being skipped forever.
  {
    id: "playwright",
    title: "Playwright (browser QA)",
    why: "Drives a real browser so the QA stage can walk a web app's flows.",
    detect: { probe: { cmd: "which", args: ["playwright-cli"] } },
    steps: [
      { cmd: "npm", args: ["install", "-g", "@playwright/cli@latest"] },
      { cmd: "playwright-cli", args: ["install-browser", "chromium"], optional: true },
    ],
    update: [{ cmd: "playwright-cli", args: ["install-browser", "chromium"], optional: true }],
  },
];

// One progress event emitted as the plan runs. The SSE route forwards these to
// the browser; tests collect them to assert the sequence.
export type InstallEvent =
  | { kind: "step"; id: string; title: string; why: string; state: "installing" }
  | { kind: "step"; id: string; title: string; state: "done" | "skipped" | "failed"; message?: string }
  | { kind: "done"; installed: string[]; failed: string[]; skipped: string[] };

export interface InstallSummary { installed: string[]; failed: string[]; skipped: string[]; }

// Keep error text short and free of newlines so a failed step reads as one line.
function trimErr(msg?: string): string {
  const s = (msg ?? "install failed").replace(/\s+/g, " ").trim();
  return s.length > 300 ? `…${s.slice(-300)}` : s;
}

// Runs the units in order. Idempotent: detect() before each — already-present
// units are skipped, not reinstalled. A unit whose prerequisites are not yet
// available is skipped with a "needs X" reason. A failed step is reported but
// does NOT stop the run (independent units still install). Never throws.
export async function runInstallPlan(
  units: InstallUnit[],
  deps: InstallDeps,
  emit: (e: InstallEvent) => void | Promise<void>,
  ctx: RecipeCtx = { scope: "user" },
): Promise<InstallSummary> {
  const available = new Set<string>();
  const installed: string[] = [];
  const failed: string[] = [];
  const skipped: string[] = [];

  for (const u of units) {
    if (detect(u.detect, deps).installed) {
      available.add(u.id);
      // Already present: refresh it to the latest if the unit knows how (plugins),
      // otherwise just skip (system tools). This keeps mandatory plugins current
      // instead of leaving a stale version in place.
      if (u.update?.length) {
        await emit({ kind: "step", id: u.id, title: u.title, why: u.why, state: "installing" });
        const upd = runRecipe(u.update, ctx, deps);
        if (upd.ok) {
          installed.push(u.id);
          await emit({ kind: "step", id: u.id, title: u.title, state: "done", message: "updated to latest" });
        } else {
          failed.push(u.id);
          await emit({ kind: "step", id: u.id, title: u.title, state: "failed", message: trimErr(upd.error) });
        }
      } else {
        skipped.push(u.id);
        await emit({ kind: "step", id: u.id, title: u.title, state: "skipped", message: "already installed" });
      }
      continue;
    }
    const missingReq = (u.requires ?? []).filter((r) => !available.has(r));
    if (missingReq.length) {
      skipped.push(u.id);
      await emit({ kind: "step", id: u.id, title: u.title, state: "skipped", message: `needs ${missingReq.join(", ")}` });
      continue;
    }
    await emit({ kind: "step", id: u.id, title: u.title, why: u.why, state: "installing" });
    const res = runRecipe(u.steps, ctx, deps);
    if (res.ok) {
      available.add(u.id);
      installed.push(u.id);
      // Surface a partial-success warning (optional step failed) and any
      // interactive step the recipe handed back instead of running.
      const notes: string[] = [];
      if (res.warning) notes.push(res.warning);
      if (res.manual?.length) notes.push(`${res.manual.length} manual step(s) still needed`);
      await emit({ kind: "step", id: u.id, title: u.title, state: "done", message: notes.join("; ") || undefined });
    } else {
      failed.push(u.id);
      await emit({ kind: "step", id: u.id, title: u.title, state: "failed", message: trimErr(res.error) });
    }
  }

  await emit({ kind: "done", installed, failed, skipped });
  return { installed, failed, skipped };
}

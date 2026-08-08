// L6.4 — default QA checks for the host: turn resolved flow keys (tests/build/…)
// into real commands run in the task's repo. Pure mapping + injected runner so
// it's testable without a shell. Keys with no backing script are reported as
// skipped (ok) rather than failing — QA fails only on a real failing command.

import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { QaCheck } from "../layers/quality/index.js";

/** Run a command in a directory; never throws — captures exit + combined output.
 *  ASYNC (execFile, not execFileSync): the QA stage runs the repo's full test
 *  suite + build, which can take minutes — a sync call would block the server's
 *  event loop and freeze every other request until it finished. */
export type ShRun = (cmd: string, args: string[], cwd: string) => Promise<{ code: number; output: string }>;

/** Hard ceiling per QA command. The suite/build can take minutes, but a command
 *  that runs past this is a hang (a watch mode, a wedged test, a prompt) — without
 *  a cap it parks the whole task forever (seen: a 45-min stuck qa). On timeout the
 *  child is SIGKILLed and the check is reported as a failure, not left hanging. */
export const QA_CMD_TIMEOUT_MS = 12 * 60_000;

/** Shell convention for "command not found". A check that exits with it could not
 *  run at all, so it is reported as skipped rather than failed. */
export const TOOL_MISSING = 127;

const defaultSh: ShRun = (cmd, args, cwd) =>
  new Promise((resolve) => {
    execFile(
      cmd,
      args,
      { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: QA_CMD_TIMEOUT_MS, killSignal: "SIGKILL" },
      (err, stdout, stderr) => {
        if (!err) return resolve({ code: 0, output: stdout });
        const e = err as { code?: number; killed?: boolean };
        const out = `${stdout ?? ""}${stderr ?? ""}`;
        if (e.killed === true) {
          // Killed by the timeout — surface it clearly so QA fails loud, not silent.
          return resolve({ code: 124, output: `${out}\n[QA: '${cmd} ${args.join(" ")}' exceeded ${QA_CMD_TIMEOUT_MS / 60_000}m and was killed — treated as a failure (likely a hang).]` });
        }
        // The toolchain isn't installed on this machine (spawn ENOENT). That is
        // "cannot verify", NOT "the code is broken" — report the shell's standard
        // 127 so the caller can skip instead of failing the stage forever.
        if ((e as { code?: unknown }).code === "ENOENT") return resolve({ code: TOOL_MISSING, output: `${cmd}: command not found` });
        resolve({ code: typeof e.code === "number" ? e.code : 1, output: out });
      },
    );
  });

function readScripts(repoRoot: string): Record<string, string> {
  const p = join(repoRoot, "package.json");
  if (!existsSync(p)) return {};
  try {
    return (JSON.parse(readFileSync(p, "utf8")).scripts as Record<string, string>) ?? {};
  } catch {
    return {};
  }
}

/** Detect the package manager from the repo's lockfile (default npm). */
export function detectPackageManager(
  repoRoot: string,
  exists: (p: string) => boolean = (p) => existsSync(p),
): "bun" | "pnpm" | "yarn" | "npm" {
  if (exists(join(repoRoot, "bun.lockb")) || exists(join(repoRoot, "bun.lock"))) return "bun";
  if (exists(join(repoRoot, "pnpm-lock.yaml"))) return "pnpm";
  if (exists(join(repoRoot, "yarn.lock"))) return "yarn";
  return "npm";
}

export interface ToolchainCmd {
  cmd: string;
  args: string[];
}

export interface Toolchain {
  /** Ecosystem id, used in the skipped/why text so the user sees what was probed. */
  id: "rust" | "go" | "python" | "maven" | "gradle" | "make";
  build?: ToolchainCmd;
  test?: ToolchainCmd;
}

/** Non-npm toolchains, probed in order. A repo carrying a package.json keeps the
 *  script-based path — this is the fallback that makes the impl-verify gate REAL
 *  on repos Loom previously could not check at all. That hole is not theoretical:
 *  a dogfood run had the agent report "cargo test 310/310 passed" on a clean
 *  worktree, and because every check silently skipped, the vacuous pass carried an
 *  empty branch all the way to a PR.
 *  Marker files only — no command is run to detect, so detection stays pure. */
const TOOLCHAINS: Array<{ id: Toolchain["id"]; markers: string[]; build?: ToolchainCmd; test?: ToolchainCmd }> = [
  { id: "rust", markers: ["Cargo.toml"], build: { cmd: "cargo", args: ["build"] }, test: { cmd: "cargo", args: ["test"] } },
  { id: "go", markers: ["go.mod"], build: { cmd: "go", args: ["build", "./..."] }, test: { cmd: "go", args: ["test", "./..."] } },
  // Maven/Gradle `test` compiles first, so there is no separate build check —
  // a build-only pass would just run the same work twice.
  { id: "maven", markers: ["pom.xml"], test: { cmd: "mvn", args: ["-B", "-q", "test"] } },
  { id: "gradle", markers: ["build.gradle", "build.gradle.kts"], build: { cmd: "./gradlew", args: ["assemble"] }, test: { cmd: "./gradlew", args: ["test"] } },
  // Python has no universal build step; the test runner is the verification.
  { id: "python", markers: ["pyproject.toml", "setup.py", "setup.cfg", "tox.ini"], test: { cmd: "python3", args: ["-m", "pytest", "-q"] } },
];

/** Resolve the repo's non-npm toolchain from its marker files, or null when none
 *  matches. A Makefile counts only when it actually declares the target we'd run,
 *  so we never invoke `make test` on a Makefile that has no such rule. */
export function detectToolchain(
  repoRoot: string,
  exists: (p: string) => boolean = (p) => existsSync(p),
  readText: (p: string) => string = (p) => readFileSync(p, "utf8"),
): Toolchain | null {
  for (const t of TOOLCHAINS) {
    if (t.markers.some((m) => exists(join(repoRoot, m)))) return { id: t.id, build: t.build, test: t.test };
  }
  const makefile = join(repoRoot, "Makefile");
  if (exists(makefile)) {
    let body = "";
    try { body = readText(makefile); } catch { body = ""; }
    const hasTarget = (name: string) => new RegExp(`^${name}:`, "m").test(body);
    const mk: Toolchain = { id: "make" };
    if (hasTarget("build")) mk.build = { cmd: "make", args: ["build"] };
    if (hasTarget("test")) mk.test = { cmd: "make", args: ["test"] };
    if (mk.build || mk.test) return mk;
  }
  return null;
}

const MAX_OUTPUT = 4000;
const clip = (s: string) => (s.length > MAX_OUTPUT ? `${s.slice(0, MAX_OUTPUT)}\n… (truncated)` : s);

export interface QaCheckEnv {
  repoRoot: string;
  sh?: ShRun;
  scripts?: Record<string, string>;
  pm?: "bun" | "pnpm" | "yarn" | "npm";
  /** Non-npm toolchain override (tests). `null` forces the npm-only behaviour. */
  toolchain?: Toolchain | null;
}

/** Build runnable QA checks for the resolved flow keys. */
export function buildQaChecks(keys: string[], env: QaCheckEnv): QaCheck[] {
  const sh = env.sh ?? defaultSh;
  const scripts = env.scripts ?? readScripts(env.repoRoot);
  const pm = env.pm ?? detectPackageManager(env.repoRoot);
  const skipped = (key: string, why: string): QaCheck => ({
    key,
    run: async () => ({ ok: true, output: `skipped: ${why}` }),
  });
  // A repo with package.json scripts keeps the npm path (richer: it also picks up
  // test:web). Only when the requested script is absent do we fall back to the
  // repo's real toolchain, so mixed repos (a Node host with a Rust sidecar) behave
  // exactly as before.
  const toolchain = env.toolchain !== undefined ? env.toolchain : detectToolchain(env.repoRoot);
  /** Run a toolchain command; a missing binary is "not verified", not a failure. */
  const toolCheck = (key: string, c: ToolchainCmd, id: string): QaCheck => ({
    key,
    run: async () => {
      const r = await sh(c.cmd, c.args, env.repoRoot);
      if (r.code === TOOL_MISSING) return { ok: true, output: `skipped: ${id} detected but \`${c.cmd}\` is not on PATH — ${key} NOT verified` };
      return { ok: r.code === 0, output: clip(r.output) };
    },
  });
  /** The toolchain's stand-in for an npm script, when the repo has neither. */
  const fallback = (key: string, pick: (t: Toolchain) => ToolchainCmd | undefined, why: string): QaCheck => {
    const c = toolchain ? pick(toolchain) : undefined;
    return c && toolchain ? toolCheck(key, c, toolchain.id) : skipped(key, why);
  };
  const script = (key: string, name: string): QaCheck => {
    if (!scripts[name]) return fallback(key, (t) => (name === "build" ? t.build : t.test), `no "${name}" script in package.json and no known toolchain in the repo`);
    // Always `run <script>` so we execute the package.json script. `bun test`
    // (and only bun) would otherwise launch Bun's OWN test runner instead of the
    // project's "test" script — e.g. a vitest project fails spuriously. `npm/
    // pnpm/yarn run test` are equivalent to their bare `test`, so this is safe.
    const args = ["run", name];
    return {
      key,
      run: async () => {
        const r = await sh(pm, args, env.repoRoot);
        return { ok: r.code === 0, output: clip(r.output) };
      },
    };
  };

  // The "tests" pass runs the package's `test` script AND, when present, `test:web`
  // — a separate browser/jsdom suite that the root `test` (e.g. vitest excluding
  // web/**) does NOT cover. Without this, UI-only changes pass QA unverified
  // (their component tests are never run). Fails if EITHER suite fails.
  const testsCheck = (): QaCheck => {
    const subs = [["host", "test"], ["web", "test:web"]].filter(([, name]) => scripts[name]) as Array<[string, string]>;
    if (!subs.length) return fallback("tests", (t) => t.test, `no "test" script in package.json and no known toolchain in the repo`);
    return {
      key: "tests",
      run: async () => {
        const parts: string[] = [];
        let ok = true;
        for (const [label, name] of subs) {
          const r = await sh(pm, ["run", name], env.repoRoot);
          ok = ok && r.code === 0;
          parts.push(`[${label}] ${clip(r.output)}`);
        }
        return { ok, output: parts.join("\n\n") };
      },
    };
  };

  return keys.map((key) => {
    if (key === "tests") return testsCheck();
    if (key === "build") return script("build", "build");
    if (key === "browser") return skipped(key, "browser checks need a canary connector (not configured)");
    return skipped(key, "no default runner for this pass");
  });
}

import { describe, it, expect } from "vitest";
import { buildQaChecks, detectPackageManager, detectToolchain, TOOL_MISSING } from "../../../src/core/quality/default-qa-checks.js";
import { runQa } from "../../../src/core/quality/qa-runner.js";

describe("default QA checks", () => {
  it("runs the repo's test/build scripts via the detected package manager", async () => {
    const calls: Array<[string, string[]]> = [];
    const sh = async (cmd: string, args: string[]) => {
      calls.push([cmd, args]);
      return { code: 0, output: "ok" };
    };
    const checks = buildQaChecks(["tests", "build"], {
      repoRoot: "/repo",
      sh,
      pm: "pnpm",
      scripts: { test: "vitest", build: "tsc" },
    });
    const res = await runQa(checks);
    expect(res.passed).toBe(true);
    expect(calls).toEqual([
      ["pnpm", ["run", "test"]],
      ["pnpm", ["run", "build"]],
    ]);
  });

  it("runs BOTH host and web test suites when test:web exists (qa-web-gap)", async () => {
    const calls: Array<[string, string[]]> = [];
    const sh = async (cmd: string, args: string[]) => { calls.push([cmd, args]); return { code: 0, output: "ok" }; };
    const checks = buildQaChecks(["tests"], { repoRoot: "/repo", sh, pm: "npm", scripts: { test: "vitest run", "test:web": "cd web && vitest run" } });
    const res = await runQa(checks);
    expect(res.passed).toBe(true);
    expect(calls).toEqual([["npm", ["run", "test"]], ["npm", ["run", "test:web"]]]); // host + web
  });

  it("fails QA when the web suite fails even if host tests pass (qa-web-gap)", async () => {
    const sh = async (_cmd: string, args: string[]) => ({ code: args[1] === "test:web" ? 1 : 0, output: args[1] === "test:web" ? "web boom" : "host ok" });
    const checks = buildQaChecks(["tests"], { repoRoot: "/repo", sh, scripts: { test: "vitest", "test:web": "x" } });
    const res = await runQa(checks);
    expect(res.passed).toBe(false);
    expect(res.results[0].output).toContain("web boom");
  });

  it("a failing command fails QA and keeps the output", async () => {
    const sh = async () => ({ code: 1, output: "1 test failed" });
    const checks = buildQaChecks(["tests"], { repoRoot: "/repo", sh, scripts: { test: "vitest" } });
    const res = await runQa(checks);
    expect(res.passed).toBe(false);
    expect(res.results[0].output).toContain("1 test failed");
  });

  it("skips (does not fail) a key with no backing script", async () => {
    const checks = buildQaChecks(["tests", "build", "browser", "custom:simplify"], {
      repoRoot: "/repo",
      sh: async () => ({ code: 99, output: "should not run" }),
      scripts: {},
    });
    const res = await runQa(checks);
    expect(res.passed).toBe(true);
    expect(res.results.every((r) => r.output?.startsWith("skipped:"))).toBe(true);
  });

  it("detects the package manager from the lockfile", () => {
    const ends = (suffix: string) => (p: string) => p.endsWith(suffix);
    expect(detectPackageManager("/r", ends("bun.lockb"))).toBe("bun");
    expect(detectPackageManager("/r", ends("pnpm-lock.yaml"))).toBe("pnpm");
    expect(detectPackageManager("/r", ends("yarn.lock"))).toBe("yarn");
    expect(detectPackageManager("/r", () => false)).toBe("npm");
  });
});

describe("non-npm toolchains (impl-verify must not be vacuous off npm)", () => {
  const ends = (suffix: string) => (p: string) => p.endsWith(suffix);

  it("detects rust and go from their marker files", () => {
    expect(detectToolchain("/r", ends("Cargo.toml"))).toEqual({
      id: "rust",
      build: { cmd: "cargo", args: ["build"] },
      test: { cmd: "cargo", args: ["test"] },
    });
    expect(detectToolchain("/r", ends("go.mod"))?.test).toEqual({ cmd: "go", args: ["test", "./..."] });
  });

  it("returns null when nothing is recognised", () => {
    expect(detectToolchain("/r", () => false)).toBeNull();
  });

  it("uses a Makefile only for targets it actually declares", () => {
    const tc = detectToolchain("/r", ends("Makefile"), () => "all:\n\techo hi\ntest:\n\techo t\n");
    expect(tc).toEqual({ id: "make", test: { cmd: "make", args: ["test"] } }); // no build target → no build check
    expect(detectToolchain("/r", ends("Makefile"), () => "all:\n\techo hi\n")).toBeNull(); // neither target → not a toolchain
  });

  it("runs the toolchain's commands when package.json has no such script", async () => {
    const calls: Array<[string, string[]]> = [];
    const sh = async (cmd: string, args: string[]) => { calls.push([cmd, args]); return { code: 0, output: "310 passed" }; };
    const checks = buildQaChecks(["build", "tests"], {
      repoRoot: "/repo",
      sh,
      scripts: {},
      toolchain: { id: "rust", build: { cmd: "cargo", args: ["build"] }, test: { cmd: "cargo", args: ["test"] } },
    });
    const res = await runQa(checks);
    expect(res.passed).toBe(true);
    expect(calls).toEqual([["cargo", ["build"]], ["cargo", ["test"]]]);
  });

  it("FAILS when the toolchain's tests fail — the hole that let a hallucinated impl through", async () => {
    const sh = async () => ({ code: 101, output: "test tokens::refresh ... FAILED" });
    const checks = buildQaChecks(["tests"], {
      repoRoot: "/repo",
      sh,
      scripts: {},
      toolchain: { id: "rust", test: { cmd: "cargo", args: ["test"] } },
    });
    const res = await runQa(checks);
    expect(res.passed).toBe(false);
    expect(res.results[0].output).toContain("FAILED");
  });

  it("treats a toolchain binary that is not installed as unverified, not failed", async () => {
    const sh = async () => ({ code: TOOL_MISSING, output: "cargo: command not found" });
    const checks = buildQaChecks(["tests"], {
      repoRoot: "/repo",
      sh,
      scripts: {},
      toolchain: { id: "rust", test: { cmd: "cargo", args: ["test"] } },
    });
    const res = await runQa(checks);
    expect(res.passed).toBe(true); // must not park the stage forever on a machine without the toolchain
    expect(res.results[0].output).toContain("NOT verified");
  });

  it("keeps the npm path when a script exists, even with a toolchain present", async () => {
    const calls: Array<[string, string[]]> = [];
    const sh = async (cmd: string, args: string[]) => { calls.push([cmd, args]); return { code: 0, output: "ok" }; };
    const checks = buildQaChecks(["tests"], {
      repoRoot: "/repo",
      sh,
      pm: "npm",
      scripts: { test: "vitest" },
      toolchain: { id: "rust", test: { cmd: "cargo", args: ["test"] } },
    });
    await runQa(checks);
    expect(calls).toEqual([["npm", ["run", "test"]]]); // a Node host with a Rust sidecar behaves as before
  });
});

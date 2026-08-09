import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveSkillsDir } from "../../../src/core/install/bundled-skills.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");

// The skills only reach a user if they are BOTH packaged next to the app and
// findable at runtime. The compiled binary breaks both assumptions: `bun build
// --compile` gives import.meta.url a virtual path, and the release tarball only
// contained the binary and web/dist — so every vendored skill was silently
// skipped on all three platforms.
describe("shipping the bundled skills", () => {
  it("finds them next to the executable when the module path is virtual", () => {
    const exeDir = "/opt/loom";
    const found = resolveSkillsDir({
      moduleDir: "/$bunfs/root", // what a compiled binary reports
      exeDir,
      cwd: "/somewhere/else",
      exists: (p: string) => p === join(exeDir, "skills"),
    });
    expect(found).toBe(join(exeDir, "skills"));
  });

  it("still prefers the package layout when running from node dist", () => {
    const pkg = "/app/node_modules/@digital-threads/loom/dist/core/install";
    const found = resolveSkillsDir({
      moduleDir: pkg,
      exeDir: "/usr/bin",
      cwd: "/app",
      exists: (p: string) => p === join(pkg, "../../../skills"),
    });
    expect(found).toBe(join(pkg, "../../../skills"));
  });

  it("falls back to the first candidate rather than returning nothing", () => {
    const found = resolveSkillsDir({ moduleDir: "/m", exeDir: "/e", cwd: "/c", exists: () => false });
    expect(found).toBe(join("/m", "../../../skills"));
  });

  it("the release build packages the skills alongside the binary", () => {
    const workflow = readFileSync(join(ROOT, ".github/workflows/release.yml"), "utf8");
    expect(workflow).toMatch(/cp -r skills release\/skills|release\/skills/);
    const compile = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts.compile as string;
    expect(compile).toContain("skills");
  });
});

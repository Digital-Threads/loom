import { describe, it, expect } from "vitest";
import { readdirSync, existsSync, readFileSync, statSync } from "node:fs";
import type { Dirent } from "node:fs";
import { join } from "node:path";
import { bundledSkillsDir } from "../../../src/core/install/bundled-skills.js";

// loom-gyp1 — Loom redistributes skills it did not write (they ship in the npm
// package). Every skill directory must therefore declare where it came from and
// under what licence, and a third-party one must carry that licence's text.
// The convention is documented in skills/README.md.

interface VendorMeta {
  skill?: unknown;
  source?: unknown;
  sourceUrl?: unknown;
  version?: unknown;
  license?: unknown;
  author?: unknown;
  adapted?: unknown;
}

/** Loom's own skills — covered by the package's licence, no separate file. */
const FIRST_PARTY = "loom";

const skillDirs = (): string[] => {
  const root = bundledSkillsDir();
  return readdirSync(root).filter((n) => statSync(join(root, n)).isDirectory());
};

/** Every file in a skill package, recursively. */
const filesUnder = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e: Dirent) =>
    e.isDirectory() ? filesUnder(join(dir, e.name)) : [join(dir, e.name)],
  );

const metaOf = (name: string): VendorMeta =>
  JSON.parse(readFileSync(join(bundledSkillsDir(), name, "VENDOR.json"), "utf8")) as VendorMeta;

describe("vendored skills", () => {
  it("every shipped skill declares its provenance in VENDOR.json", () => {
    for (const name of skillDirs()) {
      const path = join(bundledSkillsDir(), name, "VENDOR.json");
      expect(existsSync(path), `${name}: VENDOR.json missing`).toBe(true);
      const m = metaOf(name);
      expect(m.skill, `${name}: skill must match the directory`).toBe(name);
      expect(typeof m.source === "string" && m.source.length > 0, `${name}: source required`).toBe(true);
      expect(typeof m.license === "string" && m.license.length > 0, `${name}: license required`).toBe(true);
      expect(typeof m.author === "string" && m.author.length > 0, `${name}: author required`).toBe(true);
    }
  });

  it("a third-party skill ships the licence text it was given under", () => {
    for (const name of skillDirs()) {
      if (metaOf(name).source === FIRST_PARTY) continue;
      expect(existsSync(join(bundledSkillsDir(), name, "LICENSE")), `${name}: LICENSE missing`).toBe(true);
    }
  });

  // A vendored body that says "use superpowers:writing-plans" sends the agent to
  // the plugin, not to the copy Loom ships — so on a machine without that plugin
  // the instruction dead-ends. Bundled skills reference each other by bare name.
  it("no skill body defers to a plugin-namespaced skill", () => {
    const PLUGIN_REF = /\b(superpowers|qa-skills|canary|caveman|context-mode|mattpocock-skills|engineering-skills|engineering-advanced-skills):[a-z][a-z0-9-]*/g;
    for (const name of skillDirs()) {
      for (const file of filesUnder(join(bundledSkillsDir(), name))) {
        const hits = readFileSync(file, "utf8").match(PLUGIN_REF) ?? [];
        expect(hits, `${name}: ${file.split("/").pop()} defers to ${hits.join(", ")}`).toEqual([]);
      }
    }
  });

  // Trimming a vendored skill is fine until you cut a file its SKILL.md reads at
  // runtime — adversarial-review aborts outright without references/runner.md,
  // and nothing but a real run would have shown it.
  it("every file a SKILL.md points at is actually shipped", () => {
    const REF = /\breferences\/[a-z0-9._-]+\.[a-z]+/gi;
    for (const name of skillDirs()) {
      const dir = join(bundledSkillsDir(), name);
      const body = readFileSync(join(dir, "SKILL.md"), "utf8");
      for (const ref of new Set(body.match(REF) ?? [])) {
        expect(existsSync(join(dir, ref)), `${name}: SKILL.md needs ${ref}, which is not bundled`).toBe(true);
      }
    }
  });

  it("an adapted copy says why it diverges from upstream", () => {
    for (const name of skillDirs()) {
      const adapted = metaOf(name).adapted;
      if (adapted === undefined) continue;
      expect(typeof adapted === "string" && adapted.length > 10, `${name}: adapted needs a reason`).toBe(true);
    }
  });
});

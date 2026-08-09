import { describe, it, expect } from "vitest";
import { readdirSync, existsSync, readFileSync, statSync } from "node:fs";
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

  it("an adapted copy says why it diverges from upstream", () => {
    for (const name of skillDirs()) {
      const adapted = metaOf(name).adapted;
      if (adapted === undefined) continue;
      expect(typeof adapted === "string" && adapted.length > 10, `${name}: adapted needs a reason`).toBe(true);
    }
  });
});

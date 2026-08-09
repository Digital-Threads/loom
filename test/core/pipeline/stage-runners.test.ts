import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore, createTask, getTask, getStages } from "../../../src/core/store/db.js";
import { completeStage } from "../../../src/core/pipeline/engine.js";
import { latestArtifact, getChatMessages } from "../../../src/core/store/artifacts.js";
import { setSetting } from "../../../src/core/store/settings.js";
import {
  runAnalysis,
  brainstormTurn,
  brainstormPrompt,
  summarizeBrainstorm,
  runAutoBrainstorm,
  BRAINSTORM_MAX_ROUNDS,
  BRAINSTORM_READY,
  draftSpec,
  reviseSpec,
  acceptSpec,
} from "../../../src/core/pipeline/stage-runners.js";
import type Database from "better-sqlite3";

let dir: string;
let db: Database.Database;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "loom-sr-"));
  db = openStore(join(dir, "s.db"));
  createTask(db, { id: "t1", title: "Refund" });
});
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });

describe("L12.1 runAnalysis", () => {
  it("classifies + sets a validated route, persists an artifact", async () => {
    const agent = async () => '{"class":"bug","route":["analysis","impl","review","qa","done","BOGUS"]}';
    const r = await runAnalysis(db, "t1", "fix the refund crash", agent);
    expect(r.class).toBe("bug");
    expect(r.route).toEqual(["analysis", "impl", "review", "qa", "done"]); // BOGUS filtered
    expect(JSON.parse(getTask(db, "t1")!.route!)).toEqual(r.route);
    expect(latestArtifact(db, "t1", "analysis")).toBeDefined();
  });
  it("reconciles stage rows to a shorter route — dropped stages are skipped (loom-kk00)", async () => {
    // createTask seeds all 9 stages; analysis re-routes to a chore, dropping
    // brainstorm/spec/rd. Those rows must become "skipped" so the engine's
    // pending-walk passes over them — else the route change is cosmetic and the
    // pipeline still runs the dropped stages.
    const agent = async () => '{"class":"chore","route":["analysis","impl","review","qa","pr","done"]}';
    await runAnalysis(db, "t1", "trivial config tweak", agent);
    const byKey = Object.fromEntries(getStages(db, "t1").map((s) => [s.stage_key, s.status]));
    expect(byKey.brainstorm).toBe("skipped");
    expect(byKey.spec).toBe("skipped");
    expect(byKey.rd).toBe("skipped");
    expect(byKey.impl).toBe("pending");
    // completing analysis jumps straight to impl — the skipped stages are passed over.
    expect(completeStage(db, "t1", "analysis")).toBe("impl");
  });
  it("falls back to the full route on bad agent output", async () => {
    const r = await runAnalysis(db, "t1", "x", async () => "not json");
    expect(r.route.length).toBeGreaterThan(0);
  });
  it("keeps the human prose analysis and parses the trailing JSON line", async () => {
    const out = 'This is a chore: tidy the greet() helper in src/greet.ts. Low risk.\n{ "class": "chore", "route": ["analysis","impl","review","qa","done"] }';
    const r = await runAnalysis(db, "t1", "tidy greet", async () => out);
    expect(r.class).toBe("chore"); // parsed from the trailing JSON
    expect(r.route).toEqual(["analysis", "impl", "review", "qa", "done"]);
    expect(latestArtifact(db, "t1", "analysis")!.content).toContain("tidy the greet()"); // prose stored, not just JSON
  });
});

describe("L12.2 brainstorm", () => {
  it("records user + agent turns and summarises to an accepted artifact", async () => {
    let n = 0;
    const agent = async () => `question ${++n}?`;
    await brainstormTurn(db, "t1", agent); // opening question
    await brainstormTurn(db, "t1", agent, "my answer"); // user reply + next question
    const msgs = getChatMessages(db, "t1", "brainstorm");
    expect(msgs.map((m) => m.role)).toEqual(["agent", "user", "agent"]);
    const summary = await summarizeBrainstorm(db, "t1", async () => "BRIEF");
    expect(summary.kind).toBe("brainstorm-summary");
    expect(summary.status).toBe("accepted");
    expect(latestArtifact(db, "t1", "brainstorm-summary")?.content).toBe("BRIEF");
  });
});

describe("L12.2 brainstorm depth (loom-r7y5)", () => {
  // A normal brainstorm stops as soon as goal, scope and constraints are clear.
  // On a task the user marked expensive that's the wrong trade: an hour of
  // questions is cheaper than building the wrong thing, so it grills instead.
  it("grills only when the task asks for the deep pass", () => {
    expect(brainstormPrompt("", { deep: true })).toContain("`grilling`");
    expect(brainstormPrompt("")).not.toContain("`grilling`");
  });

  it("keeps one question at a time in both modes", () => {
    for (const p of [brainstormPrompt(""), brainstormPrompt("", { deep: true })]) {
      expect(p).toContain("ONE question at a time");
    }
  });

  // Grilling is a dialog with a person: it hands every decision to the human and
  // stops only when none are left. In autopilot there is no human and the loop is
  // capped, so it would burn the cap drilling one branch and summarise a
  // truncated interview — worse than the short mode it replaced.
  it("never grills on the autopilot path, even when the task is ultracode", async () => {
    setSetting(db, "ultracode.t1", true);
    const seen: string[] = [];
    await runAutoBrainstorm(db, "t1", async (p) => { seen.push(p); return `${BRAINSTORM_READY} — clear`; }, { spec: "s", analysis: "a" });
    expect(seen.some((p) => p.includes("`grilling`"))).toBe(false);
  });

  it("passes the task's depth through to the prompt", async () => {
    setSetting(db, "ultracode.t1", true);
    const seen: string[] = [];
    await brainstormTurn(db, "t1", async (p) => { seen.push(p); return "q?"; });
    expect(seen[0]).toContain("`grilling`");
  });
});

describe("L12.2b autopilot brainstorm (runAutoBrainstorm)", () => {
  // One injected agent serves all three prompt kinds; branch on prompt content.
  const ctx = { spec: "do X", analysis: "lands in foo.ts" };

  it("auto-answers questions, records Q&A turns, summarises and advances", async () => {
    let q = 0;
    const agent = async (prompt: string) => {
      if (prompt.includes("Summarise this brainstorm")) return "BRIEF";
      if (prompt.includes("AUTOPILOT")) return "assume the default";
      return ++q <= 2 ? `question ${q}?` : "READY — enough context";
    };
    const res = await runAutoBrainstorm(db, "t1", agent, ctx);
    expect(res.blocked).toBe(false);
    // two Q&A rounds then a READY question: agent, user, agent, user, agent
    expect(getChatMessages(db, "t1", "brainstorm").map((m) => m.role)).toEqual(["agent", "user", "agent", "user", "agent"]);
    expect(latestArtifact(db, "t1", "brainstorm-summary")?.content).toBe("BRIEF");
  });

  it("parks (blocked) on a genuine blocker, case-insensitively, without summarising", async () => {
    const agent = async (prompt: string) => {
      // lowercase + a preamble line above the marker — still detected
      if (prompt.includes("AUTOPILOT")) return "I cannot resolve this.\nblocked: missing external contract";
      if (prompt.includes("Summarise this brainstorm")) return "BRIEF";
      return "question 1?";
    };
    const res = await runAutoBrainstorm(db, "t1", agent, { spec: "x", analysis: "" });
    expect(res.blocked).toBe(true);
    expect(res.note).toContain("missing external contract");
    expect(latestArtifact(db, "t1", "brainstorm-summary")).toBeUndefined(); // not summarised on a park
  });

  it("does NOT false-park when an answer merely begins with the word 'Blocked'", async () => {
    let q = 0;
    const agent = async (prompt: string) => {
      if (prompt.includes("Summarise this brainstorm")) return "BRIEF";
      if (prompt.includes("AUTOPILOT")) return "Blocked tasks are retried automatically"; // an assumption, not the sentinel
      return ++q <= 1 ? "question 1?" : "READY — clear";
    };
    const res = await runAutoBrainstorm(db, "t1", agent, ctx);
    expect(res.blocked).toBe(false); // separator-gated marker → no false park
    expect(latestArtifact(db, "t1", "brainstorm-summary")?.content).toBe("BRIEF");
  });

  it("caps the loop when the agent never says READY, then still summarises", async () => {
    let q = 0;
    const agent = async (prompt: string) => {
      if (prompt.includes("Summarise this brainstorm")) return "BRIEF";
      if (prompt.includes("AUTOPILOT")) return "assume the default";
      return `question ${++q}?`; // never READY
    };
    const res = await runAutoBrainstorm(db, "t1", agent, ctx);
    expect(res.blocked).toBe(false);
    expect(getChatMessages(db, "t1", "brainstorm").filter((m) => m.role === "agent").length).toBe(BRAINSTORM_MAX_ROUNDS);
    expect(latestArtifact(db, "t1", "brainstorm-summary")?.content).toBe("BRIEF");
  });
});

describe("L12.3 spec", () => {
  it("drafts from the summary, revises into a new version, accepts the latest", async () => {
    await summarizeBrainstorm(db, "t1", async () => "the brief");
    const v1 = await draftSpec(db, "t1", async () => "# SDD v1");
    expect(v1.version).toBe(1);
    const v2 = await reviseSpec(db, "t1", "add error handling", async () => "# SDD v2");
    expect(v2.version).toBe(2);
    expect(v2.status).toBe("returned");
    const accepted = acceptSpec(db, "t1");
    expect(accepted?.status).toBe("accepted");
    expect(latestArtifact(db, "t1", "spec-md")?.content).toBe("# SDD v2");
  });
});

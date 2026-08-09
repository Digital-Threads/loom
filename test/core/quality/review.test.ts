import { describe, it, expect } from "vitest";
import {
  runReviewPasses,
  dedupeFindings,
  reviewPrompt,
  securityRelevant,
  apiSurfaceRelevant,
  type ReviewPass,
  type Finding,
} from "../../../src/core/quality/review.js";

describe("securityRelevant", () => {
  // loom-rk0c — the security pass costs a whole agent turn, so it runs only when
  // the change actually touches a surface where a security bug can live.
  it("spots a change to auth, secrets, money or raw SQL", () => {
    expect(securityRelevant("+++ b/src/auth/session.ts\n+  const token = req.cookies.session;")).toBe(true);
    expect(securityRelevant("+++ b/src/billing.ts\n+  charge(user, priceInCents);")).toBe(true);
    expect(securityRelevant('+++ b/src/db.ts\n+  db.query(`SELECT * FROM users WHERE id = ${id}`);')).toBe(true);
  });

  it("stays out of the way for a change that touches none of it", () => {
    expect(securityRelevant("+++ b/README.md\n+A paragraph about the layout.")).toBe(false);
    expect(securityRelevant("+++ b/src/format-date.ts\n+  return d.toISOString().slice(0, 10);")).toBe(false);
    expect(securityRelevant("")).toBe(false);
  });
});

describe("apiSurfaceRelevant", () => {
  // loom-8sm9 — the API pass is another whole agent turn, and most changes
  // don't touch a contract anyone else depends on.
  it("spots a change to a route, a schema or an exported contract", () => {
    expect(apiSurfaceRelevant('+++ b/src/routes/users.ts\n+  app.get("/api/users/:id", handler);')).toBe(true);
    expect(apiSurfaceRelevant("+++ b/openapi.yaml\n+  /orders:\n+    post:")).toBe(true);
    expect(apiSurfaceRelevant("+++ b/src/types.ts\n+export interface OrderResponse { id: string }")).toBe(true);
  });

  // The breaks that matter most don't add an `export` line — they change or
  // delete something already exported, which is where the first version of this
  // gate silently skipped the pass.
  it("spots a break inside a contract that already existed", () => {
    // a field renamed inside an existing interface: the export line is context,
    // and git names the enclosing declaration on the hunk header
    expect(apiSurfaceRelevant("--- a/src/types.ts\n+++ b/src/types.ts\n@@ -3,7 +3,7 @@ export interface Order {\n-  customerId: string;\n+  buyerId: string;")).toBe(true);
    // an exported type deleted outright — only `-` lines
    expect(apiSurfaceRelevant("-export interface LegacyOrder { id: string }")).toBe(true);
    // an exported function gaining a required parameter
    expect(apiSurfaceRelevant("-export function createOrder(id: string) {\n+export function createOrder(id: string, actor: User) {")).toBe(true);
    // a changed status code and error shape
    expect(apiSurfaceRelevant("-  res.status(404).send();\n+  res.status(410).json({ code: \"gone\" });")).toBe(true);
  });

  it("stays out of the way for a change behind the contract", () => {
    expect(apiSurfaceRelevant("+++ b/src/format-date.ts\n+  return d.toISOString();")).toBe(false);
    expect(apiSurfaceRelevant("+++ b/README.md\n+A paragraph.")).toBe(false);
    expect(apiSurfaceRelevant("")).toBe(false);
  });

  // The gate exists to save a turn. Firing on prose that merely mentions an API
  // word spends the turn it was meant to save.
  it("ignores unchanged lines, comments and doc tags", () => {
    expect(apiSurfaceRelevant("+  // the graphql layer calls this helper\n+  return n + 1;")).toBe(false);
    expect(apiSurfaceRelevant("+  /** @apiNote internal only */\n+  const x = 1;")).toBe(false);
    expect(apiSurfaceRelevant(' app.get("/api/users", handler); // untouched context line\n+  const y = 2;')).toBe(false);
  });
});

describe("reviewPrompt", () => {
  // loom-05uc — code-review-format ships with Loom; the review prompt must name
  // it, else every reviewer invents its own finding wording.
  it("names the code-review-format skill", () => {
    expect(reviewPrompt("self", "the diff")).toContain("code-review-format");
  });
});

function pass(key: string, findings: Finding[]): ReviewPass {
  return { key, run: async () => findings };
}

describe("dedupeFindings", () => {
  it("collapses identical severity+file+message", () => {
    const f: Finding[] = [
      { pass: "review", severity: "bug", message: "no null check", file: "a.ts" },
      { pass: "adversarial", severity: "bug", message: "no null check", file: "a.ts" },
      { pass: "review", severity: "warn", message: "dup", file: "b.ts" },
    ];
    expect(dedupeFindings(f)).toHaveLength(2);
  });
});

describe("runReviewPasses", () => {
  it("aggregates, dedupes, counts and sorts by severity", async () => {
    const res = await runReviewPasses([
      pass("review", [
        { pass: "review", severity: "warn", message: "style" },
        { pass: "review", severity: "bug", message: "off-by-one", file: "x.ts" },
      ]),
      pass("simplify", [{ pass: "simplify", severity: "info", message: "extract fn" }]),
    ]);
    expect(res.counts).toEqual({ bug: 1, warn: 1, info: 1 });
    expect(res.passed).toBe(false); // a bug remains
    expect(res.findings[0].severity).toBe("bug"); // sorted bug-first
  });

  it("passes when no bug-severity findings", async () => {
    const res = await runReviewPasses([pass("review", [{ pass: "review", severity: "warn", message: "nit" }])]);
    expect(res.passed).toBe(true);
    expect(res.counts.warn).toBe(1);
  });

  it("a throwing pass becomes a warn, not an abort", async () => {
    const boom: ReviewPass = { key: "ralph", run: async () => { throw new Error("timeout"); } };
    const res = await runReviewPasses([boom, pass("review", [])]);
    expect(res.passed).toBe(true);
    expect(res.findings.some((f) => f.severity === "warn" && f.message.includes("pass failed"))).toBe(true);
  });

  it("empty passes → passed with zero counts", async () => {
    const res = await runReviewPasses([]);
    expect(res).toEqual({ findings: [], counts: { bug: 0, warn: 0, info: 0 }, passed: true });
  });
});

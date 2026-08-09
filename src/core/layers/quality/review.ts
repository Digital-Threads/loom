// Quality — run a configurable set of review passes over the work and aggregate
// their findings into a single verdict. Each pass (standard review, simplify,
// adversarial, Ralph Loop, security scan…) is a skill run, injected so the
// aggregation is testable without invoking real reviewers.

export type Severity = "bug" | "warn" | "info";

export interface Finding {
  pass: string;
  severity: Severity;
  message: string;
  file?: string;
}

export interface ReviewPass {
  key: string;
  run(): Promise<Finding[]>;
}

/** Prompt for a review pass — the skill drives the lens; JSON findings out. */
export function reviewPrompt(passKey: string, target: string): string {
  return [
    `Review the work using the "${passKey}" lens.`,
    "Word each finding by the `code-review-format` skill: what is wrong, what it breaks,",
    "and the fix — concrete and checkable, no style nits and no praise.",
    'Return ONLY a JSON array of findings: [{ "severity": "bug|warn|info", "message": "...", "file": "..."? }].',
    "Empty array if nothing. No prose.",
    "",
    "TARGET:",
    target,
  ].join("\n");
}

// A security review is a whole extra agent turn, so it runs only when the change
// can actually carry a security bug. Deliberately generous: a false positive
// costs one pass, a false negative ships the hole. Matches the diff text, which
// carries both the changed paths (+++ b/…) and the changed lines.
const SECURITY_SIGNALS =
  /\b(auth|authoriz|authentic|login|logout|session|cookie|token|jwt|secret|credential|password|passwd|api[_-]?key|permission|role|acl|admin|price|pricing|payment|billing|charge|refund|invoice|quota|limit|crypto|encrypt|decrypt|hash|sanitiz|escape|csrf|cors|xss|sql|query|exec|eval|spawn|child_process|upload|redirect)\b/i;

/** Whether this diff touches a surface where a security bug can live — auth,
 *  secrets, money, permissions, or raw query/exec/input handling. */
export function securityRelevant(diff: string): boolean {
  return SECURITY_SIGNALS.test(diff);
}

// A contract someone outside this codebase depends on: a route, a schema, a
// published type. Same trade as the security gate — one wasted pass costs a
// turn, a missed one ships a break to whoever is calling.
const API_SURFACE_SIGNALS =
  /(\.(get|post|put|patch|delete)\s*\(\s*["'`]\/|@(Get|Post|Put|Patch|Delete|Controller|Route|Api\w*)\b|\b(openapi|swagger|graphql|proto)\b|^\+\+\+.*\.(proto|graphql|gql)\b|^\+\+\+.*\bopenapi|^\+\s*export\s+(interface|type|enum)\b|^\+\s*(type|input)\s+\w+\s*\{)/im;

/** Whether this diff changes a contract callers depend on — an HTTP route, a
 *  schema file, or an exported type/interface. */
export function apiSurfaceRelevant(diff: string): boolean {
  return API_SURFACE_SIGNALS.test(diff);
}

/** Parse a review agent's JSON output into Findings (defensive; bad → []). */
export function parseFindings(passKey: string, text: string): Finding[] {
  const m = text.match(/\[[\s\S]*\]/);
  if (!m) return [];
  let arr: unknown;
  try {
    arr = JSON.parse(m[0]);
  } catch {
    return [];
  }
  if (!Array.isArray(arr)) return [];
  const out: Finding[] = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== "object") continue;
    const f = raw as Record<string, unknown>;
    const sev = f.severity;
    if (sev !== "bug" && sev !== "warn" && sev !== "info") continue;
    if (typeof f.message !== "string") continue;
    out.push({ pass: passKey, severity: sev, message: f.message, file: typeof f.file === "string" ? f.file : undefined });
  }
  return out;
}

/** Dedupe by severity+file+message (the same issue found by two passes). */
export function dedupeFindings(findings: Finding[]): Finding[] {
  const seen = new Set<string>();
  const out: Finding[] = [];
  for (const f of findings) {
    const k = `${f.severity}|${f.file ?? ""}|${f.message}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(f);
  }
  return out;
}

export interface ReviewResult {
  findings: Finding[];
  counts: Record<Severity, number>;
  /** false when any `bug`-severity finding remains. */
  passed: boolean;
}

const SEVERITY_RANK: Record<Severity, number> = { bug: 0, warn: 1, info: 2 };

/**
 * Aggregate a flat list of findings into a verdict: dedupe, sort by severity,
 * count per severity, fail if any `bug` remains. Shared by single-shot reviews
 * and the multi-reviewer pipeline (which accumulates findings across reviewers
 * and re-aggregates after each step).
 */
export function aggregateFindings(findings: Finding[]): ReviewResult {
  const deduped = dedupeFindings(findings).sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity],
  );
  const counts: Record<Severity, number> = { bug: 0, warn: 0, info: 0 };
  for (const f of deduped) counts[f.severity] += 1;
  return { findings: deduped, counts, passed: counts.bug === 0 };
}

/**
 * Run review passes in order, collect+dedupe findings, and compute the verdict.
 * A failing pass (its run() throws) becomes a `warn` finding rather than
 * aborting the whole review.
 */
export async function runReviewPasses(passes: ReviewPass[]): Promise<ReviewResult> {
  const all: Finding[] = [];
  for (const pass of passes) {
    try {
      all.push(...(await pass.run()));
    } catch (e) {
      all.push({ pass: pass.key, severity: "warn", message: `pass failed: ${(e as Error).message}` });
    }
  }
  return aggregateFindings(all);
}

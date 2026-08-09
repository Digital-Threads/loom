import { useEffect, useState } from "react";
import type { LoomClient, ReviewResult, QaResult, PrResult } from "../api";

const REVIEWER_ORDER = ["self", "persona", "adversarial", "api", "security"] as const;
const REVIEWER_LABELS: Record<string, string> = { self: "Self review", persona: "Persona panel", adversarial: "Adversarial", api: "API contract", security: "Security" };

// Structured result card for the review / qa stages — the findings table and
// check pass/fail list, shown above the transcript so the outcome is scannable
// (the transcript still carries the human-readable summary turn).
export function StageResult({
  client,
  taskId,
  stage,
  reloadKey,
  onFix,
}: {
  client: LoomClient;
  taskId: string;
  stage: string;
  reloadKey: number;
  onFix: () => void;
}) {
  const [review, setReview] = useState<{ result: ReviewResult | null; action?: string; reviewersDone?: string[] } | null>(null);
  const [qa, setQa] = useState<QaResult | null>(null);
  const [pr, setPr] = useState<PrResult | null>(null);
  const [pushing, setPushing] = useState(false);

  useEffect(() => {
    setReview(null);
    setQa(null);
    setPr(null);
    if (stage === "review") client.reviewGet(taskId).then(setReview).catch(() => {});
    else if (stage === "qa") client.qaGet(taskId).then(setQa).catch(() => {});
    else if (stage === "pr") client.prGet(taskId).then(setPr).catch(() => {});
  }, [client, taskId, stage, reloadKey]);

  if (stage === "review" && review?.result) {
    const r = review.result;
    const done = review.reviewersDone ?? [];
    return (
      <div className="result-card">
        <div className="result-head">
          <span className={`badge ${r.passed ? "badge-ok" : "badge-warn"}`}>{r.passed ? "passed" : "blockers"}</span>
          <span className="result-counts">{r.counts.bug ?? 0} bug · {r.counts.warn ?? 0} warn · {r.counts.info ?? 0} info</span>
          {review.action ? <span className="chip">{review.action}</span> : null}
          {REVIEWER_ORDER.map((k) => (
            <span key={k} className={`chip ${done.includes(k) ? "" : "badge-dim"}`} title={done.includes(k) ? "ran" : "pending"}>
              {done.includes(k) ? "✓ " : "○ "}{REVIEWER_LABELS[k]}
            </span>
          ))}
          {/* Offer the fix as soon as there are findings — the user needn't run
              every reviewer first (running the rest just accumulates more). */}
          {r.findings.length ? <button className="btn acc sm" style={{ marginLeft: "auto" }} onClick={onFix}>🔧 Fix all findings</button> : null}
        </div>
        {r.findings.length ? (
          <ul className="finding-list">
            {r.findings.map((f, i) => (
              <li key={i} className={`finding sev-${f.severity}`}>
                <span className="finding-sev">{f.severity}</span>
                <span className="finding-msg">
                  {f.file ? <code className="finding-file">{f.file}</code> : null}
                  {f.message}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="muted" style={{ padding: "4px 2px" }}>No findings.</div>
        )}
      </div>
    );
  }

  if (stage === "qa" && qa) {
    return (
      <div className="result-card">
        <div className="result-head">
          <span className={`badge ${qa.passed ? "badge-ok" : "badge-warn"}`}>{qa.passed ? "all green" : "failures"}</span>
          <span className="result-counts">{qa.results.filter((c) => c.ok).length}/{qa.results.length} checks</span>
        </div>
        <ul className="finding-list">
          {qa.results.map((c, i) => (
            <li key={i} className={`finding ${c.ok ? "sev-info" : "sev-bug"}`}>
              <span className="finding-sev">{c.ok ? "✓" : "✗"}</span>
              <span className="finding-msg"><code className="finding-file">{c.key}</code>{c.output ? c.output.split("\n")[0] : ""}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  if (stage === "pr" && pr) {
    const link = pr.compareUrl ?? pr.url;
    const pushed = pr.pushed ?? pr.created; // legacy results used `created`
    const badge = pushed ? "badge-ok" : pr.error ? "badge-warn" : "badge-dim";
    const label = pushed ? "branch pushed" : pr.error ? "push failed" : "description only";
    return (
      <div className="result-card">
        <div className="result-head">
          <span className={`badge ${badge}`}>{label}</span>
          {pushed && link ? (
            <a className="chip" href={link} target="_blank" rel="noreferrer">↗ Open a PR</a>
          ) : pushed ? (
            <span className="muted">branch pushed — open a PR on your host</span>
          ) : null}
          {!pr.connector && !pushed ? <span className="muted">push was off — enable “push + PR link” to push the branch</span> : null}
        </div>
        {pr.error ? (
          <pre className="finding sev-bug" style={{ whiteSpace: "pre-wrap", padding: "6px 8px", margin: "6px 0" }}>{pr.error}</pre>
        ) : null}
        {pr.error && /rebase/i.test(pr.error) ? (
          <button
            className="btn acc sm"
            disabled={pushing}
            style={{ margin: "0 0 6px" }}
            title="Push the branch as-is, skipping the rebase onto the base"
            onClick={async () => {
              setPushing(true);
              try { setPr(await client.prRun(taskId, { connector: true, skipRebase: true })); }
              finally { setPushing(false); }
            }}
          >{pushing ? "Pushing…" : "⤴ Push anyway (skip rebase)"}</button>
        ) : null}
        <pre className="pr-desc" style={{ whiteSpace: "pre-wrap", maxHeight: 260, overflow: "auto", margin: 0 }}>{pr.description}</pre>
      </div>
    );
  }

  return null;
}

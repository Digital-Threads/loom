// loom-2oa4 — browser QA can RESTORE a login (`playwright-cli state-load`) but
// can never create one: signing in means OAuth, 2FA, a human at a keyboard. So
// the human does it once, here, and the QA stage reuses the result forever.

/** Where the QA stage looks for a saved login, relative to the project root. */
export const QA_STATE_FILE = ".loom/qa-state.json";

/** The playwright-cli session this command drives. Named so a stray browser is
 *  recognisable, and so `state-save` acts on the page we opened. */
const SESSION = "loom-qa-login";

export interface QaLoginDeps {
  sh: (cmd: string, args: string[]) => Promise<{ code: number; stdout: string }>;
  /** Blocks until the human says they're logged in (Enter on a TTY). */
  waitForHuman: (message: string) => Promise<void>;
  cwd: string;
}

export interface CliResult {
  lines: string[];
  code: number;
}

/**
 * `loom qa-login <url>` — open a real browser, let the human sign in, save the
 * session so QA can walk flows behind auth.
 */
export async function runQaLoginCli(args: string[], deps: QaLoginDeps): Promise<CliResult> {
  const url = args.find((a) => !a.startsWith("-"));
  if (!url) {
    return { code: 1, lines: ["usage: loom qa-login <url-of-your-login-page>"] };
  }
  const outIdx = args.indexOf("--out");
  const out = outIdx >= 0 && args[outIdx + 1] ? args[outIdx + 1] : `${deps.cwd}/${QA_STATE_FILE}`;
  const cli = (...a: string[]) => deps.sh("playwright-cli", [`-s=${SESSION}`, ...a]);
  const lines: string[] = [];

  const opened = await cli("open", url);
  if (opened.code === 127) {
    return {
      code: 1,
      lines: [
        "playwright-cli is not installed.",
        "  npm install -g @playwright/cli@latest && playwright-cli install-browser chromium",
      ],
    };
  }
  if (opened.code !== 0) {
    return { code: 1, lines: [`Could not open ${url}: ${opened.stdout.trim()}`] };
  }

  await deps.waitForHuman(
    `A browser is open at ${url}. Sign in there as the user QA should test as, then press Enter.`,
  );

  const saved = await cli("state-save", out);
  // Close the browser whatever happened — a headed browser left running blocks
  // the next qa-login and holds a port.
  await cli("close");

  if (saved.code !== 0) {
    lines.push(`Could not save the session: ${saved.stdout.trim() || "playwright-cli state-save failed"}`);
    return { code: 1, lines };
  }
  lines.push(`Saved the login to ${out}.`);
  lines.push("QA will restore it automatically for flows behind auth. Re-run this when it expires.");
  return { code: 0, lines };
}

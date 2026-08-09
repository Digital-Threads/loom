import { describe, it, expect } from "vitest";
import { runQaLoginCli, QA_STATE_FILE } from "../../../src/core/quality/qa-login.js";

// loom-2oa4 — browser QA can restore a login but never create one: signing in is
// OAuth, 2FA, a human. This is the one-off the human runs so the QA stage can
// reach anything behind auth.
const okSh = () => async () => ({ code: 0, stdout: "" });

describe("runQaLoginCli", () => {
  it("opens the page, waits for the human, then saves the state", async () => {
    const calls: string[][] = [];
    const res = await runQaLoginCli(["https://app.test/login"], {
      sh: async (cmd, args) => { calls.push([cmd, ...args]); return { code: 0, stdout: "" }; },
      waitForHuman: async () => {},
      cwd: "/proj",
    });
    expect(res.code).toBe(0);
    const flat = calls.map((c) => c.join(" "));
    expect(flat.some((c) => c.includes("open https://app.test/login"))).toBe(true);
    expect(flat.some((c) => c.includes(`state-save /proj/${QA_STATE_FILE}`))).toBe(true);
    // …and the browser is closed afterwards, not left running
    expect(flat.some((c) => c.includes("close"))).toBe(true);
    // the order matters: saving before the human logs in saves nothing
    const open = flat.findIndex((c) => c.includes("open "));
    const save = flat.findIndex((c) => c.includes("state-save"));
    expect(open).toBeLessThan(save);
  });

  it("closes the browser even when saving fails", async () => {
    const calls: string[][] = [];
    const res = await runQaLoginCli(["https://app.test"], {
      sh: async (cmd, args) => {
        calls.push([cmd, ...args]);
        return { code: args.includes("state-save") ? 1 : 0, stdout: "no page open" };
      },
      waitForHuman: async () => {},
      cwd: "/proj",
    });
    expect(res.code).toBe(1);
    expect(calls.some((c) => c.includes("close"))).toBe(true);
    expect(res.lines.join("\n")).toMatch(/no page open|could not save/i);
  });

  it("asks for a URL instead of opening a blank browser", async () => {
    const res = await runQaLoginCli([], { sh: okSh(), waitForHuman: async () => {}, cwd: "/proj" });
    expect(res.code).toBe(1);
    expect(res.lines.join("\n")).toMatch(/usage/i);
  });

  it("says what to install when playwright-cli isn't there", async () => {
    const res = await runQaLoginCli(["https://app.test"], {
      sh: async () => ({ code: 127, stdout: "command not found" }),
      waitForHuman: async () => {},
      cwd: "/proj",
    });
    expect(res.code).toBe(1);
    expect(res.lines.join("\n")).toContain("@playwright/cli");
  });
});

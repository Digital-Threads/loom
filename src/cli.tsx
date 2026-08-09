#!/usr/bin/env node
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { existsSync } from "node:fs";
import { runPluginCli } from "./cli/plugin-cli.js";
import { runPackCli } from "./cli/pack-cli.js";
import { runConfigCli } from "./cli/config-cli.js";
import { spawn, spawnSync } from "node:child_process";
import { runQaLoginCli } from "./core/quality/qa-login.js";
import { defaultDeps } from "./core/install/runner.js";
import { serveApi, DEFAULT_PORT } from "./web/server.js";
import { parseServeArgs } from "./cli/serve-args.js";
import { runPluginNew } from "./cli/plugin-new.js";

const HELP = `Loom — AI orchestrator
Usage:
  loom [serve]            Start the app (API + web UI), default
  loom serve [--port N]   Start on a specific port
  loom plugin <add|remove|list>
  loom pack [--out <file>] [--copy]
  loom config <doctor|merge>
  loom qa-login <url>      Sign in once so browser QA can test behind auth`;

function webDistDir(): string {
  // Find the built frontend across run modes: node dist (dist/cli.js → ../web/dist),
  // a `bun build --compile` single binary (import.meta.url is a virtual bunfs path,
  // so look next to the executable), or running from the package root.
  const candidates = [
    join(dirname(fileURLToPath(import.meta.url)), "..", "web", "dist"),
    join(dirname(process.execPath), "web", "dist"),
    join(process.cwd(), "web", "dist"),
  ];
  return candidates.find((p) => existsSync(p)) ?? candidates[0];
}

function openBrowser(url: string): void {
  // Headless / WSL: no display → no opener (xdg-open is absent and throws).
  if (process.platform === "linux" && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) return;
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  try {
    const child = spawn(cmd, args, { stdio: "ignore", detached: true });
    child.on("error", () => {}); // swallow async spawn errors (opener missing)
    child.unref();
  } catch {
    /* best-effort */
  }
}

function runServe(args: string[]): void {
  const { port, open, project } = parseServeArgs(args, DEFAULT_PORT);
  if (project) process.chdir(project);
  const server = serveApi({ port, webDist: webDistDir() });
  const url = server.url?.toString() ?? `http://localhost:${port}/`;
  console.log(`Loom running at ${url}`);
  if (open) openBrowser(url);
  console.log("Press Ctrl+C to stop.");
  // The listening HTTP server keeps the process alive.
}

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);

  switch (cmd) {
    case "plugin": {
      if (rest[0] === "new") {
        const name = rest[1];
        if (!name) { console.error("usage: loom plugin new <name>"); process.exit(1); }
        const written = runPluginNew(name, process.cwd());
        written.forEach((p) => console.log(`created ${p}`));
        process.exit(0);
      }
      const res = runPluginCli(rest, defaultDeps());
      res.lines.forEach((l) => console.log(l));
      process.exit(res.code);
    }
    case "pack": {
      const res = await runPackCli(rest, {});
      res.lines.forEach((l) => console.log(l));
      process.exit(res.code);
    }
    case "config": {
      const res = runConfigCli(rest, {});
      res.lines.forEach((l) => console.log(l));
      process.exit(res.code);
    }
    case "qa-login": {
      const res = await runQaLoginCli(rest, {
        cwd: process.cwd(),
        sh: async (c, a) => {
          const r = spawnSync(c, a, { encoding: "utf8" });
          // ENOENT surfaces as an error object, not an exit code — map it to the
          // shell's "command not found" so the caller can tell the user what to
          // install instead of printing an empty failure.
          return { code: r.error ? 127 : (r.status ?? 1), stdout: `${r.stdout ?? ""}${r.stderr ?? ""}` };
        },
        waitForHuman: async (message) => {
          console.log(message);
          await new Promise<void>((resolve) => {
            process.stdin.resume();
            process.stdin.once("data", () => { process.stdin.pause(); resolve(); });
          });
        },
      });
      res.lines.forEach((l) => console.log(l));
      process.exit(res.code);
    }
    case "-h":
    case "--help":
    case "help":
      console.log(HELP);
      process.exit(0);
    case undefined:
    case "serve":
      runServe(rest);
      break;
    default:
      console.error(`Unknown command: ${cmd}\n\n${HELP}`);
      process.exit(1);
  }
}

await main();

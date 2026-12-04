#!/usr/bin/env node
// Delegate task tickets to a worker agent CLI (Kiro CLI), for any project.
//
// Run from inside the target project (it finds the git root, or uses the current folder):
//   node <skill>/delegate.mjs init                      create .delegate/ (tasks/, runs/ ignored)
//   node <skill>/delegate.mjs run <ticket.md> [--backend kiro] [--model id] [--effort lvl] [--timeout min] [--no-window]
//   node <skill>/delegate.mjs fix <ticket.md> --message "<findings>"   resume the worker's session
//   node <skill>/delegate.mjs accept <ticket.md> [--note "..."]  mark verified (shown on the board)
//   node <skill>/delegate.mjs status                    recent and running runs
//   node <skill>/delegate.mjs check [--backend ...]     is the CLI installed / logged in, is git usable
//
// Config: <skill>/config.json, overridden by <project>/.kiro/delegate.json if present.
// Backend: --backend > DELEGATE_BACKEND env > ticket front matter > config. Model/effort: flag > ticket > config.
// Output: a short summary for the orchestrator. Live human-readable log: .delegate/runs/<run>.log
// (opened in its own window on Windows unless --no-window or "openWindow": false).

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKILL_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = (() => {
  const r = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: process.cwd(), encoding: "utf8" });
  return r.status === 0 && r.stdout.trim() ? path.resolve(r.stdout.trim()) : process.cwd();
})();
const DELEGATE_DIR = path.join(ROOT, ".delegate");
const RUNS_DIR = path.join(DELEGATE_DIR, "runs");
const LEDGER = path.join(DELEGATE_DIR, "ledger.md");
const REPORT_MAX_CHARS = 6000;
const rel = (p) => path.relative(ROOT, p).replace(/\\/g, "/");

// ---------- adapters: the only backend-specific code ----------
// args(): argv for one headless run. parse(evt): common fields. describe(evt, st): a human log line or null.
const ADAPTERS = {
  kiro: {
    defaultCmd: "kiro-cli",
    args({ prompt, model, effort, resumeId }) {
      const a = ["chat", "--no-interactive", "--trust-workspace", "--trust-all-tools", "--output-format", "stream-json"];
      if (model) a.push("--model", model);
      if (effort) a.push("--effort", effort);
      if (resumeId) a.push("--resume-id", resumeId);
      a.push(prompt);
      return a;
    },
    parse(evt) {
      const d = evt.data || {};
      const out = {};
      if (d.sessionId) out.sessionId = d.sessionId;
      if (evt.type === "sessionUpdate" && d.update?.sessionUpdate === "agent_message_chunk" && d.update.content?.type === "text")
        out.text = d.update.content.text;
      if (evt.type === "metadata" && Array.isArray(d.meteringUsage))
        out.credits = d.meteringUsage.reduce((s, u) => s + (u.value || 0), 0);
      if (evt.type === "runFinished") {
        out.finalText = d.finalText;
        out.status = d.status === "success" ? "success" : (d.status || "error");
        if (d.error) out.error = typeof d.error === "string" ? d.error : JSON.stringify(d.error);
      }
      return out;
    },
    describe(evt, st) {
      const u = evt.data?.update;
      if (!u) return null;
      if (u.sessionUpdate === "tool_call") {
        const target = u.rawInput?.command ?? (u.locations?.[0]?.path ? rel(u.locations[0].path) : "");
        st.tools.set(u.toolCallId, u.title || u.kind || "tool");
        return `>> ${u.title || u.kind}${target && target !== u.title ? `: ${target}` : ""}`;
      }
      if (u.sessionUpdate === "tool_call_update" && (u.status === "completed" || u.status === "failed")) {
        const name = st.tools.get(u.toolCallId) || u.title || "tool";
        if (u.status === "failed") return `   FAILED ${name}`;
        const out = u.content?.find?.((c) => c.type === "content")?.content?.text;
        const exit = out?.match(/Exit Code:\s*(-?\d+)/)?.[1];
        return exit && exit !== "0" ? `   exit ${exit}: ${name}` : null;
      }
      return null;
    },
    checkArgs: ["whoami"],
  },
};

// ---------- helpers ----------
function die(msg, code = 2) { console.error(`delegate: ${msg}`); process.exit(code); }

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const opts = { _: [] };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const v = rest[i + 1] && !rest[i + 1].startsWith("--") ? rest[++i] : true;
      opts[k] = v;
    } else opts._.push(a);
  }
  return { cmd, opts };
}

function readJson(p) { return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : {}; }

function loadConfig() {
  const base = readJson(path.join(SKILL_DIR, "config.json"));
  const proj = readJson(path.join(ROOT, ".kiro", "delegate.json"));
  const backends = { ...(base.backends || {}) };
  for (const [k, v] of Object.entries(proj.backends || {})) backends[k] = { ...(backends[k] || {}), ...v };
  return { ...base, ...proj, backends };
}

function frontMatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const fm = {};
  if (m) for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/);
    if (kv && kv[2]) fm[kv[1]] = kv[2].replace(/^["']|["']$/g, "");
  }
  return fm;
}

function git(args) {
  const r = spawnSync("git", args, { cwd: ROOT, encoding: "utf8" });
  return r.status === 0 ? r.stdout : null;
}

function snapshot() {
  const status = git(["status", "--porcelain", "--untracked-files=all"]);
  if (status === null) return null;
  const map = new Map();
  for (const line of status.split("\n").filter(Boolean)) {
    const file = line.slice(3).replace(/^"|"$/g, "");
    let mtime = 0;
    try { mtime = fs.statSync(path.join(ROOT, file)).mtimeMs; } catch {}
    map.set(file, `${line.slice(0, 2)}:${mtime}`);
  }
  return map;
}

function changedFiles(before, after) {
  if (!before || !after) return null;
  const files = [];
  for (const [f, sig] of after) if (before.get(f) !== sig) files.push(f);
  for (const f of before.keys()) if (!after.has(f)) files.push(`${f} (reverted)`);
  return files.filter((f) => !f.startsWith(".delegate/runs/") && f !== ".delegate/ledger.md");
}

function resolveBackend(opts, fm, cfg) {
  const name = opts.backend || process.env.DELEGATE_BACKEND || fm.backend || cfg.backend || "kiro";
  const adapter = ADAPTERS[name];
  if (!adapter) die(`unknown backend "${name}". Known: ${Object.keys(ADAPTERS).join(", ")}`);
  const bcfg = cfg.backends?.[name] || {};
  if (bcfg.enabled === false) die(`backend "${name}" is disabled in config`);
  return { name, adapter, bcfg };
}

function lastRunFor(ticketRel) {
  if (!fs.existsSync(RUNS_DIR)) return null;
  const base = path.basename(ticketRel, ".md");
  const files = fs.readdirSync(RUNS_DIR).filter((f) => f.startsWith(base + "--") && f.endsWith(".result.json")).sort();
  return files.length ? JSON.parse(fs.readFileSync(path.join(RUNS_DIR, files.at(-1)), "utf8")) : null;
}

function openWatchWindow(logPath, title) {
  if (process.platform !== "win32") return false;
  const safeTitle = title.replace(/["&|<>^]/g, "");
  const ps = `$Host.UI.RawUI.WindowTitle='${safeTitle.replace(/'/g, "")}'; Get-Content -Wait -Encoding UTF8 -Path '${logPath.replace(/'/g, "''")}'`;
  try {
    const child = spawn("cmd.exe", ["/d", "/c", `start "${safeTitle}" powershell -NoProfile -NoExit -Command "${ps}"`],
      { detached: true, stdio: "ignore", windowsVerbatimArguments: true });
    child.unref();
    return true;
  } catch { return false; }
}

// ---------- commands ----------
function init() {
  fs.mkdirSync(path.join(DELEGATE_DIR, "tasks"), { recursive: true });
  const gi = path.join(ROOT, ".gitignore");
  const line = ".delegate/runs/";
  const cur = fs.existsSync(gi) ? fs.readFileSync(gi, "utf8") : "";
  if (!cur.split(/\r?\n/).includes(line)) fs.appendFileSync(gi, `${cur && !cur.endsWith("\n") ? "\n" : ""}\n# worker run logs\n${line}\n`);
  console.log(`initialised ${rel(DELEGATE_DIR)}/ in ${ROOT}\nticket template: ${path.join(SKILL_DIR, "..", "references", "TEMPLATE.md").replace(/\\/g, "/")}`);
}

async function run(opts, mode) {
  const cfg = loadConfig();
  const ticketArg = opts._[0];
  if (!ticketArg) die(`usage: delegate.mjs ${mode} <ticket.md>`);
  const ticketAbs = path.resolve(process.cwd(), ticketArg);
  if (!fs.existsSync(ticketAbs)) die(`ticket not found: ${ticketArg}`);
  const ticketRel = rel(ticketAbs);
  const fm = frontMatter(fs.readFileSync(ticketAbs, "utf8"));

  let resumeId = null, prior = null;
  if (mode === "fix") {
    prior = lastRunFor(ticketRel);
    if (!prior?.sessionId) die(`no earlier run with a session id for ${ticketRel}; use "run" instead`);
    if (!opts.message || opts.message === true) die('fix needs --message "<what is wrong and what to change>"');
    resumeId = prior.sessionId;
  }

  const { name, adapter, bcfg } = resolveBackend({ backend: opts.backend || prior?.backend }, fm, cfg);
  const model = opts.model || fm.model || prior?.model || bcfg.model;
  const effort = opts.effort || fm.effort || bcfg.effort;
  const timeoutMin = Number(opts.timeout || fm.timeout || bcfg.timeoutMinutes || cfg.timeoutMinutes || 30);

  // Prompt stays short and quote-free: the ticket file carries the content (no argv limits or quoting issues on Windows).
  const prompt = mode === "fix"
    ? `Your work on the ticket at ${ticketRel} was reviewed and is not accepted yet. Feedback: ${String(opts.message).replace(/"/g, "'")} . Fix this, keep every MUST NOT rule in the ticket, then end with the REPORT block the ticket specifies.`
    : `You are a worker agent. Read the task ticket at ${ticketRel} and carry it out exactly as written. Obey its MUST NOT rules and stay inside its WRITE SET. When finished, end your final message with the REPORT block the ticket specifies.`;

  const cmd = bcfg.command || adapter.defaultCmd;
  const args = adapter.args({ prompt, model, effort, resumeId, timeoutMin });

  fs.mkdirSync(RUNS_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const runBase = path.join(RUNS_DIR, `${path.basename(ticketRel, ".md")}--${stamp}`);
  const logPath = `${runBase}.log`;
  const streamOut = fs.createWriteStream(`${runBase}.jsonl`);
  const errOut = fs.createWriteStream(`${runBase}.stderr.log`);
  const hhmmss = () => new Date().toTimeString().slice(0, 8);
  const log = (line) => fs.appendFileSync(logPath, `[${hhmmss()}] ${line}\n`);

  fs.writeFileSync(logPath, "");
  log(`${mode.toUpperCase()} ${ticketRel}`);
  log(`worker: ${name} / ${model || "default model"}${effort ? ` / effort ${effort}` : ""}${resumeId ? ` / resuming ${resumeId}` : ""}`);
  log(`project: ${ROOT}`);
  log("-".repeat(60));

  const wantWindow = !opts["no-window"] && (cfg.openWindow ?? true);
  const windowOpened = wantWindow && openWatchWindow(logPath, `worker: ${path.basename(ticketRel, ".md")} (${name})`);

  const before = snapshot();
  const head = git(["rev-parse", "--short", "HEAD"])?.trim() || null;
  console.log(`delegate: ${mode} ${ticketRel} -> ${name} (${model || "default model"}${effort ? `, effort ${effort}` : ""})${resumeId ? ` resuming ${resumeId}` : ""}`);
  console.log(`live log: ${rel(logPath)}${windowOpened ? " (opened in a window)" : ""}`);

  const started = Date.now();
  const state = { sessionId: resumeId, text: "", finalText: null, status: null, error: null, credits: 0, usage: null, tools: new Map() };
  let textLine = "";
  const flushText = (force) => {
    let nl;
    while ((nl = textLine.indexOf("\n")) >= 0) { const l = textLine.slice(0, nl).trimEnd(); if (l) log(`   | ${l}`); textLine = textLine.slice(nl + 1); }
    if (force && textLine.trim()) { log(`   | ${textLine.trim()}`); textLine = ""; }
  };

  const exitCode = await new Promise((resolve) => {
    let child;
    try {
      child = spawn(cmd, args, { cwd: ROOT, shell: !!bcfg.shell, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) { state.error = e.message; return resolve(127); }
    const timer = setTimeout(() => { state.error = `timed out after ${timeoutMin} min`; child.kill(); }, timeoutMin * 60_000);
    let buf = "";
    child.stdout.on("data", (chunk) => {
      streamOut.write(chunk);
      buf += chunk.toString("utf8");
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
        if (!line.startsWith("{")) continue;
        let evt; try { evt = JSON.parse(line); } catch { continue; }
        const p = adapter.parse(evt);
        if (p.sessionId) state.sessionId = p.sessionId;
        if (p.text) { state.text += p.text; textLine += p.text; flushText(false); }
        if (p.credits) state.credits += p.credits;
        if (p.usage) state.usage = p.usage;
        if (p.finalText != null) state.finalText = p.finalText;
        if (p.status) state.status = p.status;
        if (p.error) state.error = p.error;
        const d = adapter.describe?.(evt, state);
        if (d) { flushText(true); log(d); }
      }
    });
    child.stderr.on("data", (c) => errOut.write(c));
    child.on("error", (e) => { clearTimeout(timer); state.error = e.code === "ENOENT" ? `"${cmd}" not found on PATH (install it, or set backends.${name}.command)` : e.message; resolve(127); });
    child.on("close", (code) => { clearTimeout(timer); resolve(code ?? 1); });
  });
  flushText(true);
  streamOut.end(); errOut.end();

  const after = snapshot();
  const files = changedFiles(before, after);
  const report = (state.finalText ?? state.text ?? "").trim();
  const ok = exitCode === 0 && state.status === "success";
  const statusLine = report.match(/^\s*STATUS:\s*([A-Z_]+)/m)?.[1] || (ok ? "NO_REPORT" : "FAILED");
  const durationSec = Math.round((Date.now() - started) / 1000);
  const credits = state.credits ? Number(state.credits.toFixed(3)) : null;

  log("-".repeat(60));
  log(`${ok ? "FINISHED" : "FAILED"}  worker status: ${statusLine}  ${durationSec}s  credits: ${credits ?? "-"}`);
  if (state.error) log(`error: ${state.error}`);
  if (files) log(`changed files: ${files.length ? files.join(", ") : "none"}`);
  log(`session: ${state.sessionId ?? "-"}   (open it in Kiro: kiro-cli chat --resume-id ${state.sessionId ?? "<id>"})`);
  log("You can close this window.");

  const result = {
    ticket: ticketRel, mode, backend: name, model: model || null, effort: effort || null,
    sessionId: state.sessionId, exitCode, runStatus: state.status, workerStatus: statusLine,
    error: state.error, durationSec, credits, usage: state.usage,
    baseHead: head, changedFiles: files, log: rel(logPath),
  };
  fs.writeFileSync(`${runBase}.result.json`, JSON.stringify({ ...result, report }, null, 2));

  if (!fs.existsSync(LEDGER)) fs.writeFileSync(LEDGER, "# Delegation ledger\n\n| When | Ticket | Mode | Backend / model | Worker status | Secs | Credits | Files changed |\n|---|---|---|---|---|---|---|---|\n");
  fs.appendFileSync(LEDGER, `| ${new Date().toISOString().slice(0, 16)} | ${ticketRel} | ${mode} | ${name} / ${model || "default"} | ${statusLine} | ${durationSec} | ${credits ?? "-"} | ${files ? files.length : "?"} |\n`);

  console.log(`\n=== RUN ${ok ? "FINISHED" : "FAILED"} ===`);
  console.log(`worker status: ${statusLine}   exit: ${exitCode}   run: ${state.status ?? "-"}   ${durationSec}s   credits: ${credits ?? "-"}`);
  console.log(`session: ${state.sessionId ?? "-"}   (fix with: delegate.mjs fix ${ticketRel} --message "...")`);
  if (state.error) console.log(`error: ${state.error}`);
  if (files === null) console.log("changed files: UNKNOWN (git unavailable; run `git status` yourself)");
  else console.log(`changed files (${files.length}):${files.length ? "\n  " + files.join("\n  ") : " none"}`);
  console.log("\n--- worker report ---");
  console.log(report.length > REPORT_MAX_CHARS ? "…" + report.slice(-REPORT_MAX_CHARS) : report || "(empty)");
  process.exit(ok ? 0 : 1);
}

function status(opts) {
  if (!fs.existsSync(RUNS_DIR)) return console.log(`no runs yet in ${ROOT}`);
  const n = Number(opts.n || 10);
  const logs = fs.readdirSync(RUNS_DIR).filter((f) => f.endsWith(".log") && !f.endsWith(".stderr.log")).sort().slice(-n);
  for (const f of logs) {
    const base = f.slice(0, -4);
    const resPath = path.join(RUNS_DIR, `${base}.result.json`);
    if (fs.existsSync(resPath)) {
      const r = JSON.parse(fs.readFileSync(resPath, "utf8"));
      console.log(`${base}  ${r.workerStatus.padEnd(18)} ${String(r.durationSec).padStart(4)}s  ${r.backend}/${r.model}  files:${r.changedFiles ? r.changedFiles.length : "?"}`);
    } else {
      const lines = fs.readFileSync(path.join(RUNS_DIR, f), "utf8").trim().split("\n");
      console.log(`${base}  RUNNING            last: ${lines.at(-1)}`);
    }
  }
  console.log(`\nlogs: ${rel(RUNS_DIR)}/   watch one: Get-Content -Wait .delegate/runs/<run>.log`);
}

function accept(opts) {
  const t = opts._[0];
  if (!t) die('usage: delegate.mjs accept <ticket.md> [--note "..."]');
  const ticketRel = rel(path.resolve(process.cwd(), t));
  const p = path.join(DELEGATE_DIR, "accepted.json");
  const all = readJson(p);
  all[ticketRel] = { at: new Date().toISOString(), note: opts.note === true ? undefined : opts.note };
  fs.mkdirSync(DELEGATE_DIR, { recursive: true });
  fs.writeFileSync(p, JSON.stringify(all, null, 2));
  console.log(`accepted ${ticketRel}`);
}

function check(opts) {
  const cfg = loadConfig();
  const { name, adapter, bcfg } = resolveBackend(opts, {}, cfg);
  const cmd = bcfg.command || adapter.defaultCmd;
  const r = spawnSync(cmd, adapter.checkArgs, { cwd: ROOT, encoding: "utf8", shell: !!bcfg.shell });
  console.log(`project: ${ROOT}`);
  if (r.error) die(`${name}: "${cmd}" not runnable: ${r.error.code || r.error.message}`, 1);
  console.log(`${name}: ${cmd} ${adapter.checkArgs.join(" ")} -> exit ${r.status}\n${(r.stdout || r.stderr).trim()}`);
  const gitOk = git(["status", "--porcelain"]) !== null;
  const hasCommit = gitOk && git(["rev-parse", "--short", "HEAD"]) !== null;
  console.log(`git: ${!gitOk ? "NOT USABLE (changed-file detection off; fix this first)" : hasCommit ? "ok" : "ok, but no commits yet: commit a baseline so worker diffs are readable"}`);
  process.exit(r.status === 0 ? 0 : 1);
}

const USAGE = 'usage: delegate.mjs init | accept <ticket.md> | run <ticket.md> | fix <ticket.md> --message "..." | status | check   [--backend kiro] [--model id] [--effort lvl] [--no-window]';
const { cmd, opts } = parseArgs(process.argv.slice(2));
if (!cmd || cmd === "--help" || cmd === "-h" || cmd === "help") { console.log(USAGE); process.exit(0); }
if (cmd === "run") await run(opts, "run");
else if (cmd === "fix") await run(opts, "fix");
else if (cmd === "status") status(opts);
else if (cmd === "init") init();
else if (cmd === "accept") accept(opts);
else if (cmd === "check") check(opts);
else die(USAGE);

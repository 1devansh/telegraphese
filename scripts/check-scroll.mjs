// Scroll guard for the "Guard against ScrollTrigger.refresh in sections" hook.
// 1. No section component in components/site/ calls ScrollTrigger.refresh() (SmoothScroll owns
//    refreshing; a refresh inside a pinned section can loop and freeze the page).
// 2. Every element with an overflow-*-auto/scroll class (an inner scroll pane) carries
//    data-lenis-prevent, so it scrolls on its own under Lenis.
// Exits 1 with file:line findings, 0 when clean.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const files = [];
(function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else if (p.endsWith(".tsx")) files.push(p);
  }
})(join(root, "components"));

const lineOf = (src, index) => src.slice(0, index).split("\n").length;
const findings = [];

for (const file of files) {
  const rel = relative(root, file).replaceAll("\\", "/");
  const src = readFileSync(file, "utf8");

  if (rel.startsWith("components/site/") && !rel.endsWith("SmoothScroll.tsx")) {
    for (const m of src.matchAll(/ScrollTrigger\.refresh\s*\(/g)) {
      findings.push(`${rel}:${lineOf(src, m.index)}  ScrollTrigger.refresh() in a section component (SmoothScroll owns refreshing)`);
    }
  }

  for (const m of src.matchAll(/<[a-zA-Z][^<>]*?\boverflow(?:-y)?-(?:auto|scroll)\b[^<>]*?>/g)) {
    if (!m[0].includes("data-lenis-prevent")) {
      findings.push(`${rel}:${lineOf(src, m.index)}  inner scroll pane without data-lenis-prevent`);
    }
  }
}

if (findings.length) {
  console.error(`Scroll guard: ${findings.length} problem(s)\n` + findings.join("\n"));
  process.exit(1);
}
console.log(`Scroll guard: ${files.length} component files clean`);

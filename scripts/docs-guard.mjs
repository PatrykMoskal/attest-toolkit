// Fails on stale terms in live docs and on missing ADR coverage of K1 to K16.
// Excluded: CHANGELOG.md, docs/superpowers/**, docs/archive/**, spec_1.0*.md, .changeset/1-0-0.md, ga-i4.md, ga-i5.md.
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const SYMBOLS =
  "\\b(wrapAsync|applyPolicy|verifyAttestedRequest|rejectionFor|sendAttestError)\\b|\\b(ADVANCE_COUNTER|CONSUME_NONCE|SAVE_KEY|RATE_HIT)_SCRIPT\\b|\\{attest\\}";
const CODE = new RegExp(SYMBOLS);
const SPEC = new RegExp(`${SYMBOLS}|http\\.ts|health-key-unknown|placeholder token`);
const DOCS = new RegExp(
  `${SYMBOLS}|placeholder token|http\\.ts|health-key-unknown|has no effect|\\(intended\\)|does \\*\\*not\\*\\* call|/Users/|INTEGRITY_TOKEN_PLACEHOLDER|providerPrepared|RCTBridgeModule|Node 20\\+`,
);
// A line carrying this marker may name removed symbols (a "removed in 1.0" list).
const ALLOW = "docs-guard:allow";

// These changesets describe the removed names on purpose.
const CHANGESET_SKIP = new Set(["1-0-0.md", "README.md", "ga-i4.md", "ga-i5.md"]);
const md = (n) => n.endsWith(".md");
const SKIP = new Set(["superpowers", "archive", "node_modules"]);
const walk = (dir, filter, out = []) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (!SKIP.has(name)) walk(p, filter, out);
    } else if (filter(name)) out.push(p);
  }
  return out;
};

const jobs = [];
const add = (files, re) => files.forEach((f) => existsSync(f) && jobs.push([f, re]));
add(["README.md", "ROADMAP.md", "RELEASING.md", "SECURITY.md", "CONTRIBUTING.md"], DOCS);
add(walk("docs", md), DOCS);
add(["SPEC.md"], SPEC);
for (const d of readdirSync("packages")) add([join("packages", d, "README.md")], DOCS);
for (const d of readdirSync("examples")) add([join("examples", d, "README.md")], DOCS);
add(
  walk(".changeset", (n) => md(n) && !CHANGESET_SKIP.has(n)),
  DOCS,
);
add(
  walk("docs/snippets", (n) => n.endsWith(".ts") || n.endsWith(".tsx")),
  CODE,
);

let bad = 0;
for (const [f, re] of jobs) {
  readFileSync(f, "utf8")
    .split("\n")
    .forEach((line, i) => {
      if (re.test(line) && !line.includes(ALLOW)) {
        console.error(`${f}:${i + 1}: stale term: ${line.trim().slice(0, 100)}`);
        bad++;
      }
    });
}

const sources = walk("docs/adr", md)
  .flatMap((f) => readFileSync(f, "utf8").split("\n"))
  .filter((l) => l.startsWith("Source:") || /\bSource:/.test(l))
  .join("\n");
for (let k = 1; k <= 16; k++) {
  if (!new RegExp(`\\bK${k}\\b`).test(sources)) {
    console.error(`K${k} is not cited in a Source: line in docs/adr/*.md`);
    bad++;
  }
}
process.exit(bad ? 1 : 0);

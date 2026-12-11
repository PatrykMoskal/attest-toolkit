// Fails on stale terms in live docs and on missing ADR coverage of K1 to K16.
// Excluded: CHANGELOG.md, docs/superpowers/**, spec_1.0*.md, docs/archive/**, .changeset.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const STALE =
  /placeholder token|http\.ts|health-key-unknown|has no effect|\{attest\}|\b(wrapAsync|applyPolicy|verifyAttestedRequest|rejectionFor|sendAttestError)\b|\b(ADVANCE_COUNTER|CONSUME_NONCE|SAVE_KEY|RATE_HIT)_SCRIPT\b/;

const files = [];
const add = (dir, filter) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) continue;
    if (filter(name)) files.push(p);
  }
};
const md = (n) => n.endsWith(".md");
add(".", (n) => n === "README.md" || n === "ROADMAP.md" || n === "RELEASING.md");
add("docs", md);
add("docs/adr", md);
for (const pkg of readdirSync("packages")) {
  add(join("packages", pkg), (n) => n === "README.md");
}

let bad = 0;
for (const f of files) {
  readFileSync(f, "utf8")
    .split("\n")
    .forEach((line, i) => {
      if (STALE.test(line)) {
        console.error(`${f}:${i + 1}: stale term: ${line.trim().slice(0, 100)}`);
        bad++;
      }
    });
}

const adrs = readdirSync("docs/adr")
  .filter(md)
  .map((n) => readFileSync(join("docs/adr", n), "utf8"))
  .join("\n");
for (let k = 1; k <= 16; k++) {
  if (!new RegExp(`\\bK${k}\\b`).test(adrs)) {
    console.error(`K${k} is not referenced in docs/adr/*.md`);
    bad++;
  }
}
process.exit(bad ? 1 : 0);

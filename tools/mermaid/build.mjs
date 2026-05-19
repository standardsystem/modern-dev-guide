// Convert all *.mmd under ../../docs/**/images/ to *.png next to each source.
// Usage: pnpm run build
import { readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname, basename, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..", "..");
const DOCS_DIR = join(REPO_ROOT, "docs");

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) out.push(...walk(p));
    else if (st.isFile() && p.endsWith(".mmd")) out.push(p);
  }
  return out;
}

if (!existsSync(DOCS_DIR)) {
  console.error(`docs/ not found at ${DOCS_DIR}`);
  process.exit(1);
}

const sources = walk(DOCS_DIR);
if (sources.length === 0) {
  console.log("No .mmd files found under docs/**.");
  process.exit(0);
}

const isWin = process.platform === "win32";
const mmdc = isWin
  ? join(__dirname, "node_modules", ".bin", "mmdc.cmd")
  : join(__dirname, "node_modules", ".bin", "mmdc");

let failures = 0;
for (const src of sources) {
  const dst = src.replace(/\.mmd$/, ".png");
  const rel = relative(REPO_ROOT, src);
  process.stdout.write(`[mermaid] ${rel} -> ${basename(dst)} ... `);
  const r = spawnSync(mmdc, ["-i", src, "-o", dst, "-t", "neutral", "-b", "white", "--scale", "2"], {
    stdio: ["ignore", "pipe", "pipe"],
    shell: isWin,
  });
  if (r.status === 0) {
    console.log("ok");
  } else {
    failures++;
    console.log("FAILED");
    if (r.stderr) process.stderr.write(r.stderr.toString());
  }
}

if (failures > 0) {
  console.error(`\n${failures} file(s) failed.`);
  process.exit(1);
}
console.log(`\nBuilt ${sources.length} diagram(s).`);

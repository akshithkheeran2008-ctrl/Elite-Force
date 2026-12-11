#!/usr/bin/env node
/**
 * @file check-bundle-budget.mjs
 * Performance budget check for the production bundle.
 * Runs after `npm run build`. Gzips every JS chunk in dist/assets and
 * fails when the bundle grows past the budgets below.
 * Budgets (gzip): total JS 128 KB, largest single chunk 85 KB.
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

function out(line) {
  process.stdout.write(`${line}\n`);
}
function err(line) {
  process.stderr.write(`${line}\n`);
}

const TOTAL_JS_GZIP_BUDGET_KB = 128;
const MAX_CHUNK_GZIP_BUDGET_KB = 85;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assetsDir = join(root, 'dist', 'assets');

if (!existsSync(assetsDir)) {
  err(`✖ dist/assets not found — run 'npm run build' first.`);
  process.exit(1);
}

const jsFiles = readdirSync(assetsDir).filter((f) => f.endsWith('.js'));

if (jsFiles.length === 0) {
  err('✖ No JS chunks found in dist/assets.');
  process.exit(1);
}

const rows = jsFiles
  .map((file) => {
    const raw = readFileSync(join(assetsDir, file));
    const gzip = gzipSync(raw, { level: 9 });
    return { file, rawKb: raw.length / 1024, gzipKb: gzip.length / 1024 };
  })
  .sort((a, b) => b.gzipKb - a.gzipKb);

const totalGzipKb = rows.reduce((sum, r) => sum + r.gzipKb, 0);
const largest = rows[0];

out('Bundle budget check (gzip):\n');
for (const r of rows) {
  out(`  ${r.gzipKb.toFixed(1).padStart(7)} KB gzip  (${r.rawKb.toFixed(0)} KB raw)  ${r.file}`);
}
out(`\n  Total JS: ${totalGzipKb.toFixed(1)} KB gzip (budget ${TOTAL_JS_GZIP_BUDGET_KB} KB)`);
out(
  `  Largest chunk: ${largest.file} at ${largest.gzipKb.toFixed(1)} KB gzip (budget ${MAX_CHUNK_GZIP_BUDGET_KB} KB)`
);

const failures = [];
if (totalGzipKb > TOTAL_JS_GZIP_BUDGET_KB) {
  failures.push(
    `Total JS ${totalGzipKb.toFixed(1)} KB exceeds budget ${TOTAL_JS_GZIP_BUDGET_KB} KB — ` +
      'split a route, drop a dependency, or raise the budget deliberately.'
  );
}
if (largest.gzipKb > MAX_CHUNK_GZIP_BUDGET_KB) {
  failures.push(
    `${largest.file} at ${largest.gzipKb.toFixed(1)} KB exceeds chunk budget ${MAX_CHUNK_GZIP_BUDGET_KB} KB — ` +
      'code-split the route or lazy-load the heavy part.'
  );
}

if (failures.length > 0) {
  err(`\n✖ Performance budget FAILED:\n  - ${failures.join('\n  - ')}`);
  process.exit(1);
}

out('\n✓ Performance budget passed.');

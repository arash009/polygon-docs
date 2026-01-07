import fs from 'node:fs';
import path from 'node:path';

const repoRoot = process.cwd();
const args = process.argv.slice(2);

function getArg(name, fallback = null) {
  const idx = args.indexOf(name);
  if (idx === -1) return fallback;
  const val = args[idx + 1];
  if (!val || val.startsWith('--')) return fallback;
  return val;
}

const OUT_DIR = path.resolve(repoRoot, getArg('--dir', 'out'));
const LIMIT_MIB = Number(getArg('--limit-mib', '25')) || 25;
const LIMIT_BYTES = Math.floor(LIMIT_MIB * 1024 * 1024);
const QUIET = args.includes('--quiet');

function log(...a) {
  if (!QUIET) console.log(...a);
}

function fmtBytes(n) {
  const mib = n / (1024 * 1024);
  return `${mib.toFixed(2)} MiB (${n.toLocaleString()} bytes)`;
}

function explain(relPath) {
  if (relPath === 'out/api/search') {
    return [
      'Static Orama search database export (client-side static search).',
      'This is downloaded + parsed by browsers and is also subject to Cloudflare Workers asset size limits.',
      'Common fixes: exclude large sections from indexing (e.g. zkEVM), reduce chunking, or change search backend.',
    ].join(' ');
  }

  const lower = relPath.toLowerCase();
  if (/\.(mp4|mov|mkv|avi)$/.test(lower)) {
    return 'Video assets often exceed Workers file limits; consider hosting elsewhere or compressing/transcoding.';
  }
  if (/\.(png|jpe?g|gif|webp|svg)$/.test(lower)) {
    return 'Large image asset; consider resizing, compressing, or converting to a more efficient format.';
  }
  if (/\.(pdf|zip|tar|gz|7z)$/.test(lower)) {
    return 'Large binary/document archive; consider hosting elsewhere or splitting.';
  }
  return 'File exceeds the Cloudflare Workers per-asset size limit; investigate and reduce or relocate.';
}

function walkFiles(dirAbs, out = []) {
  for (const ent of fs.readdirSync(dirAbs, { withFileTypes: true })) {
    const abs = path.join(dirAbs, ent.name);
    if (ent.isDirectory()) walkFiles(abs, out);
    else if (ent.isFile()) out.push(abs);
  }
  return out;
}

function main() {
  if (!fs.existsSync(OUT_DIR)) {
    console.error(`Missing output directory: ${OUT_DIR}`);
    process.exit(2);
  }

  const files = walkFiles(OUT_DIR);
  const oversized = [];

  for (const abs of files) {
    const st = fs.statSync(abs);
    if (st.size > LIMIT_BYTES) {
      oversized.push({ abs, size: st.size });
    }
  }

  if (oversized.length === 0) {
    log(`✓ Artifact size check passed (limit: ${LIMIT_MIB} MiB per file).`);
    return;
  }

  oversized.sort((a, b) => b.size - a.size);
  console.error(`✗ Artifact size check failed (limit: ${LIMIT_MIB} MiB per file).`);
  console.error(`Found ${oversized.length} oversized file(s) in ${OUT_DIR}:`);

  for (const { abs, size } of oversized) {
    const rel = path.relative(repoRoot, abs).split(path.sep).join('/');
    console.error(`\n- ${rel}`);
    console.error(`  size: ${fmtBytes(size)}`);
    console.error(`  reason: ${explain(rel)}`);
  }

  process.exit(1);
}

main();


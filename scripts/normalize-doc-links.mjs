import fs from 'node:fs';
import path from 'node:path';

const repoRoot = process.cwd();
const docsRoot = path.join(repoRoot, 'content', 'docs');

const args = process.argv.slice(2);
const WRITE = args.includes('--write');
const QUIET = args.includes('--quiet');

function getArg(name, fallback = null) {
  const idx = args.indexOf(name);
  if (idx === -1) return fallback;
  const val = args[idx + 1];
  if (!val || val.startsWith('--')) return fallback;
  return val;
}

const scopeArg = getArg('--dir', 'content/docs/tools/zkevm');
const scopeDir = path.resolve(repoRoot, scopeArg);

function log(...a) {
  if (!QUIET) console.log(...a);
}

function splitFrontmatter(mdx) {
  if (!mdx.startsWith('---\n')) return { frontmatter: '', body: mdx };
  const end = mdx.indexOf('\n---\n', 4);
  if (end === -1) return { frontmatter: '', body: mdx };
  const fm = mdx.slice(0, end + '\n---\n'.length);
  const body = mdx.slice(end + '\n---\n'.length);
  return { frontmatter: fm, body };
}

function splitByFences(s) {
  const parts = [];
  const re = /^```.*$[\s\S]*?^```\s*$/gm;
  let last = 0;
  let m;
  while ((m = re.exec(s))) {
    if (m.index > last) parts.push({ type: 'text', value: s.slice(last, m.index) });
    parts.push({ type: 'code', value: m[0] });
    last = m.index + m[0].length;
  }
  if (last < s.length) parts.push({ type: 'text', value: s.slice(last) });
  return parts;
}

function isExternal(href) {
  return /^https?:\/\//i.test(href);
}

function isSkippable(href) {
  return (
    !href ||
    href.startsWith('#') ||
    href.startsWith('mailto:') ||
    href.startsWith('tel:') ||
    href.startsWith('javascript:')
  );
}

function isAsset(hrefNoHash) {
  return /\.(png|jpe?g|gif|webp|svg|mp4|mov|pdf|zip|tar|gz|json)$/i.test(hrefNoHash);
}

function routeFromDocFile(absFile) {
  const rel = path.relative(docsRoot, absFile).split(path.sep).join('/');
  const noExt = rel.replace(/\.mdx$/i, '').replace(/\.md$/i, '');
  if (noExt.endsWith('/index')) {
    const base = noExt.slice(0, -'/index'.length);
    return '/' + base + (base ? '/' : '');
  }
  return '/' + noExt + '/';
}

function exists(p) {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
}

function resolveDocTarget(fromFileAbs, hrefNoHash) {
  const fromDir = path.dirname(fromFileAbs);
  const candidateBase = path.resolve(fromDir, hrefNoHash);

  // Directory -> index.mdx
  if (exists(candidateBase) && fs.statSync(candidateBase).isDirectory()) {
    const idx = path.join(candidateBase, 'index.mdx');
    if (exists(idx)) return idx;
  }

  // Exact file
  if (exists(candidateBase) && fs.statSync(candidateBase).isFile()) return candidateBase;

  // Try extensions
  if (!/\.[a-z0-9]+$/i.test(candidateBase)) {
    const mdx = candidateBase + '.mdx';
    if (exists(mdx)) return mdx;
    const md = candidateBase + '.md';
    if (exists(md)) return md;
  }

  // Try "folder/index.mdx" for no-ext candidates (common in docs)
  if (!/\.[a-z0-9]+$/i.test(candidateBase)) {
    const idx = path.join(candidateBase, 'index.mdx');
    if (exists(idx)) return idx;
  }

  return null;
}

function normalizeHref(fromFileAbs, rawHref) {
  const href = rawHref.trim();
  if (isSkippable(href) || isExternal(href) || href.startsWith('/')) return null;

  // Strip surrounding <...> if present
  const unwrapped =
    href.startsWith('<') && href.endsWith('>') ? href.slice(1, -1).trim() : href;

  // Preserve title part: (url "title")
  const firstSpace = unwrapped.search(/\s/);
  const urlPart = firstSpace === -1 ? unwrapped : unwrapped.slice(0, firstSpace);
  const rest = firstSpace === -1 ? '' : unwrapped.slice(firstSpace);

  const hashIdx = urlPart.indexOf('#');
  const hrefNoHash = hashIdx === -1 ? urlPart : urlPart.slice(0, hashIdx);
  const hash = hashIdx === -1 ? '' : urlPart.slice(hashIdx);

  if (!hrefNoHash || isAsset(hrefNoHash)) return null;

  const target = resolveDocTarget(fromFileAbs, hrefNoHash);
  if (!target) return null;

  const route = routeFromDocFile(target) + (hash || '');
  return route + (rest || '');
}

function rewriteMarkdownLinks(fromFileAbs, text) {
  // Replace markdown links: ](href)
  return text.replace(/\]\(([^)]+)\)/g, (full, inner) => {
    // Skip images: ![alt](...)
    const before = text.slice(Math.max(0, arguments[arguments.length - 2] - 2), arguments[arguments.length - 2]);
    if (before.endsWith('!')) return full;

    const next = normalizeHref(fromFileAbs, inner);
    if (!next) return full;
    return `](${next})`;
  });
}

function rewriteHtmlHrefs(fromFileAbs, text) {
  // Replace href="..." and href='...'
  return text.replace(/\shref=(?:"([^"]+)"|'([^']+)')/gi, (full, d1, d2) => {
    const raw = d1 ?? d2 ?? '';
    const next = normalizeHref(fromFileAbs, raw);
    if (!next) return full;
    if (d1 != null) return ` href="${next}"`;
    return ` href='${next}'`;
  });
}

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(abs, out);
    else if (ent.isFile() && abs.endsWith('.mdx')) out.push(abs);
  }
  return out;
}

function main() {
  if (!exists(scopeDir) || !fs.statSync(scopeDir).isDirectory()) {
    console.error(`Missing --dir directory: ${scopeDir}`);
    process.exit(2);
  }

  const files = walk(scopeDir);
  let changed = 0;
  let rewrittenLinks = 0;

  for (const file of files) {
    const before = fs.readFileSync(file, 'utf8');
    const { frontmatter, body } = splitFrontmatter(before);

    let touched = false;
    const afterBody = splitByFences(body)
      .map((p) => {
        if (p.type === 'code') return p.value;
        const once = rewriteMarkdownLinks(file, p.value);
        const twice = rewriteHtmlHrefs(file, once);
        if (twice !== p.value) touched = true;
        // Count approximate rewritten occurrences (best-effort)
        if (twice !== p.value) rewrittenLinks += 1;
        return twice;
      })
      .join('');

    const after = frontmatter + afterBody;
    if (after !== before) {
      changed++;
      if (WRITE) fs.writeFileSync(file, after, 'utf8');
    }
  }

  log(`Scanned ${files.length} file(s) under ${path.relative(repoRoot, scopeDir)}`);
  log(`${WRITE ? 'Updated' : 'Would update'} ${changed} file(s)`);
  log(`Touched segments: ${rewrittenLinks}`);
  if (!WRITE && changed > 0) log('Run with --write to apply changes.');
}

main();


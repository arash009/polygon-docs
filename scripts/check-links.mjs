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

const OUT_DIR = path.resolve(repoRoot, getArg('--out', 'out'));
const PAGE_PREFIX = getArg('--page-prefix', null); // only scan pages whose route starts with this prefix
const QUIET = args.includes('--quiet');
const FAIL = args.includes('--fail'); // non-zero exit when broken links found
const SHOW_OK = args.includes('--show-ok');
const MAX = Number(getArg('--max', '0')) || 0; // 0 = unlimited

function log(...a) {
  if (!QUIET) console.log(...a);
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

function hasFileExtension(p) {
  return /\.[a-z0-9]+$/i.test(p);
}

function normalizePathname(p) {
  // Ensure pathname starts with /
  if (!p.startsWith('/')) p = '/' + p;
  return p;
}

function decodeMaybe(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function fileExists(absPath) {
  try {
    fs.accessSync(absPath);
    return true;
  } catch {
    return false;
  }
}

function resolveOutTarget(pathname) {
  const clean = decodeMaybe(pathname);
  const abs = path.join(OUT_DIR, clean.replace(/^\/+/, ''));

  // Exact file match (assets, html files, etc.)
  if (fileExists(abs) && fs.statSync(abs).isFile()) return abs;

  // Directory index
  const idx = path.join(abs, 'index.html');
  if (fileExists(idx)) return idx;

  // Some exports may emit .html (fallback)
  if (!hasFileExtension(abs)) {
    const html = abs + '.html';
    if (fileExists(html)) return html;
  }

  return null;
}

function suggestFix(pathname) {
  const p = normalizePathname(pathname);

  // 1) zkEVM moved under /tools
  if (p.startsWith('/zkevm/')) {
    const cand = '/tools' + p;
    const ok = resolveOutTarget(cand);
    if (ok) return cand;
  }

  // 2) matic-js zkEVM subsection moved under /tools/zkevm/matic-js
  if (p.startsWith('/tools/matic-js/zkevm/')) {
    const cand = p.replace('/tools/matic-js/zkevm/', '/tools/zkevm/matic-js/');
    const ok = resolveOutTarget(cand);
    if (ok) return cand;
  }

  // 3) Missing trailing slash (common with static export)
  if (!p.endsWith('/') && !hasFileExtension(p)) {
    const cand = p + '/';
    const ok = resolveOutTarget(cand);
    if (ok) return cand;
  }

  return null;
}

function extractHrefs(html) {
  const out = [];
  // Good enough for our docs output: grab href="..." and href='...'
  const re = /\shref=(?:"([^"]+)"|'([^']+)')/gi;
  let m;
  while ((m = re.exec(html))) {
    out.push(m[1] ?? m[2] ?? '');
  }
  return out;
}

function findHtmlPages(dir) {
  const pages = [];
  function walk(p) {
    for (const ent of fs.readdirSync(p, { withFileTypes: true })) {
      const abs = path.join(p, ent.name);
      if (ent.isDirectory()) {
        // Skip Next static assets
        if (ent.name === '_next') continue;
        walk(abs);
      } else if (ent.isFile() && ent.name.endsWith('.html')) {
        pages.push(abs);
      }
    }
  }
  walk(dir);
  return pages;
}

function routeFromHtmlFile(absHtmlPath) {
  const rel = path.relative(OUT_DIR, absHtmlPath).split(path.sep).join('/');
  if (rel === 'index.html') return '/';
  if (rel.endsWith('/index.html')) return '/' + rel.slice(0, -'/index.html'.length) + '/';
  return '/' + rel;
}

function resolveLinkOnPage(href, pageRoute) {
  // Resolve relative links against pageRoute (which always ends with / for normal pages).
  try {
    const base = new URL('http://local' + (pageRoute.endsWith('/') ? pageRoute : pageRoute + '/'));
    const url = new URL(href, base);
    return { pathname: url.pathname, hash: url.hash || '' };
  } catch {
    return { pathname: null, hash: '' };
  }
}

function main() {
  if (!fileExists(OUT_DIR) || !fs.statSync(OUT_DIR).isDirectory()) {
    console.error(`Missing out dir: ${OUT_DIR}`);
    process.exit(2);
  }

  const htmlPages = findHtmlPages(OUT_DIR);
  log(`Scanning ${htmlPages.length} HTML files under ${OUT_DIR}`);

  /** @type {{from:string, href:string, target:string|null, suggestion:string|null}[]} */
  const broken = [];
  let checked = 0;

  for (const absHtml of htmlPages) {
    const pageRoute = routeFromHtmlFile(absHtml);
    if (PAGE_PREFIX && !pageRoute.startsWith(PAGE_PREFIX)) continue;
    const html = fs.readFileSync(absHtml, 'utf8');
    const hrefs = extractHrefs(html);

    for (const href of hrefs) {
      if (isSkippable(href) || isExternal(href)) continue;

      const { pathname } = resolveLinkOnPage(href, pageRoute);
      if (!pathname) continue;

      const target = resolveOutTarget(pathname);
      checked++;

      if (!target) {
        const suggestion = suggestFix(pathname);
        broken.push({ from: pageRoute, href, target: null, suggestion });
        if (MAX && broken.length >= MAX) break;
      } else if (SHOW_OK) {
        log(`OK  ${pageRoute} -> ${href}`);
      }
    }

    if (MAX && broken.length >= MAX) break;
  }

  if (broken.length === 0) {
    log(`✓ No broken internal links found. Checked ${checked} links.`);
    return;
  }

  log(`✗ Found ${broken.length} broken internal link(s). Checked ${checked} links.`);
  for (const b of broken) {
    const sug = b.suggestion ? `  (suggest: ${b.suggestion})` : '';
    console.log(`- ${b.from} -> ${b.href}${sug}`);
  }

  if (FAIL) process.exit(1);
}

main();


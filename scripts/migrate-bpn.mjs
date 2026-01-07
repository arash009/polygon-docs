import fs from 'node:fs';
import path from 'node:path';

const repoRoot = process.cwd();
const bpnRoot = path.join(repoRoot, 'content', 'docs', 'bpn');

const args = process.argv.slice(2);
const WRITE = args.includes('--write');
const QUIET = args.includes('--quiet');

function log(...a) {
  if (!QUIET) console.log(...a);
}

function exists(p) {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
}

function readUtf8(p) {
  return fs.readFileSync(p, 'utf8');
}

function writeUtf8(p, s) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, s, 'utf8');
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

function parseMetaTs(absPath) {
  const src = readUtf8(absPath);
  // These files are simple `export default { ... }` objects. Evaluate safely in a new Function.
  const fnBody = src.replace(/^\s*export\s+default\s+/, 'return ');
  // eslint-disable-next-line no-new-func
  return new Function(fnBody)();
}

function writeMetaJson(dirAbs, meta) {
  const metaPath = path.join(dirAbs, 'meta.json');
  const formatted = JSON.stringify(meta, null, 2) + '\n';
  if (WRITE) writeUtf8(metaPath, formatted);
}

function removeFile(p) {
  if (!WRITE) return;
  try {
    fs.unlinkSync(p);
  } catch {
    // ignore
  }
}

function routeFromBpnFile(absMdxFile) {
  const rel = path.relative(bpnRoot, absMdxFile).split(path.sep).join('/');
  const noExt = rel.replace(/\.mdx$/i, '').replace(/\.md$/i, '');
  if (noExt.endsWith('/index')) {
    const base = noExt.slice(0, -'/index'.length);
    return '/' + base + (base ? '/' : '');
  }
  if (noExt === 'index') return '/';
  return '/' + noExt + '/';
}

function buildRouteMap() {
  /** @type {Map<string, string>} */
  const map = new Map();

  function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(abs);
      else if (ent.isFile() && abs.endsWith('.mdx')) {
        const unprefixed = routeFromBpnFile(abs);
        const prefixed = '/bpn' + (unprefixed === '/' ? '/' : unprefixed);
        // Store both with/without trailing slash for lookup convenience.
        map.set(unprefixed, prefixed);
        if (unprefixed.endsWith('/') && unprefixed !== '/') {
          map.set(unprefixed.slice(0, -1), prefixed);
        }
      }
    }
  }

  walk(bpnRoot);
  return map;
}

function rewriteAbsoluteBpnLinks(text, routeMap) {
  // Replace markdown links: ](/path...)  and raw href="/path..."
  // Only rewrite if the pathname matches a known BPN route when unprefixed.
  function rewriteUrl(raw) {
    const trimmed = raw.trim();
    if (!trimmed.startsWith('/')) return null;
    if (trimmed.startsWith('/bpn/')) return null;

    // Preserve hashes/queries
    const hashIdx = trimmed.indexOf('#');
    const qIdx = trimmed.indexOf('?');
    const cutIdx =
      hashIdx === -1 ? (qIdx === -1 ? -1 : qIdx) : qIdx === -1 ? hashIdx : Math.min(hashIdx, qIdx);
    const pathname = cutIdx === -1 ? trimmed : trimmed.slice(0, cutIdx);
    const suffix = cutIdx === -1 ? '' : trimmed.slice(cutIdx);

    // Special-case openapi.yaml
    if (pathname === '/openapi.yaml') return '/bpn/openapi.yaml' + suffix;

    const mapped = routeMap.get(pathname);
    if (!mapped) return null;
    return mapped + suffix;
  }

  let out = text;
  // href="..."
  out = out.replace(/\shref=(?:"([^"]+)"|'([^']+)')/gi, (full, d1, d2) => {
    const raw = d1 ?? d2 ?? '';
    const next = rewriteUrl(raw);
    if (!next) return full;
    if (d1 != null) return ` href="${next}"`;
    return ` href='${next}'`;
  });

  // markdown ](...)
  out = out.replace(/\]\(([^)]+)\)/g, (full, inner) => {
    const trimmed = inner.trim();
    // Don't touch external or relative links
    if (!trimmed.startsWith('/')) return full;
    if (/^https?:\/\//i.test(trimmed)) return full;
    const next = rewriteUrl(trimmed);
    if (!next) return full;
    return `](${next})`;
  });

  // Inline code refs to /openapi.yaml
  out = out.replace(/`\/openapi\.yaml`/g, '`/bpn/openapi.yaml`');

  return out;
}

function convertGfmCallouts(text) {
  const lines = text.split(/\r?\n/);
  const out = [];

  const typeMap = {
    TIP: 'tip',
    NOTE: 'info',
    IMPORTANT: 'warn',
    WARNING: 'warn',
    CAUTION: 'warn',
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = line.match(/^>\s*\[!(TIP|NOTE|IMPORTANT|WARNING|CAUTION)\]\s*$/);
    if (!m) {
      out.push(line);
      continue;
    }

    const rawType = m[1];
    const calloutType = typeMap[rawType] ?? 'info';

    // Consume following quoted lines
    const body = [];
    i++;
    while (i < lines.length) {
      const l = lines[i];
      if (!l.startsWith('>')) break;
      // strip leading "> " or ">"
      const stripped = l.replace(/^>\s?/, '');
      body.push(stripped);
      i++;
    }
    i--; // compensate for loop increment

    out.push(`<Callout type="${calloutType}">`);
    out.push('');
    out.push(...body);
    out.push('');
    out.push('</Callout>');
    out.push('');
  }

  return out.join('\n');
}

function stripTopH1(body) {
  const lines = body.split(/\r?\n/);

  // Skip leading blank lines
  let i = 0;
  while (i < lines.length && lines[i].trim() === '') i++;

  if (i < lines.length && /^#\s+/.test(lines[i])) {
    // Remove the H1 line
    lines.splice(i, 1);
    // Remove immediate following blank line(s)
    while (i < lines.length && lines[i].trim() === '') lines.splice(i, 1);
    return lines.join('\n');
  }

  return body;
}

function removeNextraImports(body) {
  // Remove lines importing from nextra/components
  return body
    .split(/\r?\n/)
    .filter((l) => !/^\s*import\s+\{\s*Steps\s*\}\s+from\s+['"]nextra\/components['"]\s*;?\s*$/.test(l))
    .join('\n');
}

function walk(dir, outFiles = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(abs, outFiles);
    else if (ent.isFile() && abs.endsWith('.mdx')) outFiles.push(abs);
  }
  return outFiles;
}

function main() {
  if (!exists(bpnRoot)) {
    console.error(`Missing BPN docs directory: ${bpnRoot}`);
    process.exit(2);
  }

  // 1) meta.json generation from _meta.ts
  const rootMetaTs = path.join(bpnRoot, '_meta.ts');
  const apiMetaTs = path.join(bpnRoot, 'api-reference', '_meta.ts');
  const guidesMetaTs = path.join(bpnRoot, 'guides', '_meta.ts');

  const rootMeta = exists(rootMetaTs) ? parseMetaTs(rootMetaTs) : null;
  if (!rootMeta || typeof rootMeta !== 'object') {
    console.error(`Could not parse ${rootMetaTs}`);
    process.exit(1);
  }

  const rootPages = Object.keys(rootMeta);
  writeMetaJson(bpnRoot, {
    title: 'BPN',
    description: 'Borderless Payments Network (BPN) documentation',
    root: true,
    pages: rootPages,
  });

  if (exists(apiMetaTs)) {
    const apiMeta = parseMetaTs(apiMetaTs);
    writeMetaJson(path.join(bpnRoot, 'api-reference'), {
      title: rootMeta['api-reference'] ?? 'API reference',
      pages: Object.keys(apiMeta),
    });
  }

  if (exists(guidesMetaTs)) {
    const guidesMeta = parseMetaTs(guidesMetaTs);
    writeMetaJson(path.join(bpnRoot, 'guides'), {
      title: rootMeta.guides ?? 'Guides',
      pages: Object.keys(guidesMeta),
    });
  }

  // Remove _meta.ts (Fumadocs uses meta.json)
  removeFile(rootMetaTs);
  removeFile(apiMetaTs);
  removeFile(guidesMetaTs);

  // 2) content normalization
  const routeMap = buildRouteMap();
  const files = walk(bpnRoot);

  let changed = 0;

  for (const file of files) {
    const before = readUtf8(file);
    const { frontmatter, body: body0 } = splitFrontmatter(before);

    // Operate only outside code fences
    const afterBody = splitByFences(body0)
      .map((p) => {
        if (p.type === 'code') return p.value;
        let t = p.value;
        t = removeNextraImports(t);
        t = convertGfmCallouts(t);
        t = stripTopH1(t);
        t = rewriteAbsoluteBpnLinks(t, routeMap);
        return t;
      })
      .join('');

    const after = frontmatter + afterBody;
    if (after !== before) {
      changed++;
      if (WRITE) writeUtf8(file, after);
    }
  }

  log(`WRITE=${WRITE ? 'yes' : 'no'}`);
  log(`Processed ${files.length} MDX file(s) under content/docs/bpn`);
  log(`${WRITE ? 'Updated' : 'Would update'} ${changed} file(s)`);
  if (!WRITE && changed) log('Run with --write to apply changes.');
}

main();


import fs from 'node:fs';
import path from 'node:path';

const repoRoot = process.cwd();

const args = process.argv.slice(2);
const WRITE = args.includes('--write');
const QUIET = args.includes('--quiet');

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

function escapeAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

const typeMap = {
  note: 'info',
  info: 'info',
  tip: 'tip',
  warning: 'warn',
  warn: 'warn',
  danger: 'error',
  important: 'warn',
  caution: 'warn',
  success: 'success',
  example: 'info',
  idea: 'idea',
};

function convertMkDocsAdmonitions(text) {
  const lines = text.split(/\r?\n/);
  const out = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Supports:
    // - "!!!caution"
    // - "!!! caution"
    // - "!!! info Remark"
    // - '!!!info "Batch rate"'
    const m = line.match(/^(\s*)!!!\s*(\w+)(?:\s+(.*))?\s*$/);
    if (!m) {
      out.push(line);
      continue;
    }

    const indent = m[1] ?? '';
    const rawType = (m[2] ?? '').toLowerCase();
    const restRaw = (m[3] ?? '').trim();

    const calloutType = typeMap[rawType] ?? 'info';

    // Collect indented body (MkDocs requires 4 spaces, but we also accept a tab).
    const body = [];
    let j = i + 1;
    while (j < lines.length) {
      const l = lines[j];
      if (l.trim() === '') {
        body.push('');
        j++;
        continue;
      }

      const indent4 = indent + '    ';
      const indentTab = indent + '\t';
      if (l.startsWith(indent4)) {
        body.push(l.slice(indent4.length));
        j++;
        continue;
      }
      if (l.startsWith(indentTab)) {
        body.push(l.slice(indentTab.length));
        j++;
        continue;
      }
      break;
    }

    // If there is an indented body, treat rest as a title.
    // If there is no indented body, treat rest as inline content.
    let title = '';
    let contentLines = body;

    if (body.length > 0) {
      title = restRaw;
      contentLines = body;
    } else if (restRaw) {
      title = '';
      contentLines = [restRaw];
    }

    // Strip quotes around titles: "Remark" -> Remark
    if (title.startsWith('"') && title.endsWith('"') && title.length >= 2) {
      title = title.slice(1, -1);
    }

    const titleAttr = title ? ` title="${escapeAttr(title)}"` : '';
    out.push(`${indent}<Callout type="${calloutType}"${titleAttr}>`);
    out.push('');
    for (const cl of contentLines) out.push(cl ? `${indent}${cl}` : '');
    out.push('');
    out.push(`${indent}</Callout>`);
    out.push('');

    i = j - 1;
  }

  return out.join('\n');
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
  const target = path.join(repoRoot, 'content', 'docs', 'tools', 'zkevm');
  const files = walk(target);

  let changed = 0;
  for (const file of files) {
    const before = fs.readFileSync(file, 'utf8');
    const { frontmatter, body } = splitFrontmatter(before);

    const convertedBody = splitByFences(body)
      .map((p) => (p.type === 'code' ? p.value : convertMkDocsAdmonitions(p.value)))
      .join('');

    const after = frontmatter + convertedBody;
    if (after !== before) {
      changed++;
      if (WRITE) fs.writeFileSync(file, after, 'utf8');
    }
  }

  log(`Scanned ${files.length} MDX files under tools/zkevm`);
  log(`${WRITE ? 'Updated' : 'Would update'} ${changed} file(s)`);

  if (!WRITE && changed > 0) {
    log('Run with --write to apply changes.');
  }
}

main();


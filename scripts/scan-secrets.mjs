#!/usr/bin/env node
// Scans the extension build output (directories and .zip files) for secrets and
// source maps. Exits with code 1 when anything is found.
//
// Usage: node scripts/scan-secrets.mjs [path ...]
// Default path: apps/extension/.output
import { readdir, readFile, stat } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const defaultTarget = join(repoRoot, 'apps/extension/.output');

/** Content patterns. Word boundaries avoid false positives such as "task-" or "disk-". */
const CONTENT_PATTERNS = [
  { name: 'Anthropic key (sk-ant-)', re: /\bsk-ant-/ },
  { name: 'OpenAI-style key (sk-)', re: /\bsk-[A-Za-z0-9_-]{8,}/ },
  { name: 'Stripe live key (sk_live_)', re: /\bsk_live_/ },
  { name: 'Stripe test key (sk_test_)', re: /\bsk_test_/ },
  { name: 'Stripe webhook secret (whsec_)', re: /\bwhsec_/ },
  { name: 'Stripe restricted key (rk_live_)', re: /\brk_live_/ },
  { name: 'AWS access key id (AKIA)', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'Private key block', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'Supabase service_role', re: /service_role/ },
  { name: 'sourceMappingURL comment', re: /sourceMappingURL/ },
];

const TEXT_EXT = /\.(js|mjs|cjs|css|html|json|txt|md|svg|map|xml|webmanifest)$/i;

/** @type {{ file: string; issue: string }[]} */
const findings = [];
let scannedFiles = 0;

function scanBuffer(label, name, buf) {
  scannedFiles++;
  if (/\.map$/i.test(name)) findings.push({ file: label, issue: 'source map file (.map)' });
  if (!TEXT_EXT.test(name)) return;
  const text = buf.toString('utf8');
  for (const { name: pname, re } of CONTENT_PATTERNS) {
    if (re.test(text)) findings.push({ file: label, issue: pname });
  }
}

/** Minimal ZIP reader (central directory + stored/deflate entries). */
function* zipEntries(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip file (no end of central directory)');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('corrupt central directory');
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;

    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(start, start + compSize);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) data = inflateRawSync(raw);
    else throw new Error(`unsupported zip compression method ${method} for ${name}`);
    yield { name, data };
  }
}

async function scanPath(path) {
  const s = await stat(path);
  if (s.isDirectory()) {
    for (const entry of await readdir(path)) await scanPath(join(path, entry));
    return;
  }
  const label = relative(repoRoot, path);
  const buf = await readFile(path);
  if (/\.zip$/i.test(path)) {
    for (const { name, data } of zipEntries(buf)) scanBuffer(`${label}!/${name}`, name, data);
    return;
  }
  scanBuffer(label, path, buf);
}

const targets = process.argv.slice(2).map((t) => resolve(t));
if (targets.length === 0) targets.push(defaultTarget);

for (const target of targets) {
  try {
    await stat(target);
  } catch {
    console.error(`scan-secrets: target not found: ${target}. Build the extension first.`);
    process.exit(1);
  }
  await scanPath(target);
}

if (findings.length > 0) {
  console.error(`scan-secrets: FAILED, ${findings.length} finding(s):`);
  for (const f of findings) console.error(`  - ${f.file}: ${f.issue}`);
  process.exit(1);
}

console.log(`scan-secrets: OK, ${scannedFiles} file(s) scanned, no secrets or source maps found.`);

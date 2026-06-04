#!/usr/bin/env node
import { Command } from 'commander';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import pLimit from 'p-limit';
import kleur from 'kleur';
import { optimizeOne } from './optimize.js';

const program = new Command();

// Presets bundle sensible defaults for SSIM target + encoder effort.
// "balanced" is the default — tuned for WebP at the size/quality sweet spot.
const PRESETS = {
  balanced: { quality: 0.97, effort: 6, formats: 'webp' }, // default
  quality:  { quality: 0.99, effort: 7, formats: 'webp' }, // bigger, near-lossless
  size:     { quality: 0.95, effort: 8, formats: 'webp' }, // smaller, still good
  extreme:  { quality: 0.92, effort: 9, formats: 'webp' }, // smallest, web-grade
  auto:     { quality: 0.97, effort: 6, formats: 'auto' }, // shop all formats
};

program
  .name('imgopt')
  .description('Local CLI image optimizer — quality-targeted, multi-encoder.')
  .version('0.1.0', '-v, --version')
  .argument('<inputs...>', 'image files or directories')
  .option('-o, --out <dir>', 'output directory (default: alongside input as *.opt.<ext>)')
  .option('-p, --preset <name>', `preset: ${Object.keys(PRESETS).join('|')}`, 'balanced')
  .option('-q, --quality <ssim>', 'min SSIM target (0..1) — overrides preset', parseFloat)
  .option('-f, --formats <list>', 'candidate formats (jpeg,png,webp,avif) or "auto" — overrides preset')
  .option('--keep-format', 'never change container format (jpg stays jpg, etc.)')
  .option('--lossless', 'restrict to lossless encodings only')
  .option('--strip', 'strip metadata (default: on)', true)
  .option('--no-strip', 'preserve metadata')
  .option('-j, --concurrency <n>', 'parallel files', (v) => parseInt(v, 10), 4)
  .option('--effort <n>', 'encoder effort 1..10 (slower = smaller) — overrides preset', (v) => parseInt(v, 10))
  .option('--dry-run', 'compute results, do not write files')
  .option('--json', 'emit JSON report to stdout')
  .parse(process.argv);

const rawOpts = program.opts();
const preset = PRESETS[rawOpts.preset];
if (!preset) {
  console.error(kleur.red(`unknown preset "${rawOpts.preset}". valid: ${Object.keys(PRESETS).join(', ')}`));
  process.exit(1);
}
// Explicit flags win over preset values.
const opts = {
  ...rawOpts,
  quality: rawOpts.quality ?? preset.quality,
  effort:  rawOpts.effort  ?? preset.effort,
  formats: rawOpts.formats ?? preset.formats,
};
// `inputs` carries the source root for each file so the output can mirror the
// folder structure under `--out`. For loose files the root is the file's dir.
const inputs = await expandInputs(program.args);

if (inputs.length === 0) {
  console.error(kleur.red('no input images found'));
  process.exit(1);
}

const limit = pLimit(opts.concurrency);
const results = await Promise.all(inputs.map((f) => limit(() => safeRun(f.file, f.root))));

if (opts.json) {
  process.stdout.write(JSON.stringify(results, null, 2) + '\n');
} else {
  printTable(results);
}

async function safeRun(file, root) {
  try {
    return await optimizeOne(file, { ...opts, sourceRoot: root });
  } catch (err) {
    return { input: file, error: formatError(err) };
  }
}

function formatError(err) {
  return err?.shortMessage ?? err?.message ?? String(err);
}

async function expandInputs(args) {
  const out = [];
  for (const a of args) {
    const st = await fs.stat(a).catch(() => null);
    if (!st) continue;
    if (st.isDirectory()) {
      for (const entry of await fs.readdir(a, { recursive: true })) {
        const p = path.join(a, entry);
        if (!isImage(p)) continue;
        const pst = await fs.stat(p).catch(() => null);
        if (pst?.isFile()) out.push({ file: p, root: a });
      }
    } else if (isImage(a)) {
      out.push({ file: a, root: path.dirname(a) });
    }
  }
  return out;
}

function isImage(p) {
  // Skip prior outputs so re-runs are idempotent.
  if (/\.opt\.(jpe?g|png|webp|avif|jxl|tiff?)$/i.test(p)) return false;
  return /\.(jpe?g|png|webp|avif|jxl|tiff?)$/i.test(p);
}

function printTable(rows) {
  const fmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(2) + 'MB' : (n / 1e3).toFixed(1) + 'KB');
  for (const r of rows) {
    if (r.error) {
      console.log(kleur.red('✗ ' + r.input + ' — ' + r.error));
      continue;
    }
    const pct = ((1 - r.outSize / r.inSize) * 100).toFixed(1);
    const color = pct > 0 ? kleur.green : kleur.yellow;
    console.log(
      color(`✓ ${path.basename(r.input)} ` +
        `${fmt(r.inSize)} → ${fmt(r.outSize)} (-${pct}%) ` +
        `[${r.encoder} q=${r.quality} ssim=${r.ssim.toFixed(4)}]`)
    );
  }
  const totalIn = rows.reduce((s, r) => s + (r.inSize || 0), 0);
  const totalOut = rows.reduce((s, r) => s + (r.outSize || 0), 0);
  if (rows.length > 1) {
    const pct = ((1 - totalOut / totalIn) * 100).toFixed(1);
    console.log(kleur.bold(`\nTotal: ${fmt(totalIn)} → ${fmt(totalOut)} (-${pct}%)`));
  }
}

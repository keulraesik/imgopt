import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { execa } from 'execa';
import sharp from 'sharp';
import { optimizeOne } from '../src/optimize.js';

test('PNG keep-format survives pngquant quality-gate failures', async (t) => {
  if (!(await hasBin('pngquant'))) {
    t.skip('pngquant is not installed');
    return;
  }

  const inputBuf = await makeHighEntropyPng();
  const oldRange = await execa(
    'pngquant',
    ['--quality', '66-81', '--speed', '1', '--strip', '--force', '--output', '-', '-'],
    { input: inputBuf, encoding: 'buffer', reject: false }
  );
  assert.equal(oldRange.exitCode, 99);

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'imgopt-pngquant-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const input = path.join(dir, '99.png');
  await fs.writeFile(input, inputBuf);

  const result = await optimizeOne(input, {
    keepFormat: true,
    dryRun: true,
    out: path.join(dir, 'out'),
    sourceRoot: dir,
    quality: 0.97,
    effort: 6,
    strip: true,
    formats: 'webp',
  });

  assert.equal(result.format, 'png');
  assert.equal(result.output, path.join(dir, 'out', '99.png'));
  assert.ok(result.outSize > 0);
});

async function hasBin(name) {
  try {
    await execa(name, ['--version']);
    return true;
  } catch {
    return false;
  }
}

async function makeHighEntropyPng() {
  const width = 256;
  const height = 256;
  const raw = Buffer.alloc(width * height * 3);
  let seed = 0x9e3779b9;

  for (let i = 0; i < raw.length; i += 3) {
    seed = next(seed);
    raw[i] = seed & 255;
    raw[i + 1] = (seed >>> 8) & 255;
    raw[i + 2] = (seed >>> 16) & 255;
  }

  return sharp(raw, { raw: { width, height, channels: 3 } })
    .png({ compressionLevel: 9, palette: false })
    .toBuffer();
}

function next(seed) {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return seed >>> 0;
}

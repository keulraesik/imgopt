import sharp from 'sharp';
import { execa } from 'execa';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

/**
 * PNG strategy:
 *   1. pngquant — lossy palette reduction (huge wins on flat/UI images).
 *   2. oxipng   — lossless deflate optimization on the quantized output.
 *
 * Both are external binaries. If unavailable we fall back to sharp's libpng.
 *
 * We treat PNG as a "quality search" target by mapping the search quality
 * (50..95) onto pngquant's min/max quality range. This lets the optimizer's
 * binary search choose the smallest palette that still meets the SSIM target.
 */
export const encodePng = {
  name: 'pngquant+oxipng',
  lossless: false,
  qMin: 40,
  qMax: 95,
  async encode(input, { quality, effort, strip }) {
    // sharp pre-pass: normalize, strip metadata, ensure PNG container.
    const normalized = await sharp(input, { failOn: 'none' })
      .rotate()
      .png({ compressionLevel: 9, palette: false })
      .withMetadata(strip ? {} : undefined)
      .toBuffer();

    const quantized = (await hasBin('pngquant'))
      ? await runPngquant(normalized, quality)
      : normalized;

    return (await hasBin('oxipng'))
      ? await runOxipng(quantized, effort)
      : quantized;
  },
};

async function runPngquant(buf, quality) {
  const minQ = Math.max(0, quality - 15);
  const maxQ = Math.min(100, quality);
  const { stdout } = await execa(
    'pngquant',
    ['--quality', `${minQ}-${maxQ}`, '--speed', '1', '--strip', '--force', '--output', '-', '-'],
    { input: buf, encoding: 'buffer' }
  );
  return stdout;
}

async function runOxipng(buf, effort) {
  // oxipng needs file IO; use a temp file.
  const tmp = path.join(os.tmpdir(), `imgopt-${crypto.randomUUID()}.png`);
  await fs.writeFile(tmp, buf);
  try {
    await execa('oxipng', [
      '-o', String(Math.min(6, Math.max(2, effort))),
      '--strip', 'safe',
      '--alpha',
      tmp,
    ]);
    return await fs.readFile(tmp);
  } finally {
    await fs.unlink(tmp).catch(() => {});
  }
}

const _binCache = new Map();
async function hasBin(name) {
  if (_binCache.has(name)) return _binCache.get(name);
  try {
    await execa(name, ['--version']);
    _binCache.set(name, true);
    return true;
  } catch {
    _binCache.set(name, false);
    return false;
  }
}

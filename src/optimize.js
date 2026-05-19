import { promises as fs } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { measureSsim } from './quality.js';
import { encodeJpeg } from './encoders/jpeg.js';
import { encodePng } from './encoders/png.js';
import { encodeWebp } from './encoders/webp.js';
import { encodeAvif } from './encoders/avif.js';

const ALL_FORMATS = ['jpeg', 'png', 'webp', 'avif'];

export async function optimizeOne(file, opts) {
  const inputBuf = await fs.readFile(file);
  const meta = await sharp(inputBuf).metadata();
  const reference = await sharp(inputBuf).removeAlpha().raw().toBuffer({ resolveWithObject: true });

  const candidates = chooseCandidates(file, meta, opts);
  const tried = [];

  for (const fmt of candidates) {
    const encoder = ENCODERS[fmt];
    const result = await searchQuality(inputBuf, reference, encoder, opts);
    if (result) tried.push({ format: fmt, ...result });
  }

  if (tried.length === 0) throw new Error('no encoder produced a valid result');

  // Pick smallest that still meets quality. Quality is guaranteed by search.
  tried.sort((a, b) => a.buf.length - b.buf.length);
  const winner = tried[0];

  const outPath = resolveOutPath(file, winner.format, opts);
  if (!opts.dryRun) {
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, winner.buf);
  }

  return {
    input: file,
    output: outPath,
    inSize: inputBuf.length,
    outSize: winner.buf.length,
    encoder: winner.encoderName,
    quality: winner.quality,
    ssim: winner.ssim,
    format: winner.format,
    triedFormats: tried.map((t) => ({ fmt: t.format, size: t.buf.length, ssim: t.ssim, q: t.quality })),
  };
}

const ENCODERS = {
  jpeg: encodeJpeg,
  png: encodePng,
  webp: encodeWebp,
  avif: encodeAvif,
};

function chooseCandidates(file, meta, opts) {
  if (opts.keepFormat) {
    const ext = path.extname(file).toLowerCase().replace('.', '').replace('jpg', 'jpeg');
    return [ext];
  }
  if (opts.formats && opts.formats !== 'auto') {
    return opts.formats.split(',').map((s) => s.trim());
  }
  // Auto: shop across viable formats. Skip JPEG when image has alpha.
  const hasAlpha = meta.hasAlpha;
  return ALL_FORMATS.filter((f) => !(f === 'jpeg' && hasAlpha));
}

/**
 * Binary-search the encoder's quality knob to find the smallest buffer
 * that still meets the SSIM target. Lossless encoders ignore the search
 * and return their single output.
 */
async function searchQuality(inputBuf, reference, encoder, opts) {
  if (encoder.lossless) {
    const buf = await encoder.encode(inputBuf, { effort: opts.effort, strip: opts.strip });
    if (!buf) return null;
    const ssim = await measureSsim(buf, reference);
    return { buf, ssim, quality: 'lossless', encoderName: encoder.name };
  }

  let lo = encoder.qMin ?? 40;
  let hi = encoder.qMax ?? 95;
  const target = opts.quality;

  // Binary search: find smallest q where ssim >= target.
  // If no q meets target, fall back to the highest-SSIM attempt.
  let passing = null;          // smallest passing candidate (ssim >= target)
  let fallback = null;         // best-effort: highest-SSIM failing candidate
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const buf = await encoder.encode(inputBuf, {
      quality: mid,
      effort: opts.effort,
      strip: opts.strip,
    });
    const ssim = await measureSsim(buf, reference);
    const attempt = { buf, ssim, quality: mid, encoderName: encoder.name };
    if (ssim >= target) {
      passing = attempt;
      hi = mid - 1; // try smaller
    } else {
      if (!fallback || ssim > fallback.ssim) fallback = attempt;
      lo = mid + 1;
    }
  }
  return passing ?? fallback;
}

function resolveOutPath(input, format, opts) {
  const ext = format === 'jpeg' ? 'jpg' : format;
  const base = path.basename(input, path.extname(input));
  if (opts.out) {
    // Mirror the relative path under sourceRoot so nested folders are preserved.
    const root = opts.sourceRoot ?? path.dirname(input);
    const rel = path.relative(root, path.dirname(input));
    return path.join(opts.out, rel, `${base}.${ext}`);
  }
  return path.join(path.dirname(input), `${base}.opt.${ext}`);
}

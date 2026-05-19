import sharp from 'sharp';
import { ssim } from 'ssim.js';

/**
 * Measure SSIM between an encoded candidate and the original reference image.
 * Both are decoded to RGBA at the reference's size, then compared.
 * Returns a Mean-SSIM in [0,1]. 1.0 = identical.
 */
export async function measureSsim(candidateBuf, reference) {
  const { info: refInfo, data: refData } = reference;
  const { width, height } = refInfo;

  const candRaw = await sharp(candidateBuf)
    .resize(width, height, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer();

  const refImg = toImageData(refData, width, height, refInfo.channels);
  const candImg = toImageData(candRaw, width, height, 3);

  const { mssim } = ssim(refImg, candImg, { downsample: 'fast' });
  return mssim;
}

function toImageData(rawRgbOrRgba, width, height, channels) {
  // ssim.js expects RGBA Uint8ClampedArray
  const out = new Uint8ClampedArray(width * height * 4);
  if (channels === 4) {
    out.set(rawRgbOrRgba);
  } else {
    for (let i = 0, j = 0; i < rawRgbOrRgba.length; i += 3, j += 4) {
      out[j] = rawRgbOrRgba[i];
      out[j + 1] = rawRgbOrRgba[i + 1];
      out[j + 2] = rawRgbOrRgba[i + 2];
      out[j + 3] = 255;
    }
  }
  return { data: out, width, height };
}

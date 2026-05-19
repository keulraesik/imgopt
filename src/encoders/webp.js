import sharp from 'sharp';

export const encodeWebp = {
  name: 'libwebp',
  lossless: false,
  qMin: 50,
  qMax: 95,
  async encode(input, { quality, effort, strip }) {
    return sharp(input, { failOn: 'none' })
      .rotate()
      .webp({
        quality,
        effort: Math.min(6, Math.max(0, effort)),
        smartSubsample: true,
        alphaQuality: Math.min(100, quality + 5),
      })
      .withMetadata(strip ? {} : undefined)
      .toBuffer();
  },
};

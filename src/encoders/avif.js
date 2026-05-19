import sharp from 'sharp';

export const encodeAvif = {
  name: 'libheif-avif',
  lossless: false,
  qMin: 40,
  qMax: 85,
  async encode(input, { quality, effort, strip }) {
    return sharp(input, { failOn: 'none' })
      .rotate()
      .avif({
        quality,
        effort: Math.min(9, Math.max(0, effort)),
        chromaSubsampling: quality >= 80 ? '4:4:4' : '4:2:0',
      })
      .withMetadata(strip ? {} : undefined)
      .toBuffer();
  },
};

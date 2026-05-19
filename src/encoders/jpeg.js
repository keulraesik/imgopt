import sharp from 'sharp';

export const encodeJpeg = {
  name: 'mozjpeg',
  lossless: false,
  qMin: 50,
  qMax: 95,
  async encode(input, { quality, strip }) {
    return sharp(input, { failOn: 'none' })
      .rotate() // honor EXIF orientation before stripping
      .jpeg({
        quality,
        mozjpeg: true,        // trellis quant + optimized Huffman + progressive
        chromaSubsampling: quality >= 90 ? '4:4:4' : '4:2:0',
        progressive: true,
        optimiseScans: true,
        trellisQuantisation: true,
        overshootDeringing: true,
      })
      .withMetadata(strip ? {} : undefined)
      .toBuffer();
  },
};

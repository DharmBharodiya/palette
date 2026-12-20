const express = require('express');
const multer = require('multer');
const sharp = require('sharp');

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const COLOR_COUNT = 5;
const MIN_RGB_DISTANCE_SQUARED = 20 ** 2;
const SAMPLE_SIZE = 160;
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const EXPORT_WIDTH = 1000;
const EXPORT_HEIGHT = 200;
const EXPORT_BORDER = 10;
const HEX_COLOR = /^#[0-9A-F]{6}$/i;

const app = express();
const parseJson = express.json();
const upload = multer({
  storage: multer.memoryStorage(),
  // Multer reports a limit error when the stream reaches fileSize.
  limits: { fileSize: MAX_IMAGE_BYTES + 1, files: 1, fields: 0 },
}).single('image');

function rejectImage(response) {
  return response.status(400).json({ error: 'Only JPG/PNG under 5MB allowed' });
}

function rejectColors(response) {
  return response.status(400).json({ error: 'Need exactly 5 hex colors' });
}

function summarizeColors(colors) {
  let weight = 0;
  const sums = [0, 0, 0];
  const squares = [0, 0, 0];

  for (const color of colors) {
    weight += color.weight;
    for (let channel = 0; channel < 3; channel++) {
      const value = color.rgb[channel];
      sums[channel] += value * color.weight;
      squares[channel] += value * value * color.weight;
    }
  }

  // Weighted squared error measures how much detail a group loses when averaged.
  const errors = squares.map((square, channel) => square - sums[channel] ** 2 / weight);
  const splitChannel = errors.indexOf(Math.max(...errors));
  return {
    colors,
    weight,
    rgb: sums.map((sum) => Math.round(sum / weight)),
    error: colors.length > 1 ? errors.reduce((total, error) => total + error, 0) : 0,
    splitChannel,
  };
}

function splitGroup(group) {
  // Split along the channel with the most variation, near the weighted median.
  const channel = group.splitChannel;
  group.colors.sort((first, second) => first.rgb[channel] - second.rgb[channel]);
  let split = 1;
  let weight = group.colors[0].weight;
  while (split < group.colors.length - 1 && weight < group.weight / 2) {
    weight += group.colors[split].weight;
    split++;
  }
  return [
    summarizeColors(group.colors.slice(0, split)),
    summarizeColors(group.colors.slice(split)),
  ];
}

function selectSwatches(groups) {
  const swatches = [];
  for (const { rgb } of groups.sort((first, second) => second.weight - first.weight)) {
    const isTooClose = swatches.some(([red, green, blue]) =>
      (red - rgb[0]) ** 2 + (green - rgb[1]) ** 2 + (blue - rgb[2]) ** 2 < MIN_RGB_DISTANCE_SQUARED,
    );
    if (isTooClose) continue;
    swatches.push(rgb);
    if (swatches.length === COLOR_COUNT) break;
  }
  return swatches;
}

async function extractColors(image) {
  const pixels = await sharp(image)
    .resize(SAMPLE_SIZE, SAMPLE_SIZE, { fit: 'inside', withoutEnlargement: true, kernel: 'nearest' })
    .toColourspace('srgb')
    .ensureAlpha()
    .raw({ depth: 'uchar' })
    .toBuffer();

  const histogram = new Map();
  for (let offset = 0; offset < pixels.length; offset += 4) {
    const alpha = pixels[offset + 3];
    if (alpha === 0) continue;

    const rgb = pixels.readUIntBE(offset, 3);
    histogram.set(rgb, (histogram.get(rgb) ?? 0) + alpha);
  }

  const colors = Array.from(histogram, ([rgb, weight]) => ({
    rgb: [rgb >> 16, (rgb >> 8) & 255, rgb & 255],
    weight,
  }));
  if (colors.length === 0) return Array(COLOR_COUNT).fill('#000000');

  let groups = [summarizeColors(colors)];
  while (groups.length < COLOR_COUNT) {
    groups.sort((first, second) => second.error - first.error);
    const group = groups[0];
    if (group.colors.length === 1) break;
    groups.splice(0, 1, ...splitGroup(group));
  }

  let swatches = selectSwatches(groups);
  // Look for more candidates among the colors represented by each group.
  while (swatches.length < COLOR_COUNT && groups.length < colors.length) {
    groups = groups.flatMap((group) => group.colors.length > 1 ? splitGroup(group) : [group]);
    swatches = selectSwatches(groups);
  }

  const palette = swatches.map((rgb) => `#${Buffer.from(rgb).toString('hex').toUpperCase()}`);
  return Array.from({ length: COLOR_COUNT }, (_, index) => palette[index] ?? palette[0]);
}

function isPalette(colors) {
  return Array.isArray(colors)
    && colors.length === COLOR_COUNT
    && colors.every((color) => typeof color === 'string' && HEX_COLOR.test(color));
}

function renderPalette(colors) {
  // Swatches touch each other; the white canvas shows through only as the outer border.
  const width = (EXPORT_WIDTH - 2 * EXPORT_BORDER) / COLOR_COUNT;
  const height = EXPORT_HEIGHT - 2 * EXPORT_BORDER;
  const swatches = colors.map((background, index) => ({
    input: { create: { width, height, channels: 3, background } },
    left: EXPORT_BORDER + index * width,
    top: EXPORT_BORDER,
  }));

  return sharp({
    create: { width: EXPORT_WIDTH, height: EXPORT_HEIGHT, channels: 3, background: '#FFFFFF' },
  }).composite(swatches).png().toBuffer();
}

app.post('/api/extract', (request, response) => {
  upload(request, response, async (error) => {
    const image = request.file?.buffer;
    if (error || !image || image.length > MAX_IMAGE_BYTES) return rejectImage(response);

    const isJpeg = image.subarray(0, JPEG_SIGNATURE.length).equals(JPEG_SIGNATURE);
    const isPng = image.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE);
    if (!isJpeg && !isPng) return rejectImage(response);

    try {
      const colors = await extractColors(image);
      return response.json({ colors });
    } catch {
      return rejectImage(response);
    }
  });
});

app.post(
  '/api/export',
  (request, response, next) => {
    // Malformed JSON gets the contract's error instead of Express's HTML error page.
    parseJson(request, response, (error) => error ? rejectColors(response) : next());
  },
  async (request, response) => {
    const colors = request.body?.colors;
    if (!isPalette(colors)) return rejectColors(response);

    return response.type('png').send(await renderPalette(colors));
  },
);

if (require.main === module) {
  const port = Number(process.env.PORT ?? 3000);
  const server = app.listen(port, () => {
    console.log(`Palette API listening on port ${server.address().port}`);
  });
}

module.exports = app;

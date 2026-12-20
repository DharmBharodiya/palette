const assert = require('node:assert/strict');
const { once } = require('node:events');
const { after, before, test } = require('node:test');
const sharp = require('sharp');
const app = require('../server');

const ERROR_RESPONSE = { error: 'Only JPG/PNG under 5MB allowed' };
let server;
let endpoint;

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  endpoint = `http://127.0.0.1:${server.address().port}/api/extract`;
});

after(async () => {
  if (server?.listening) {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});

function makePng(colors) {
  const pixels = Buffer.from(colors.join(''), 'hex');
  return sharp(pixels, { raw: { width: colors.length, height: 1, channels: 3 } })
    .png()
    .toBuffer();
}

async function extract(form) {
  const response = await fetch(endpoint, { method: 'POST', body: form });
  return { status: response.status, body: await response.json() };
}

function upload(image, filename = 'upload.png', type = 'image/png') {
  const form = new FormData();
  form.append('image', new Blob([image], { type }), filename);
  return extract(form);
}

test('returns the five main colors from a PNG', async () => {
  const colors = ['F4A7B9', 'A7C7E7', 'C1E1C1', 'FDFD96', 'CBAACB'];
  const { status, body } = await upload(await makePng(colors));

  assert.equal(status, 200);
  assert.deepEqual(body.colors.toSorted(), colors.map((color) => `#${color}`).toSorted());
});

test('returns five hex colors from a JPG', async () => {
  const jpeg = await sharp({
    create: { width: 16, height: 16, channels: 3, background: '#224466' },
  }).jpeg().toBuffer();
  const { status, body } = await upload(jpeg, 'upload.jpg', 'image/jpeg');

  assert.equal(status, 200);
  assert.equal(body.colors.length, 5);
  assert.match(body.colors[0], /^#[0-9A-F]{6}$/);
  assert.equal(new Set(body.colors).size, 1);
});

test('drops a weaker nearby swatch and finds another candidate', async () => {
  const image = await makePng([
    ...Array(85).fill('000000'),
    ...Array(60).fill('0A0000'),
    '460000', '460000', '8C0000', '8C0000', 'C80000', 'C80000', 'FF0000', 'FF0000',
  ]);
  const { status, body } = await upload(image);

  assert.equal(status, 200);
  assert.deepEqual(body.colors.toSorted(), ['#000000', '#460000', '#8C0000', '#C80000', '#FF0000']);
});

test('keeps swatches at distance 20 and fills the remaining slots with the most common color', async () => {
  const image = await makePng(['242030', '102030', '102030']);
  assert.deepEqual(await upload(image), {
    status: 200,
    body: { colors: ['#102030', '#242030', '#102030', '#102030', '#102030'] },
  });
});

test('rejects the wrong file type even when labeled as PNG', async () => {
  const png = await makePng(['446688']);
  const webp = await sharp(png).webp().toBuffer();
  assert.deepEqual(await upload(webp), { status: 400, body: ERROR_RESPONSE });
});

test('rejects an image over 5 MB', async () => {
  const image = Buffer.alloc(5 * 1024 * 1024 + 1);
  const png = await makePng(['446688']);
  png.copy(image);
  assert.deepEqual(await upload(image), { status: 400, body: ERROR_RESPONSE });
});

test('rejects a missing image', async () => {
  assert.deepEqual(await extract(new FormData()), { status: 400, body: ERROR_RESPONSE });
});

const assert = require('node:assert/strict');
const { once } = require('node:events');
const { after, before, test } = require('node:test');
const sharp = require('sharp');
const app = require('../server');

const COLORS = ['#F4A7B9', '#A7C7E7', '#C1E1C1', '#FDFD96', '#CBAACB'];
const ERROR_RESPONSE = { error: 'Need exactly 5 hex colors' };
let server;
let endpoint;

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  endpoint = `http://127.0.0.1:${server.address().port}/api/export`;
});

after(async () => {
  if (server?.listening) {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});

function post(body) {
  return fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
}

async function assertRejected(body) {
  const response = await post(body);
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), ERROR_RESPONSE);
}

test('returns a 1000x200 PNG with five touching swatches inside a 10px white border', async () => {
  const response = await post(JSON.stringify({ colors: COLORS }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/png');

  const image = Buffer.from(await response.arrayBuffer());
  assert.equal((await sharp(image).metadata()).format, 'png');

  const { data, info } = await sharp(image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.width, 1000);
  assert.equal(info.height, 200);

  const expected = Buffer.alloc(1000 * 200 * 3, 0xff);
  for (let y = 10; y < 190; y++) {
    for (let x = 10; x < 990; x++) {
      const color = COLORS[Math.floor((x - 10) / 196)];
      expected.write(color.slice(1), (y * 1000 + x) * 3, 'hex');
    }
  }
  assert.ok(data.equals(expected), 'pixels should match the expected layout');
});

test('accepts lowercase hex colors', async () => {
  const colors = COLORS.map((color) => color.toLowerCase());
  const response = await post(JSON.stringify({ colors }));
  assert.equal(response.status, 200);
  await response.arrayBuffer();
});

test('rejects the wrong number of colors', async () => {
  await assertRejected(JSON.stringify({ colors: COLORS.slice(0, 4) }));
  await assertRejected(JSON.stringify({ colors: [...COLORS, '#000000'] }));
});

test('rejects bad hex colors', async () => {
  for (const color of ['#GGGGGG', '#FFF', 'F4A7B9', '#F4A7B9FF', 'red', null, ['#F4A7B9']]) {
    await assertRejected(JSON.stringify({ colors: [...COLORS.slice(0, 4), color] }));
  }
});

test('rejects missing colors and malformed JSON', async () => {
  await assertRejected('{}');
  await assertRejected('{"colors":');
});

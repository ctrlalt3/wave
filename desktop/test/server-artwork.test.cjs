const test = require('node:test');
const assert = require('node:assert');
const {ServerLibrary} = require('../server-client.cjs');

test('la carátula del servidor se pide con token y vuelve como data URL', async () => {
  const server = new ServerLibrary('https://example.com/wave/', async (url, options) =>
    options.headers.Authorization === 'Bearer secreto'
      ? new Response('img', {headers: {'content-type': 'image/jpg'}})
      : new Response('no', {status: 401}), () => 'secreto');
  assert.strictEqual(await server.artwork(server.url('api/artwork/a.flac')), 'data:image/jpeg;base64,aW1n');
});

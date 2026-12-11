const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const {request} = require('../mcp/ios.cjs');

// Servidor falso: handler(socket, line) por petición.
function fake(handler) {
  const server = net.createServer(socket => {
    let buffer = '';
    socket.on('error',() => {});
    socket.on('data',chunk => {
      buffer += chunk;
      const end = buffer.indexOf('\n');
      if (end >= 0) handler(socket,JSON.parse(buffer.slice(0,end)));
    });
  });
  return new Promise(resolve => server.listen(0,'127.0.0.1',() => {
    process.env.WAVE_IOS_PORT = String(server.address().port);
    resolve(server);
  }));
}

test('state: respuesta fragmentada en varios trozos', async () => {
  const server = await fake((socket,req) => {
    const body = JSON.stringify({ok:true,echo:req,pad:'x'.repeat(20000)}) + '\n';
    socket.write(body.slice(0,7));
    setTimeout(() => { socket.write(body.slice(7,9000)); setTimeout(() => socket.write(body.slice(9000)),10); },10);
  });
  const result = await request('state',{queueLimit:3});
  server.close();
  assert.deepEqual(result.echo,{cmd:'state',queueLimit:3});
});

test('act: reenvía op y argumentos', async () => {
  const server = await fake((socket,req) => socket.write(JSON.stringify({ok:true,echo:req}) + '\n'));
  const result = await request('act',{op:'seek',at:12});
  server.close();
  assert.deepEqual(result.echo,{cmd:'act',op:'seek',at:12});
});

test('ok:false lanza el error del servidor traducido', async () => {
  const server = await fake(socket => socket.write('{"ok":false,"error":"no_current"}\n'));
  await assert.rejects(request('act',{op:'next'}),/No hay canción actual/);
  server.close();
});

test('puerto cerrado: error que nombra iproxy y WaveAgent', async () => {
  const closed = await fake(() => {});
  const {port} = closed.address();
  await new Promise(resolve => closed.close(resolve));
  process.env.WAVE_IOS_PORT = String(port);
  await assert.rejects(request('state'),/iproxy.*WaveAgent|WaveAgent.*iproxy/);
});

test('conexión cerrada sin datos: error inmediato', async () => {
  const server = await fake(socket => socket.end());
  const started = Date.now();
  await assert.rejects(request('state'),/iproxy/);
  server.close();
  assert.ok(Date.now() - started < 2000);
});

test('servidor mudo: error en ≤5 s', async () => {
  const server = await fake(() => {});
  const started = Date.now();
  await assert.rejects(request('state'),/iproxy/);
  server.close();
  assert.ok(Date.now() - started < 6000);
});

test('ios_act server: rechaza URLs no locales sin abrir el socket', async () => {
  process.env.WAVE_IOS_PORT = '1';
  const tools = {};
  require('../mcp/ios.cjs').register({registerTool: (name, _, fn) => { tools[name] = fn; }});
  for (const url of ['http://evil.example/', 'ftp://localhost/', 'nope', undefined])
    await assert.rejects(tools.ios_act({op: 'server', url}), /solo URLs locales/);
});

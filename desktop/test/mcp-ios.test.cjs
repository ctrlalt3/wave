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

test('servidor mudo: error en ≤5 s', async t => {
  process.env.WAVE_IOS_TIME_SCALE = '0.1'; t.after(() => delete process.env.WAVE_IOS_TIME_SCALE);
  const server = await fake(() => {});
  const started = Date.now();
  await assert.rejects(request('state'),/iproxy/);
  server.close();
  assert.ok(Date.now() - started < 2000);
});

test('ios_act server: rechaza URLs no locales sin abrir el socket', async () => {
  process.env.WAVE_IOS_PORT = '1';
  const tools = {};
  require('../mcp/ios.cjs').register({registerTool: (name, _, fn) => { tools[name] = fn; }});
  for (const url of ['http://evil.example/', 'ftp://localhost/', 'nope', undefined])
    await assert.rejects(tools.ios_act({op: 'server', url}), /solo URLs locales/);
});

// Cliente MCP por stdio contra server.cjs, con WaveAgent falso en `port`.
async function withClient(port, run) {
  const path = require('node:path');
  const {Client} = require('@modelcontextprotocol/sdk/client/index.js');
  const {StdioClientTransport} = require('@modelcontextprotocol/sdk/client/stdio.js');
  const client = new Client({name:'test',version:'1.0.0'});
  await client.connect(new StdioClientTransport({
    command:process.execPath,
    args:[path.join(__dirname,'..','mcp','server.cjs')],
    env:{...process.env,WAVE_IOS_PORT:String(port)},
  }));
  try { return await run(client); } finally { await client.close(); }
}

const callTool = async (client, name, args) => {
  try {
    const result = await client.callTool({name,arguments:args});
    return {isError:result.isError === true,text:result.content?.[0]?.text ?? ''};
  } catch (error) { return {isError:true,text:String(error.message)}; }
};

test('ios_act por stdio: op fuera de la lista y server no local no abren socket', async () => {
  let connections = 0;
  const server = await fake(() => {});
  server.on('connection',() => connections++);
  const result = await withClient(server.address().port,async client => ({
    op:await callTool(client,'ios_act',{op:'format_disk'}),
    remote:await callTool(client,'ios_act',{op:'server',url:'https://evil.example.com'}),
  }));
  server.close();
  assert.equal(result.op.isError,true);
  assert.equal(result.remote.isError,true);
  assert.match(result.remote.text,/solo URLs locales/);
  assert.equal(connections,0);
});

test('ios_state por stdio sin wave_start: el error nombra iproxy y WaveAgent', async () => {
  const closed = await fake(() => {});
  const {port} = closed.address();
  await new Promise(resolve => closed.close(resolve));
  const result = await withClient(port,client => callTool(client,'ios_state',{}));
  assert.equal(result.isError,true);
  assert.match(result.text,/iproxy/);
  assert.match(result.text,/WaveAgent/);
  assert.doesNotMatch(result.text,/wave_start/);
});

test('tools/list por stdio incluye ios_state e ios_act', async () => {
  const names = await withClient(1,async client => (await client.listTools()).tools.map(tool => tool.name));
  assert.ok(names.includes('ios_state'));
  assert.ok(names.includes('ios_act'));
});

test('play espera hasta 15 s; el resto de ops, 5 s', {timeout:20000}, async t => {
  process.env.WAVE_IOS_TIME_SCALE = '0.1'; t.after(() => delete process.env.WAVE_IOS_TIME_SCALE);
  const server = await fake(socket => setTimeout(() => socket.write('{"ok":true}\n'),600));
  const started = Date.now();
  const tools = {};
  require('../mcp/ios.cjs').register({registerTool:(name,_,fn) => { tools[name] = fn; }});
  const played = await tools.ios_act({op:'play',id:'1'});
  assert.match(played.content[0].text,/"ok":true/);
  assert.ok(Date.now() - started >= 550);
  await assert.rejects(tools.ios_act({op:'next'}),/iproxy/);
  server.close();
});

test('respuesta null no rompe: error legible', async () => {
  const server = await fake(socket => socket.write('null\n'));
  await assert.rejects(request('state'),/no válida/);
  server.close();
});

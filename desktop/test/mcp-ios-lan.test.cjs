const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const {EventEmitter} = require('node:events');
const ios = require('../mcp/ios.cjs');

process.env.WAVE_IOS_TIME_SCALE = '0.05';
const TOKEN = 'secreto-de-prueba';

// dns-sd simulado: responde según el primer argumento (-B / -L) y no termina solo.
function fakeDnsSd(services) {
  return (cmd, args) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter(); child.stdout.setEncoding = () => {};
    child.kill = () => {};
    setImmediate(() => {
      if (args[0] === '-B') {
        child.stdout.emit('data', 'Browsing for _waveagent._tcp\nTimestamp A/R Flags if Domain Service Type Instance Name\n' +
          services.map(s => `12:00:00.000  Add  2  4 local.  _waveagent._tcp.  ${s.name}`).join('\n') + '\n');
      } else {
        const s = services.find(x => x.name === args[1]);
        child.stdout.emit('data', `${args[1]}._waveagent._tcp.local. can be reached at ${s.host}.:${s.port} (interface 4)\n`);
      }
    });
    return child;
  };
}

// Servidor falso de WaveAgent: exige auth como el real y cierra tras un token malo.
function fake() {
  const seen = [];
  const server = net.createServer(socket => {
    let buffer = '', authed = false;
    socket.on('error', () => {});
    socket.on('data', chunk => {
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf('\n')) >= 0) {
        const req = JSON.parse(buffer.slice(0, end)); buffer = buffer.slice(end + 1);
        seen.push(req);
        if (req.cmd === 'auth') {
          if (req.token !== TOKEN) return socket.end('{"ok":false,"error":"bad_token"}\n');
          authed = true; socket.write('{"ok":true}\n');
        } else if (!authed) return socket.end('{"ok":false,"error":"auth_required"}\n');
        else socket.write(JSON.stringify({ok: true, echo: req}) + '\n');
      }
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({server, seen, port: server.address().port})));
}

function env(vars) {
  for (const k of ['WAVE_AGENT_TOKEN', 'WAVE_AGENT_NAME', 'WAVE_AGENT_HOST', 'WAVE_AGENT_PORT']) delete process.env[k];
  Object.assign(process.env, vars);
}

test('discover: parsea dns-sd -B/-L en [{name,host,port}]', async () => {
  ios.deps.spawn = fakeDnsSd([{name: 'iPhone de Ana', host: 'Anas-iPhone.local', port: 5555}]);
  assert.deepEqual(await ios.discover(1000), [{name: 'iPhone de Ana', host: 'Anas-iPhone.local', port: 5555}]);
});

test('LAN: descubre, se autentica y reenvía el comando', async () => {
  const {server, seen, port} = await fake();
  ios.deps.spawn = fakeDnsSd([{name: 'iPhone', host: '127.0.0.1', port}]);
  env({WAVE_AGENT_TOKEN: TOKEN});
  const result = await ios.request('act', {op: 'next'});
  server.close();
  assert.deepEqual(result.echo, {cmd: 'act', op: 'next'});
  assert.deepEqual(seen[0], {cmd: 'auth', token: TOKEN});
});

test('LAN: token inválido se rechaza con un solo intento y sin filtrar el token', async () => {
  const {server, seen, port} = await fake();
  ios.deps.spawn = fakeDnsSd([{name: 'iPhone', host: '127.0.0.1', port}]);
  env({WAVE_AGENT_TOKEN: 'malo'});
  await assert.rejects(ios.request('state'), e => /rechazó el token/.test(e.message) && !e.message.includes('malo'));
  server.close();
  assert.equal(seen.length, 1);
});

test('LAN: sin servicios, error claro; con varios, pide WAVE_AGENT_NAME', async () => {
  env({WAVE_AGENT_TOKEN: TOKEN});
  ios.deps.spawn = fakeDnsSd([]);
  await assert.rejects(ios.request('state'), /ningún _waveagent\._tcp/);
  ios.deps.spawn = fakeDnsSd([{name: 'A', host: 'a.local', port: 1}, {name: 'B', host: 'b.local', port: 2}]);
  await assert.rejects(ios.request('state'), /A, B.*WAVE_AGENT_NAME/);
});

test('LAN: WAVE_AGENT_NAME elige uno y HOST/PORT saltan el descubrimiento', async () => {
  const {server, port} = await fake();
  ios.deps.spawn = fakeDnsSd([{name: 'A', host: 'a.local', port: 1}, {name: 'B', host: '127.0.0.1', port}]);
  env({WAVE_AGENT_TOKEN: TOKEN, WAVE_AGENT_NAME: 'B'});
  assert.equal((await ios.request('state')).ok, true);
  ios.deps.spawn = () => { throw new Error('no debe llamarse'); };
  env({WAVE_AGENT_TOKEN: TOKEN, WAVE_AGENT_HOST: '127.0.0.1', WAVE_AGENT_PORT: String(port)});
  assert.equal((await ios.request('state')).ok, true);
  server.close();
});

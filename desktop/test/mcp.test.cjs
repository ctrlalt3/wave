const {test} = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const {redact, brief, createBuffer} = require('../mcp/logs.cjs');
const {copyMusic, realServices} = require('../mcp/data.cjs');
const {Client} = require('@modelcontextprotocol/sdk/client/index.js');
const {StdioClientTransport} = require('@modelcontextprotocol/sdk/client/stdio.js');

test('redacta secretos y respeta el texto normal', () => {
  for (const text of ['Authorization: Bearer abcdef123456', '{"access_token":"abcdef123456"}', 'GET /cb?code=abcdef123456&x=1', 'password=abcdef123456', 'cookie: sid=abcdef123456']) {
    assert.doesNotMatch(redact(text), /abcdef123456/, text);
  }
  assert.equal(redact('wave:library ok 3 ms'), 'wave:library ok 3 ms');
});

test('recorte: se redacta antes de cortar', () => {
  assert.doesNotMatch(brief(`${'x'.repeat(280)} {"cookie":"abcdef123456"}`,300), /abc/);
  assert.doesNotMatch(brief(`${'x'.repeat(270)} eyJabcdefghij.abcdefghij.abcdefghij`,300), /eyJ/);
});

test('búfer: circular, filtros, límite y redacción al entrar', () => {
  const buffer = createBuffer(3);
  buffer.add('main','info','uno');
  buffer.add('ipc','warn','dos');
  buffer.add('ipc','error','Tres token=abcdef123456');
  buffer.add('net','info','cuatro');
  assert.equal(buffer.query().total, 3);
  assert.equal(buffer.query({contains:'uno'}).total, 0);
  assert.equal(buffer.query({source:'ipc'}).total, 2);
  assert.equal(buffer.query({level:'warn'}).total, 2);
  assert.equal(buffer.query({contains:'tres'}).total, 1);
  assert.deepEqual(buffer.query({limit:1}).entries.map(e => e.message), ['cuatro']);
  assert.doesNotMatch(buffer.query({contains:'tres'}).entries[0].message, /abcdef123456/);
});

test('sin sesión, las herramientas piden wave_start', async () => {
  const client = new Client({name:'test',version:'1.0.0'});
  await client.connect(new StdioClientTransport({command:process.execPath, args:[path.join(__dirname,'..','mcp','server.cjs')]}));
  try {
    for (const [name,args] of [['wave_screenshot',{}],['wave_click',{target:'#play'}],['wave_api',{path:'/api/folders'}]]) {
      const result = await client.callTool({name,arguments:args});
      assert.equal(result.isError, true, name);
      assert.match(result.content[0].text, /wave_start/, name);
    }
  } finally { await client.close(); }
});

test('wave_stop durante wave_start cancela el arranque y no deja temporales', async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),'wave-mcp-test-'));
  const client = new Client({name:'test',version:'1.0.0'});
  try {
    await client.connect(new StdioClientTransport({command:process.execPath, args:[path.join(__dirname,'..','mcp','server.cjs')], env:{...process.env,TMPDIR:temp}}));
    const starting = client.callTool({name:'wave_start',arguments:{}});
    // El temporal aparece en cuanto el arranque está en curso.
    while (!fs.readdirSync(temp).length) await new Promise(resolve => setTimeout(resolve,2));
    const stopped = await client.callTool({name:'wave_stop',arguments:{}});
    const started = await starting;
    assert.match(started.content[0].text, /cancelado/);
    assert.equal(stopped.content[0].text, 'Wave cerrada.');
    assert.deepEqual(fs.readdirSync(temp), []);
  } finally { await client.close(); fs.rmSync(temp,{recursive:true,force:true}); }
});

test('copia de musicDir: independiente, sin enlaces y con límite', async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),'wave-mcp-test-'));
  try {
    const source = path.join(temp,'source'), target = path.join(temp,'copy');
    fs.mkdirSync(path.join(source,'Album'),{recursive:true});
    fs.writeFileSync(path.join(source,'Album','a.wav'),'audio');
    fs.symlinkSync(path.join(source,'Album','a.wav'),path.join(source,'link.wav'));
    await copyMusic(source,target);
    assert.equal(fs.existsSync(path.join(target,'link.wav')), false);
    fs.writeFileSync(path.join(target,'Album','a.wav'),'cambiado');
    assert.equal(fs.readFileSync(path.join(source,'Album','a.wav'),'utf8'), 'audio');
    await assert.rejects(copyMusic(source,path.join(temp,'big'),4), /5 bytes.*límite/);
    assert.equal(fs.existsSync(path.join(temp,'big')), false);
  } finally { fs.rmSync(temp,{recursive:true,force:true}); }
});

test('modo de servicios reales apagado salvo WAVE_MCP_REAL_SERVICES=1', () => {
  assert.equal(realServices({}), false);
  assert.equal(realServices({WAVE_MCP_REAL_SERVICES:'true'}), false);
  assert.equal(realServices({WAVE_MCP_REAL_SERVICES:'1'}), true);
});

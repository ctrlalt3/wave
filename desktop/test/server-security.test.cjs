const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {serverURL} = require('../library.cjs');

const ui = file => fs.readFileSync(path.join(__dirname, '../ui', file), 'utf8');

function load() {
  const nodes = {};
  const context = vm.createContext({$: id => nodes[id] ||= {hidden: true}});
  vm.runInContext(ui('server-security.js'), context);
  return {show: context.showServerSecurity, nodes};
}

test('el aviso de http se ve con un servidor http de la red local y no con https', () => {
  const {show, nodes} = load();
  assert.equal(show(serverURL('http://192.168.1.20:5002')), true);
  assert.equal(nodes['server-insecure'].hidden, false);
  assert.equal(show(serverURL('https://wave.example.com')), false);
  assert.equal(nodes['server-insecure'].hidden, true);
  assert.equal(show(''), false);
});

test('Ajustes tiene el aviso y el script se carga antes que app.js', () => {
  const html = ui('index.html');
  assert.match(html, /id="server-insecure"[^>]*hidden/);
  assert.ok(html.indexOf('server-security.js') < html.indexOf('src="app.js"'));
  assert.equal((ui('app.js').match(/showServerSecurity\(/g) || []).length, 3);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Todo módulo local que carga el proceso principal tiene que ir en build.files, o la app instalada falla al abrir.
test('build.files incluye todos los require locales de main y preload', () => {
  const root = path.join(__dirname, '..');
  const files = new Set(require('../package.json').build.files);
  const seen = new Set(), todo = ['main.cjs', 'preload.cjs'];
  while (todo.length) {
    const file = todo.pop();
    if (seen.has(file) || !fs.existsSync(path.join(root, file))) continue;
    seen.add(file);
    for (const [, name] of fs.readFileSync(path.join(root, file), 'utf8').matchAll(/require\('\.\/([^']+)'\)/g)) {
      todo.push(/\.(c?js|json)$/.test(name) ? name : name + '.cjs');
    }
  }
  const missing = [...seen].filter(file => !files.has(file) && !file.startsWith('ui/'));
  assert.deepEqual(missing, []);
});

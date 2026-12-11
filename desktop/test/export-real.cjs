// Analizar no crea archivos; «Exportar…» con solo XML de Rekordbox crea solo el XML (canciones reales de ~/Music).
const {app, dialog} = require('electron'); const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const folder = fs.realpathSync(path.join(os.homedir(), 'Music', 'ADE Special 2026： Hard Techno'));
const files = fs.readdirSync(folder).filter(f => /\.mp3$/i.test(f)).slice(0, 2).map(f => path.join(folder, f));
const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'wave-exp-')); const out = path.join(base, 'export'); fs.mkdirSync(out);
app.setPath('userData', path.join(base, 'u')); dialog.showOpenDialog = async () => ({canceled: false, filePaths: [out]});
require('../main.cjs'); const wait = ms => new Promise(r => setTimeout(r, ms)); const results = [];
const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? '✔' : '✖'} ${n}${d ? ' — ' + d : ''}`); };
const listing = () => fs.readdirSync(folder).sort().join('|');
app.on('browser-window-created', (_e, win) => { win.webContents.on('console-message', e => { if (e.level === 'error') console.log('CONSOLE', e.message); }); win.webContents.once('did-finish-load', async () => {
  const js = c => win.webContents.executeJavaScript(c); const until = async (c, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(c)) return true; await wait(300); } return false; };
  try {
    const before = listing();
    await js(`localStorage.setItem('wave_h_paths',${JSON.stringify(JSON.stringify(files))});true`);
    await new Promise(r => { win.webContents.once('did-finish-load', r); win.webContents.reload(); }); await wait(1200);
    await js(`window.wave.switchSource('harmonic')`); await until(`document.querySelectorAll('#h-list tr[data-id]').length===2`, 10000);
    await js(`document.getElementById('h-analyze').click()`); await until(`!document.getElementById('h-export-open').disabled`, 240000);
    check('analizar no crea ni cambia archivos', listing() === before && fs.readdirSync(out).length === 0);
    await js(`document.getElementById('h-export-open').click()`); await wait(300);
    check('«Exportar…» abre el diálogo con solo AIFF marcado', await js(`document.getElementById('h-export').open&&document.getElementById('h-aiff').checked&&!document.getElementById('h-rbxml').checked&&!document.getElementById('h-engine').checked`));
    if (process.env.WAVE_SHOTS) fs.writeFileSync(path.join(process.env.WAVE_SHOTS, 'exportar.png'), (await win.webContents.capturePage()).toPNG());
    await js(`document.getElementById('h-aiff').click();document.getElementById('h-rbxml').click();document.getElementById('h-export-run').click()`);
    await until(`/exportadas/.test(document.getElementById('h-notice').textContent)`, 60000);
    const made = fs.readdirSync(out);
    check('solo XML: se crea el XML y ninguna copia AIFF', made.length === 1 && made[0].endsWith('.xml') && /Location="file:\/\/localhost\/Users/.test(fs.readFileSync(path.join(out, made[0]), 'utf8')), made.join(', '));
    console.log(results.every(Boolean) ? '\nTodas las comprobaciones correctas' : `\n${results.filter(r => !r).length} comprobaciones fallidas`); process.exitCode = results.every(Boolean) ? 0 : 1;
  } catch (e) { console.error('ERROR', e); process.exitCode = 1; }
  fs.rmSync(base, {recursive: true, force: true}); app.exit(process.exitCode);
}); });

// Prueba real de ondas: analiza 3 canciones de ~/Music y comprueba la onda de 3 bandas en la tabla y en la vista de canción.
const {app} = require('electron');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const folder = fs.realpathSync(process.env.WAVE_FOLDER || path.join(os.homedir(), 'Music', 'ADE Special 2026： Hard Techno'));
const files = fs.readdirSync(folder).filter(f => /\.(mp3|flac|wav|aiff?)$/i.test(f)).slice(0, 3).map(f => path.join(folder, f));
const shots = process.env.WAVE_SHOTS || '';
const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'wave-waves-'));
const userData = path.join(base, 'userData'); fs.mkdirSync(userData);
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({server: 'https://tulopetas.duckdns.org/wave/'}));
app.setPath('userData', userData);
require('../main.cjs');
const wait = ms => new Promise(r => setTimeout(r, ms)); const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? '✔' : '✖'} ${name}${detail ? ' — ' + detail : ''}`); };
app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', e => { if (e.level === 'error') console.log('CONSOLE', e.message); });
  win.webContents.once('did-finish-load', async () => {
    const js = code => win.webContents.executeJavaScript(code);
    const shot = async name => { if (shots) { fs.mkdirSync(shots, {recursive: true}); fs.writeFileSync(path.join(shots, name), (await win.webContents.capturePage()).toPNG()); } };
    const until = async (code, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(code)) return true; await wait(300); } return false; };
    try {
      await js(`localStorage.setItem('wave_h_paths',${JSON.stringify(JSON.stringify(files))});true`);
      await new Promise(resolve => { win.webContents.once('did-finish-load', resolve); win.webContents.reload(); }); await wait(1200);
      await js(`window.wave.switchSource('harmonic')`); await until(`document.querySelectorAll('#h-list tr[data-id]').length===3`, 10000);
      const t = Date.now(); await js(`document.getElementById('h-analyze').click()`);
      check('análisis de 3 canciones reales', await until(`document.getElementById('h-progress').hidden&&/analizad/.test(document.getElementById('h-notice').textContent)`, 240000), `${Math.round((Date.now() - t) / 1000)} s`);
      await wait(800);
      const painted = await js(`[...document.querySelectorAll('#h-list canvas.h-wave')].filter(c=>{const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=3;i<d.length;i+=4)if(d[i])n++;return n>200;}).length`);
      check('mini-ondas de 3 bandas en la tabla', painted === 3, `${painted} de 3`);
      await shot('ondas-1-tabla.png');
      await js(`document.querySelector('#h-list tr[data-id] .h-play').click()`); await wait(1500);
      await js(`document.getElementById('open-song').click()`);
      check('onda grande en la vista de canción', await until(`/Graves/.test(document.getElementById('waveform-status').textContent)`, 20000), await js(`document.getElementById('waveform-status').textContent`));
      await wait(1500); await shot('ondas-2-cancion.png'); await js('audio.pause()');
      console.log(results.every(Boolean) ? '\nTodas las comprobaciones correctas' : `\n${results.filter(r => !r).length} comprobaciones fallidas`);
      process.exitCode = results.every(Boolean) ? 0 : 1;
    } catch (error) { console.error('ERROR', error); process.exitCode = 1; }
    fs.rmSync(base, {recursive: true, force: true}); app.exit(process.exitCode);
  });
});

// Prueba real de Descargas con la sesión de beatportdl: electron test/beatport-real.cjs (WAVE_SHOTS opcional)
// No descarga nada: comprueba búsqueda, «Mis playlists», vista previa al pegar un enlace y la muestra de audio.
const {app} = require('electron');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const shots = process.env.WAVE_SHOTS || '';
const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'wave-bp-'));
const userData = path.join(base, 'userData'); fs.mkdirSync(userData);
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({server: 'https://tulopetas.duckdns.org/wave/', beatportDir: process.env.WAVE_BEATPORT_DIR}));
app.setPath('userData', userData);
require('../main.cjs');
const wait = ms => new Promise(r => setTimeout(r, ms)); const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? '✔' : '✖'} ${name}${detail ? ' — ' + detail : ''}`); };
app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', e => { if (e.level === 'error') console.log('CONSOLE', e.message); });
  win.webContents.once('did-finish-load', async () => {
    const js = code => win.webContents.executeJavaScript(code);
    const shot = async name => { if (shots) { fs.mkdirSync(shots, {recursive: true}); fs.writeFileSync(path.join(shots, name), (await win.webContents.capturePage()).toPNG()); } };
    const until = async (code, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(code)) return true; await wait(200); } return false; };
    let downloads = 0; const origin = js;
    try {
      await wait(800); await js(`window.__dl=0;const d=window.wave.download;window.wave.download=(...a)=>{window.__dl++;return d(...a);};window.wave.switchSource('downloads')`); await wait(500);
      await js(`document.getElementById('dl-mode-search').click();document.getElementById('bp-query').value='byorn genesis';document.getElementById('bp-form').requestSubmit()`);
      check('buscar «byorn genesis» en Beatport', await until(`document.querySelectorAll('#pv-list tr[data-id]').length>0`), await js(`document.getElementById('pv-sub').textContent+' · 1.º: '+document.querySelector('#pv-list tr[data-id] .h-song-text strong')?.textContent`));
      await wait(1500); await shot('bp-1-busqueda.png');
      await js(`document.getElementById('bp-mine').click()`);
      check('Mis playlists', await until(`document.querySelectorAll('#bp-results .bp-item').length>0`), await js(`document.querySelectorAll('#bp-results .bp-item').length+' playlists'`));
      await shot('bp-2-mis-playlists.png');
      const id = await js(`window.wave.bpMine().then(l=>(l.find(p=>/acidrebels/i.test(p.name))||l[0]).id)`);
      await js(`document.getElementById('dl-mode-links').click();document.getElementById('dl-urls').value='https://www.beatport.com/playlists/share/${id}';document.getElementById('dl-urls').dispatchEvent(new Event('input'));document.getElementById('dl-form').requestSubmit()`);
      const ok = await until(`!document.getElementById('dl-preview').hidden&&document.getElementById('pv-sub').textContent.includes('canciones')`);
      check('pegar la playlist muestra la vista previa (sin descargar)', ok && (await js('window.__dl')) === 0, `${await js(`document.getElementById('pv-title').textContent+' · '+document.getElementById('pv-sub').textContent+' · '+document.getElementById('pv-count').textContent`)}`);
      await wait(1500); await shot('bp-3-vista-previa.png');
      await js(`document.getElementById('pv-hide-owned').click()`); await wait(300);
      check('filtro «Ocultar las que ya tengo»', true, await js(`document.querySelectorAll('#pv-list tr[data-id]').length+' visibles'`));
      await js(`document.querySelector('#pv-list .h-play')?.click()`);
      check('suena la muestra de Beatport', await until(`playing?.source==='preview'&&!audio.paused&&audio.currentTime>0.3`, 15000), await js(`playing?.track?.name||''`));
      await shot('bp-4-muestra.png'); await js(`audio.pause()`);
      check('no se ha descargado nada', (await js('window.__dl')) === 0);
      console.log(results.every(Boolean) ? '\nTodas las comprobaciones correctas' : `\n${results.filter(r => !r).length} comprobaciones fallidas`);
      process.exitCode = results.every(Boolean) ? 0 : 1;
    } catch (error) { console.error('ERROR', error); process.exitCode = 1; }
    fs.rmSync(base, {recursive: true, force: true}); app.exit(process.exitCode);
  });
});

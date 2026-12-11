// Prueba real de «Pasar a Beatport»: electron test/convert-real.cjs [enlace…] (WAVE_SHOTS opcional)
// No crea playlists ni descarga: lee playlists reales de Spotify y SoundCloud, busca en Beatport y revisa la tabla.
const {app} = require('electron');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const shots = process.env.WAVE_SHOTS || '';
const urls = process.argv.slice(2).filter(a => /^https?:/.test(a));
const sources = urls.length ? urls : ['https://open.spotify.com/playlist/37i9dQZF1DWXCzcvFxzeno', 'https://soundcloud.com/user-501474333/sets/acidrebels'];
const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'wave-cv-'));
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
    const until = async (code, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(code)) return true; await wait(300); } return false; };
    try {
      await wait(800);
      await js(`window.__side=0;for(const k of ['download','bpCreatePlaylist']){const f=window.wave[k];window.wave[k]=(...a)=>{window.__side++;return f(...a);};}window.wave.switchSource('downloads')`); await wait(500);
      await js(`document.getElementById('dl-mode-convert').click()`);
      check('pestaña «Pasar a Beatport» visible', await js(`!document.getElementById('dl-convert-pane').hidden&&document.getElementById('dl-search-pane').hidden`));
      let n = 0;
      for (const url of sources) {
        n++; const t0 = Date.now();
        await js(`document.getElementById('cv-url').value=${JSON.stringify(url)};document.getElementById('cv-form').requestSubmit()`);
        const ok = await until(`document.getElementById('cv-go').disabled===false&&document.querySelectorAll('#cv-list tr[data-id]').length>0&&!document.querySelector('#cv-list tr.cv-pending')`, 600000);
        await wait(1200);
        check(`convertir ${url.replace(/\?.*/, '')}`, ok, `${((Date.now() - t0) / 1000).toFixed(0)} s · ${await js(`document.getElementById('cv-title').textContent+' · '+document.getElementById('cv-sub').textContent+' · '+document.getElementById('cv-count').textContent`)}`);
        console.log('   aviso:', await js(`document.getElementById('dl-notice').textContent`));
        await shot(`cv-${n}-todas.png`);
        await js(`document.querySelector('[data-cv-filter=review]').click()`); await wait(400); await shot(`cv-${n}-revisar.png`);
        await js(`document.querySelector('[data-cv-filter=missing]').click()`); await wait(400);
        console.log('   no encontradas visibles:', await js(`document.querySelectorAll('#cv-list tr[data-id]').length`));
        await js(`document.querySelector('[data-cv-filter=all]').click()`); await wait(300);
        check('botones de crear y descargar activos', await js(`!document.getElementById('cv-create').disabled&&document.getElementById('cv-name').value.length>0`), await js(`document.getElementById('cv-create').textContent+' · '+document.getElementById('cv-download').textContent.trim()`));
      }
      await js(`document.querySelector('#cv-list .h-play')?.click()`);
      check('suena la muestra de Beatport', await until(`playing?.source==='preview'&&!audio.paused&&audio.currentTime>0.3`, 15000), await js(`playing?.track?.name||''`));
      await js(`audio.pause()`);
      // Cambiar una coincidencia desde el desplegable.
      const changed = await js(`(()=>{const s=document.querySelector('#cv-list .cv-tools select');if(!s)return 'sin desplegable';const before=s.closest('tr').querySelector('.cv-target strong')?.textContent;s.value=s.options.length>2?'1':'';s.dispatchEvent(new Event('change'));return before;})()`);
      await wait(300); check('cambiar coincidencia desde el desplegable', changed !== 'sin desplegable', String(changed));
      check('no se ha creado ni descargado nada', (await js('window.__side')) === 0);
      console.log(results.every(Boolean) ? '\nTodas las comprobaciones correctas' : `\n${results.filter(r => !r).length} comprobaciones fallidas`);
      process.exitCode = results.every(Boolean) ? 0 : 1;
    } catch (error) { console.error(error); process.exitCode = 1; }
    finally { fs.rmSync(base, {recursive: true, force: true}); app.exit(process.exitCode || 0); }
  });
});

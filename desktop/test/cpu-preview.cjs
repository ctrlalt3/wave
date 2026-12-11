// Mide la CPU mientras suena una muestra de Beatport (sesión real de beatportdl).
const {app} = require('electron'); const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'wave-cpu-')); app.setPath('userData', path.join(base, 'u'));
require('../main.cjs'); const wait = ms => new Promise(r => setTimeout(r, ms));
app.on('browser-window-created', (_e, win) => win.webContents.once('did-finish-load', async () => {
  const js = c => win.webContents.executeJavaScript(c);
  await wait(800); await js(`window.wave.switchSource('downloads')`); await wait(300);
  const id = await js(`window.wave.bpMine().then(l=>(l.find(p=>/acidrebels/i.test(p.name))||l[0]).id)`);
  await js(`document.getElementById('dl-mode-links').click();document.getElementById('dl-urls').value='https://www.beatport.com/playlists/share/${id}';document.getElementById('dl-form').requestSubmit()`);
  for (let i = 0; i < 60 && !(await js(`!document.getElementById('dl-preview').hidden`)); i++) await wait(300);
  await wait(1500);
  const sample = async label => { const m = app.getAppMetrics(); await wait(5000); const m2 = app.getAppMetrics(); const by = m2.map(p => ({type: p.type, cpu: Math.round(p.cpu.percentCPUUsage)})); console.log(label, JSON.stringify(by.filter(p => p.cpu > 0))); };
  await sample('reposo');
  await js(`window.__long=[];new PerformanceObserver(l=>{for(const e of l.getEntries())window.__long.push(Math.round(e.duration));}).observe({type:'longtask'});true`);
  for (let i = 0; i < 6; i++) { await js(`document.querySelectorAll('#pv-list .h-play')[${i}]?.click()`); await wait(700); }
  console.log('tareas largas al cambiar de muestra:', await js('JSON.stringify(window.__long)'), 'filas en DOM:', await js(`document.querySelectorAll('#pv-list tr[data-id]').length`), 'imgs:', await js(`document.querySelectorAll('#pv-list img').length`));
  console.log('suena:', await js(`!audio.paused&&audio.currentTime>0`));
  await sample('muestra');
  console.log('peticiones:', global.__previewRequests || 'n/d');
  fs.rmSync(base, {recursive: true, force: true}); app.exit(0);
}));

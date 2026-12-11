// Prueba de respuesta: node_modules/.bin/electron test/responsiveness.cjs
// Crea una biblioteca sintética de 20 000 canciones y mide tareas largas (>200 ms) del hilo de la interfaz.
const {app, dialog} = require('electron');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'wave-resp-'));
const music = path.join(base, 'Music'); const other = path.join(base, 'Other');
for (let f = 0; f < 40; f++) { const dir = path.join(music, `Carpeta ${f}`); fs.mkdirSync(dir, {recursive: true}); for (let i = 0; i < 500; i++) fs.writeFileSync(path.join(dir, `Artista ${i} - Canción ${f}-${i}.mp3`), 'x'); }
fs.mkdirSync(other); for (let i = 0; i < 20; i++) fs.writeFileSync(path.join(other, `Otra ${i}.mp3`), 'x');
// WAV estéreo de ~30 MB (3 min) para medir el cálculo de la onda.
{ const rate = 44100, seconds = 178, frames = rate * seconds, data = Buffer.alloc(frames * 4);
  for (let i = 0; i < frames; i++) { const v = Math.round(Math.sin(i / 20) * 12000 * (0.5 + 0.5 * Math.sin(i / rate))); data.writeInt16LE(v, i * 4); data.writeInt16LE(v, i * 4 + 2); }
  const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  fs.writeFileSync(path.join(other, 'Onda larga.wav'), Buffer.concat([h, data])); }
const userData = path.join(base, 'userData'); fs.mkdirSync(userData);
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({folder: music, server: 'http://127.0.0.1:9/'}));
app.setPath('userData', userData);
dialog.showOpenDialog = async () => ({canceled: false, filePaths: [other]});
require('../main.cjs');
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function check(name, ok, detail = '') { results.push({name, ok, detail}); console.log(`${ok ? '✔' : '✖'} ${name}${detail ? ' — ' + detail : ''}`); }
app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', e => { if (e.level === 'error') console.log('CONSOLE', e.message, e.sourceId, e.lineNumber); });
  win.webContents.once('did-finish-load', async () => {
    const js = code => win.webContents.executeJavaScript(code);
    try {
      await js(`window.__long=[];new PerformanceObserver(l=>{for(const e of l.getEntries())window.__long.push({d:Math.round(e.duration),at:window.__phase||'?'});}).observe({type:'longtask',buffered:false});true`);
      const phase = name => js(`window.__phase=${JSON.stringify(name)};window.__long.length`);
      const longest = async name => (await js(`window.__long.filter(e=>e.at===${JSON.stringify(name)}).map(e=>e.d)`));
      await wait(1000);
      await phase('scan'); await js(`window.wave.switchSource('local')`);
      for (let i = 0; i < 60 && !(await js(`libraries.local.folders.length`)); i++) await wait(250);
      check('al abrir solo se lee la carpeta raíz', (await js(`libraries.local.tracks.length`)) === 0 && (await js(`libraries.local.folders.length`)) === 41, `${await js(`libraries.local.folders.length`)} carpetas`);
      await js(`document.getElementById('list-layout').click()`);
      await phase('folder'); await js(`navigate('Carpeta 3')`); for (let i = 0; i < 40 && (await js(`libraries.local.tracks.length`)) < 500; i++) await wait(100);
      check('abrir una subcarpeta lee solo esa carpeta', (await js(`libraries.local.tracks.length`)) === 500);
      await phase('all'); const t0 = Date.now(); await js(`navigate('',true)`);
      for (let i = 0; i < 120 && (await js(`libraries.local.tracks.length`)) < 20000; i++) await wait(250);
      await wait(500);
      check('«Todas las canciones» carga las 20 000', (await js(`libraries.local.tracks.length`)) === 20000, `${Date.now() - t0} ms`);
      const rowsInDom = await js(`document.querySelectorAll('#list tr.track').length`);
      check('solo se pintan filas visibles', rowsInDom < 300, `${rowsInDom} filas en el DOM`);
      check('cargar y pintar 20 000 filas sin tareas largas', (await longest('all')).every(d => d <= 200), `tareas: ${JSON.stringify(await longest('all'))}`);
      await phase('play'); const t1 = await js(`(()=>{const s=performance.now();const t=visibleTracks()[5];playing={source:'local',id:t.id,track:t};audio.dispatchEvent(new Event('play'));audio.dispatchEvent(new Event('pause'));audio.dispatchEvent(new Event('play'));return Math.round(performance.now()-s);})()`);
      check('reproducir/pausar en lista grande < 100 ms', t1 < 100, `${t1} ms`);
      await phase('scroll'); await js(`(async()=>{const el=[...document.querySelectorAll('section,#table-wrap,main')].find(n=>n.scrollHeight>n.clientHeight+1&&/(auto|scroll)/.test(getComputedStyle(n).overflowY))||document.scrollingElement;for(let i=0;i<40;i++){el.scrollTop+=900;await new Promise(r=>requestAnimationFrame(r));}})()`);
      await wait(300);
      const visibleRows = await js(`document.querySelectorAll('#list tr.track').length`);
      check('desplazamiento sin tareas largas', (await longest('scroll')).every(d => d <= 200), `tareas: ${JSON.stringify(await longest('scroll'))}, ${visibleRows} filas visibles`);
      await phase('choose'); await js(`opBegin('cloud')`);
      await js(`document.getElementById('choose').click()`);
      for (let i = 0; i < 20 && (await js(`libraries.local.root`)) !== other; i++) await wait(250);
      check('«Elegir carpeta» funciona con la nube ocupada', (await js(`libraries.local.root`)) === other, await js(`libraries.local.root`));
      await js(`opEnd('cloud')`);
      await phase('wave'); await js(`(async()=>{const t=libraries.local.tracks.find(x=>x.filename==='Onda larga.wav');await playTrack(t,'local');audio.pause();document.getElementById('open-song').click();})()`);
      for (let i = 0; i < 60 && !/clic en la onda/.test(await js(`document.getElementById('waveform-status').textContent`)); i++) await wait(250);
      const status = await js(`document.getElementById('waveform-status').textContent`);
      check('onda de un WAV de 30 MB sin tareas largas', /clic en la onda/.test(status) && (await longest('wave')).every(d => d <= 200), `${status}; tareas: ${JSON.stringify(await longest('wave'))}`);
      const paths = []; for (let f = 0; f < 10; f++) for (let i = 0; i < 500; i++) paths.push(path.join(music, `Carpeta ${f}`, `Artista ${i} - Canción ${f}-${i}.mp3`));
      await js(`localStorage.setItem('wave_h_paths',${JSON.stringify(JSON.stringify(paths))});true`);
      await new Promise(resolve => { win.webContents.once('did-finish-load', resolve); win.webContents.reload(); });
      await wait(1500);
      await js(`window.__long=[];new PerformanceObserver(l=>{for(const e of l.getEntries())window.__long.push({d:Math.round(e.duration),at:window.__phase||'?'});}).observe({type:'longtask'});true`);
      await phase('harmonic'); await js(`window.wave.switchSource('harmonic')`);
      const tRestore = Date.now(); for (let i = 0; i < 160 && !/5000/.test(await js(`document.getElementById('h-count').textContent`)); i++) await wait(250);
      const hRowsDom = await js(`document.querySelectorAll('#h-list tr[data-id]').length`);
      await js(`(async()=>{const el=[...document.querySelectorAll('section')].find(n=>!n.hidden&&n.scrollHeight>n.clientHeight+1)||document.scrollingElement;for(let i=0;i<30;i++){el.scrollTop+=900;await new Promise(r=>requestAnimationFrame(r));}})()`); await wait(300);
      check('análisis con 5 000 canciones restauradas', /5000/.test(await js(`document.getElementById('h-count').textContent`)) && hRowsDom < 300 && (await longest('harmonic')).every(d => d <= 200), `${hRowsDom} filas en el DOM; tareas: ${JSON.stringify(await longest('harmonic'))}`);
      const failed = results.filter(r => !r.ok).length;
      console.log(failed ? `\n${failed} comprobaciones fallidas` : '\nTodas las comprobaciones correctas');
      process.exitCode = failed ? 1 : 0;
    } catch (error) { console.error('ERROR', error); process.exitCode = 1; }
    fs.rmSync(base, {recursive: true, force: true}); app.exit(process.exitCode);
  });
});

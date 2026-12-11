// Prueba con la música real del usuario: electron test/real-library.cjs  (WAVE_MUSIC, WAVE_SHOTS opcionales)
// Parte de la configuración real con «folder: "/"». El selector nativo se sustituye por la carpeta indicada.
const {app, dialog} = require('electron');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const music = fs.realpathSync(process.env.WAVE_MUSIC || path.join(os.homedir(), 'Music'));
const shots = process.env.WAVE_SHOTS || '';
const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'wave-real-'));
const userData = path.join(base, 'userData'); fs.mkdirSync(userData);
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({folder: '/', server: 'https://tulopetas.duckdns.org/wave/'}));
app.setPath('userData', userData);
dialog.showOpenDialog = async () => ({canceled: false, filePaths: [music]});
require('../main.cjs');
const wait = ms => new Promise(r => setTimeout(r, ms)); const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? '✔' : '✖'} ${name}${detail ? ' — ' + detail : ''}`); };
app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', e => { if (e.level === 'error') console.log('CONSOLE', e.message); });
  win.webContents.once('did-finish-load', async () => {
    const js = code => win.webContents.executeJavaScript(code);
    const shot = async name => { if (shots) { fs.mkdirSync(shots, {recursive: true}); fs.writeFileSync(path.join(shots, name), (await win.webContents.capturePage()).toPNG()); } };
    const until = async (code, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(code)) return true; await wait(150); } return false; };
    try {
      await wait(800);
      await js(`window.wave.switchSource('local')`); await wait(800);
      check('al iniciar no se abre ninguna carpeta (ni «/»)', !(await js('libraries.local.loaded')) && !JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'))).folder);
      await shot('1-inicio.png');
      let t = Date.now(); await js(`document.getElementById('empty-choose').click()`);
      check('elegir ~/Music', await until(`libraries.local.root===${JSON.stringify(music)}&&!busy('local-scan')`), `${Date.now() - t} ms, ${await js('libraries.local.folders.length-1')} subcarpetas, ${await js('libraries.local.tracks.length')} canciones en la raíz`);
      await shot('2-music.png');
      const folder = await js(`(libraries.local.folders.find(f=>f.parent===''&&/hard/i.test(f.name))||libraries.local.folders.find(f=>f.parent===''))?.path`);
      t = Date.now(); await js(`navigate(${JSON.stringify(folder)})`);
      check(`abrir la subcarpeta «${folder}»`, await until(`libraries.local.loadedFolders.has(${JSON.stringify(folder)})&&!busy('local-scan')`), `${Date.now() - t} ms, ${await js('visibleTracks().length')} canciones`);
      const track = await js(`visibleTracks()[0]?.id`);
      await js(`playTrack(libraries.local.tracks.find(x=>x.id===${JSON.stringify(track)}),'local')`);
      check('reproduce una canción real', await until(`!audio.paused&&audio.currentTime>0.3`, 8000), await js('playing?.track?.filename'));
      await js(`navigate('')`); await wait(400);
      check('por defecto: cabecera y carpetas contraídas', await js(`document.body.classList.contains('compact-header')&&document.body.classList.contains('folders-collapsed')&&getComputedStyle(document.getElementById('folders')).display==='none'`));
      check('la lista de canciones no tiene marco', await js(`getComputedStyle(document.getElementById('table-wrap')).borderTopWidth==='0px'`));
      await shot('3-por-defecto.png');
      await js(`document.getElementById('folders-toggle').click()`); await wait(300);
      const scroll = await js(`(()=>{const f=document.getElementById('folders');const c=[...document.querySelectorAll('.finder-column')];return {folders:[f.scrollHeight,f.clientHeight,getComputedStyle(f).overflowY],cols:c.map(x=>[x.scrollHeight,x.clientHeight,getComputedStyle(x).overflowY])};})()`);
      check('carpetas desplegadas y con scroll', scroll.folders[2] !== 'hidden' && scroll.cols.every(c => c[2] !== 'hidden') && (scroll.cols.length > 0 || scroll.folders[0] > 0), JSON.stringify(scroll));
      await shot('4-carpetas.png');
      await js(`document.getElementById('folders-toggle').click()`); await wait(200);
      await js(`document.getElementById('toggle-sidebar').click()`); await wait(400);
      check('barra lateral contraída', await js(`document.getElementById('sidebar').getBoundingClientRect().width<80`), `${await js(`Math.round(document.getElementById('sidebar').getBoundingClientRect().width)`)} px`);
      await shot('5-sin-barra.png');
      await js(`document.getElementById('default-folder').click()`); await wait(300);
      check('«Abrir al iniciar» guarda la carpeta', JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'))).defaultFolder === music);
      console.log(results.every(Boolean) ? '\nTodas las comprobaciones correctas' : `\n${results.filter(r => !r).length} comprobaciones fallidas`);
      process.exitCode = results.every(Boolean) ? 0 : 1;
    } catch (error) { console.error('ERROR', error); process.exitCode = 1; }
    fs.rmSync(base, {recursive: true, force: true}); app.exit(process.exitCode);
  });
});

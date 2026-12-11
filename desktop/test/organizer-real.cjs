// Organizador con canciones reales copiadas a una carpeta temporal (no toca ~/Music).
const {app, dialog} = require('electron'); const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const src = fs.realpathSync(path.join(os.homedir(), 'Music', 'ADE Special 2026： Hard Techno'));
const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'wave-org-')); const lib = path.join(base, 'Biblioteca');
fs.mkdirSync(path.join(lib, 'Hard'), {recursive: true}); fs.mkdirSync(path.join(lib, 'Sesion'));
for (const f of fs.readdirSync(src).filter(f => /\.mp3$/i.test(f)).slice(0, 4)) fs.copyFileSync(path.join(src, f), path.join(lib, f));
app.setPath('userData', path.join(base, 'u')); dialog.showOpenDialog = async () => ({canceled: false, filePaths: [lib]});
require('../main.cjs'); const wait = ms => new Promise(r => setTimeout(r, ms)); const results = [];
const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? '✔' : '✖'} ${n}${d ? ' — ' + d : ''}`); };
app.on('browser-window-created', (_e, win) => { win.webContents.on('console-message', e => { if (e.level === 'error') console.log('CONSOLE', e.message); }); win.webContents.once('did-finish-load', async () => {
  const js = c => win.webContents.executeJavaScript(c);
  const shot = async n => { if (process.env.WAVE_SHOTS) fs.writeFileSync(path.join(process.env.WAVE_SHOTS, n), (await win.webContents.capturePage()).toPNG()); };
  try {
    await wait(800); await js(`window.wave.switchSource('local')`); await wait(300); await js(`document.getElementById('empty-choose').click()`); await wait(1500);
    await js(`document.getElementById('list-layout')?.click()`); await wait(300);
    const drag = (fromSel, toSel) => js(`(()=>{const dt=new DataTransfer();const from=document.querySelector(${JSON.stringify(fromSel)});from.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:dt}));return new Promise(r=>setTimeout(()=>{const to=[...document.querySelectorAll('.org-target')].find(n=>n.textContent.includes(${JSON.stringify(toSel)}));if(!to){r('sin destino');return;}to.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dt}));to.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));from.dispatchEvent(new DragEvent('dragend',{bubbles:true,dataTransfer:dt}));r('ok');},300));})()`);
    const first = await js(`document.querySelector('#list tr.track strong').textContent`);
    await js(`(()=>{const dt=new DataTransfer();document.querySelector('#list tr.track').dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:dt}));})()`); await wait(400);
    check('al arrastrar se abre el panel lateral', await js(`!document.getElementById('organizer').hidden`), await js(`[...document.querySelectorAll('.org-target span')].map(s=>s.textContent).join(', ')`));
    await shot('org-1-panel.png');
    await js(`document.querySelector('#list tr.track').dispatchEvent(new DragEvent('dragend',{bubbles:true}))`); await wait(400);
    console.log('  arrastre a «Hard»:', await drag('#list tr.track', 'Hard')); await wait(2500);
    check('soltar en «Hard» mueve el archivo en disco', fs.readdirSync(path.join(lib, 'Hard')).length === 1 && fs.readdirSync(lib).filter(f => /\.mp3$/i.test(f)).length === 3, fs.readdirSync(path.join(lib, 'Hard')).join(', '));
    await js(`window.waveOrganizer.open()`); await wait(300);
    await js(`(()=>{const f=document.querySelector('.org-new');f.querySelector('input').value='Para el set';f.requestSubmit();})()`); await wait(300);
    console.log('  arrastre a categoría:', await drag('#list tr.track', 'Para el set')); await wait(500);
    await js(`window.waveOrganizer.open()`); await wait(300);
    check('categoría temporal guarda la canción sin mover archivos', (await js(`window.waveOrganizer.state.categories[0]?.items.length`)) === 1 && fs.readdirSync(lib).filter(f => /\.mp3$/i.test(f)).length === 3);
    await shot('org-2-categoria.png');
    await js(`(()=>{const s=document.querySelector('.org-cat-actions select');s.value='Sesion';s.dispatchEvent(new Event('change'));})()`); await wait(2500);
    check('«Mover todo a…» mueve la categoría a «Sesion»', fs.readdirSync(path.join(lib, 'Sesion')).length === 1 && (await js(`window.waveOrganizer.state.categories[0]?.items.length`)) === 0, fs.readdirSync(path.join(lib, 'Sesion')).join(', '));
    console.log('  carpeta a carpeta:', await drag('[data-folder="Sesion"]', 'Hard')); await wait(2500);
    check('arrastrar una carpeta la mueve dentro de otra', fs.existsSync(path.join(lib, 'Hard', 'Sesion')));
    await js(`window.waveOrganizer.close()`); await wait(300);
    await js(`document.getElementById('tray-toggle').click()`); await wait(400);
    check('«Bandeja de copias» abre el panel sin arrastrar', await js(`!document.getElementById('organizer').hidden&&!!document.querySelector('.org-tray-head')`));
    await js(`(()=>{const boxes=[...document.querySelectorAll('#list tr.track input[type=checkbox]')].slice(0,2);boxes.forEach(b=>b.click());document.getElementById('copy-selected').click();})()`); await wait(800);
    check('copiar a la bandeja aparece en el panel', (await js(`document.querySelectorAll('.org-tray .org-cat-item').length`)) === 2, await js(`document.querySelector('.org-tray-head b').textContent`));
    if (process.env.WAVE_SHOTS) fs.writeFileSync(path.join(process.env.WAVE_SHOTS, 'org-3-bandeja.png'), (await win.webContents.capturePage()).toPNG());
    const pasteDir = path.join(base, 'Pegar'); fs.mkdirSync(pasteDir); dialog.showOpenDialog = async () => ({canceled: false, filePaths: [pasteDir]});
    await js(`[...document.querySelectorAll('.org-tray .org-cat-actions button')].find(b=>b.textContent.includes('Elegir destino')).click()`); await wait(2000);
    check('«Elegir destino…» pega las copias', fs.readdirSync(pasteDir).length === 2, fs.readdirSync(pasteDir).length + ' archivos');
    console.log(results.every(Boolean) ? '\nTodas las comprobaciones correctas' : `\n${results.filter(r => !r).length} comprobaciones fallidas`); process.exitCode = results.every(Boolean) ? 0 : 1;
  } catch (e) { console.error('ERROR', e); process.exitCode = 1; }
  fs.rmSync(base, {recursive: true, force: true}); app.exit(process.exitCode);
}); });

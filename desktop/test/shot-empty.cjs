const {app, dialog} = require('electron'); const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const music = fs.realpathSync(path.join(os.homedir(), 'Music'));
const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'wave-e-')); app.setPath('userData', path.join(base, 'u'));
dialog.showOpenDialog = async () => ({canceled: false, filePaths: [music]}); require('../main.cjs');
const wait = ms => new Promise(r => setTimeout(r, ms));
app.on('browser-window-created', (_e, win) => win.webContents.once('did-finish-load', async () => {
  const js = c => win.webContents.executeJavaScript(c);
  await wait(800); await js(`window.wave.switchSource('local')`); await wait(400); await js(`document.getElementById('empty-choose').click()`); await wait(1500);
  await js(`navigate(libraries.local.folders.find(f=>f.name.normalize('NFC')==='carpeta sin título').path)`); await wait(1200);
  fs.writeFileSync(process.env.OUT, (await win.webContents.capturePage()).toPNG());
  console.log(await js(`JSON.stringify({empty:!document.getElementById('empty').hidden,title:document.getElementById('empty-title').textContent,notice:document.getElementById('notice').textContent})`));
  fs.rmSync(base, {recursive: true, force: true}); app.exit(0);
}));

// Prueba de la interfaz de Spotify: configuración, botón Reproducir en la búsqueda real y modo mando en el reproductor
// (el estado de Spotify Connect se simula porque requiere la cuenta Premium del usuario).
const {app} = require('electron');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const shots = process.env.WAVE_SHOTS || '';
const base = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'wave-sp-'));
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
    const until = async (code, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(code)) return true; await wait(250); } return false; };
    try {
      await wait(800); await js(`window.wave.switchSource('spotify')`); await wait(800);
      check('sin Client ID muestra los pasos de configuración', await js(`!document.getElementById('sp-setup').hidden&&document.getElementById('sp-redirect').textContent==='http://127.0.0.1:43821/callback'`));
      await js(`document.getElementById('spotify-query').value='charlotte de witte';document.getElementById('spotify-form').requestSubmit()`);
      const searched = await until(`document.querySelectorAll('.spotify-play').length>0`, 15000);
      check('búsqueda real con botón «Reproducir»', searched, await js(`document.querySelectorAll('.spotify-play').length+' resultados'`));
      await shot('sp-1-busqueda.png');
      // Simula una cuenta conectada y un dispositivo para comprobar el modo mando del reproductor.
      {const {ipcMain}=require('electron');let isPlaying=true,progress=60000;global.__calls=[];
       const fake=(name,fn)=>{ipcMain.removeHandler('wave:'+name);ipcMain.handle('wave:'+name,(_e,...a)=>fn(...a));};
       fake('sp-status',async()=>({clientId:true,connected:true,user:'tulopetas',product:'premium',redirect:'x'}));
       fake('sp-devices',async()=>[{id:'mac',name:'MacBook de prueba',type:'Computer',active:true,volume:80}]);
       fake('sp-play',async o=>{global.__calls.push('play');});
       fake('sp-control',async(a,v)=>{global.__calls.push(a);if(a==='pause')isPlaying=false;if(a==='resume')isPlaying=true;if(a==='seek')progress=v;});
       fake('sp-state',async()=>({playing:isPlaying,progress,device:{id:'mac',name:'MacBook de prueba',volume:80},track:{id:'1',name:'Doppler',artist:'Charlotte de Witte',album:'Doppler',duration:434000,cover:''}}));}
      await js(`window.wave.switchSource('server')`); await wait(300); await js(`window.wave.switchSource('spotify')`); await wait(800);
      await js(`document.querySelector('.spotify-play').click()`);
      check('Reproducir pasa el reproductor a modo Spotify', await until(`document.body.classList.contains('remote-playing')&&document.getElementById('now-title').textContent==='Doppler'`, 5000), await js(`document.getElementById('now-title').textContent+' · '+document.getElementById('now-folder').textContent`));
      await shot('sp-2-mando.png');
      await js(`document.getElementById('play').click()`); await wait(600);
      await js(`(()=>{const s=document.getElementById('seek');s.value='500';s.dispatchEvent(new Event('change',{bubbles:true}));})()`); await wait(300);
      const calls = JSON.stringify(global.__calls);
      check('play/pausa y posición se envían a Spotify', /pause/.test(calls) && /seek/.test(calls) && /play/.test(calls), calls);
      console.log(results.every(Boolean) ? '\nTodas las comprobaciones correctas' : `\n${results.filter(r => !r).length} comprobaciones fallidas`);
      process.exitCode = results.every(Boolean) ? 0 : 1;
    } catch (error) { console.error('ERROR', error); process.exitCode = 1; }
    fs.rmSync(base, {recursive: true, force: true}); app.exit(process.exitCode);
  });
});

// Proceso principal de Electron de la sesión de depuración. Lo lanza server.cjs; habla con él por IPC de Node.
const electron = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const {fakeExternal} = require('./fixture.cjs');
const {realServices, realHost, loginUrl} = require('./data.cjs');
const {brief} = require('./logs.cjs');
const {app, BrowserWindow, dialog, ipcMain, shell, clipboard, safeStorage, net, session} = electron;

const temp = process.env.WAVE_MCP_TEMP;
if (!temp || !process.send) { console.error('harness.cjs solo se lanza desde mcp/server.cjs'); app.exit(1); }
const music = path.join(temp,'Music');
const real = realServices();
app.setPath('userData',path.join(temp,'settings'));
app.setPath('music',music);
app.commandLine.appendSwitch('use-mock-keychain');

const commands = new Map();
const send = message => { if (process.connected) process.send(message); };
const h = {
  temp, music,
  log: (source, level, message) => send({type:'log',source,level,message:String(message)}),
  command: (name, fn) => commands.set(name,fn),
  window() { const win = BrowserWindow.getAllWindows()[0]; if (!win) throw new Error('Wave no tiene ninguna ventana abierta.'); return win; },
};

// Efectos externos: se registran en vez de ejecutarse.
const effect = (name, result) => (...args) => { h.log('effect','info',`${name} ${brief(JSON.stringify(args.filter(a => !(a instanceof BrowserWindow))),300)}`); return result; };
dialog.showOpenDialog = async (...args) => effect('dialog.showOpenDialog',{canceled:false,filePaths:[music]})(...args);
dialog.showOpenDialogSync = effect('dialog.showOpenDialogSync',[music]);
dialog.showSaveDialog = async (...args) => effect('dialog.showSaveDialog',{canceled:true,filePath:''})(...args);
dialog.showSaveDialogSync = effect('dialog.showSaveDialogSync',undefined);
dialog.showMessageBox = async (...args) => effect('dialog.showMessageBox',{response:0,checkboxChecked:false})(...args);
dialog.showMessageBoxSync = effect('dialog.showMessageBoxSync',0);
dialog.showErrorBox = effect('dialog.showErrorBox');
const openExternal = shell.openExternal.bind(shell);
shell.openExternal = async (url, ...rest) => {
  if (!real || !loginUrl(url)) return effect('shell.openExternal')(url,...rest);
  h.log('effect','info','shell.openExternal real: inicio de sesión de Spotify');
  return openExternal(url,...rest);
};
shell.openPath = async (...args) => effect('shell.openPath','')(...args);
shell.trashItem = async (...args) => effect('shell.trashItem')(...args);
shell.showItemInFolder = effect('shell.showItemInFolder');
for (const name of ['clear','write','writeText','writeBuffer','writeHTML','writeImage','writeRTF','writeBookmark','writeFindText']) clipboard[name] = effect('clipboard.'+name);
clipboard.readText = effect('clipboard.readText','');
// document.execCommand escribe en el portapapeles real sin pasar por el módulo clipboard: se corta en la página.
const noClipboard = `{const run=document.execCommand.bind(document);document.execCommand=(name,...args)=>/^(copy|cut|paste)$/i.test(name)?(console.info('execCommand '+name+' interceptado'),true):run(name,...args)}void 0`;
app.on('web-contents-created',(_event,contents) => {
  for (const name of ['copy','cut','paste']) contents[name] = effect('webContents.'+name);
  contents.on('dom-ready',() => contents.executeJavaScript(noClipboard));
});
// Sin llavero real: el token de la sesión vive en el userData temporal.
safeStorage.isEncryptionAvailable = () => true;
safeStorage.encryptString = value => Buffer.from(value);
safeStorage.decryptString = buffer => buffer.toString();

// Red: solo la máquina local; en modo real, además Beatport y Spotify.
const external = url => {
  const {protocol, hostname} = new URL(url);
  if (real && /^(https|wss):$/.test(protocol) && realHost(hostname)) return false;
  return /^(https?|wss?):$/.test(protocol) && !['127.0.0.1','localhost','[::1]'].includes(hostname);
};
const originalFetch = net.fetch.bind(net);
net.fetch = async (input, options) => {
  const url = String(input.url || input);
  if (!external(url)) return originalFetch(input,options);
  const fake = real ? null : fakeExternal(url);
  h.log('effect',fake?'info':'warn',`net.fetch externo ${fake?'simulado':'bloqueado'}: ${url.split('?')[0]}`);
  if (fake) return fake;
  throw new Error('Red externa bloqueada en la sesión de depuración.');
};
app.whenReady().then(() => session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
  const cancel = external(details.url);
  if (cancel) h.log('effect','warn',`petición externa bloqueada: ${details.url.split('?')[0]}`);
  callback({cancel});
}));
// Sin esto Electron muestra un diálogo nativo ante una excepción.
process.on('uncaughtException',error => { console.error(error); });

h.command('screenshot',async () => {
  const image = await h.window().webContents.capturePage();
  const {width} = image.getSize();
  return (width > 1200 ? image.resize({width:1200}) : image).toPNG().toString('base64');
});

process.on('message',async({id,cmd,args}) => {
  try {
    const fn = commands.get(cmd);
    if (!fn) throw new Error('Orden desconocida: '+cmd);
    send({id,result:await fn(args)});
  } catch (error) { send({id,error:error?.message || String(error)}); }
});
process.on('disconnect',() => { fs.rmSync(temp,{recursive:true,force:true}); app.exit(0); });

// Los módulos van antes de main.cjs para que puedan envolver ipcMain.handle y net.fetch.
require('./logs.cjs').harness(h);
require('./interact.cjs').harness(h);
require('./backend.cjs').harness(h);
// main.cjs abre discos de /Volumes sin diálogo y luego permite mover sus archivos: en esta sesión no se abren.
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, fn) => handle(channel,channel !== 'wave:open-volume' ? fn : (_event,folder) => {
  effect(channel+' bloqueado')(folder);
  throw new Error('Discos reales bloqueados en la sesión de depuración.');
});
require('../main.cjs');

app.whenReady().then(async() => {
  for (;;) {
    const contents = BrowserWindow.getAllWindows()[0]?.webContents;
    if (contents && contents.getURL().endsWith('ui/index.html') && !contents.isLoading()) break;
    await new Promise(resolve => setTimeout(resolve,60));
  }
  send({type:'ready'});
});

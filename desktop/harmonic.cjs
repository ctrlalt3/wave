// Análisis armónico (motor DJ Harmonic) y descargas (beatportdl / scdl / yt-dlp) para Wave.
// El proceso principal lanza harmonic/bridge.py con el Python del motor y recibe eventos JSON por líneas.
const {spawn} = require('node:child_process');
const {createHash} = require('node:crypto');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const AUDIO_EXTS = new Set(['.mp3','.wav','.flac','.aiff','.aif','.m4a','.ogg']);
const HOME = os.homedir();
const DEFAULTS = {
  engineDir: path.join(HOME,'Music','DJ-Harmonic-Clone'),
  downloadDir: path.join(HOME,'Documents','rekordbox','descargas'),
  beatportDir: path.join(HOME,'Documents','rekordbox','beatportdl'),
};
const SEARCH_PATH = ['/opt/homebrew/bin','/usr/local/bin','/usr/bin','/bin',...(process.env.PATH||'').split(path.delimiter)];
const MAX_FILES = 20000;

function bridgeScript() { return path.join(__dirname,'harmonic','bridge.py').replace(`app.asar${path.sep}`,`app.asar.unpacked${path.sep}`); }
function executable(file) { try { fsSync.accessSync(file,fsSync.constants.X_OK); return fsSync.statSync(file).isFile(); } catch { return false; } }
function which(name) { for (const dir of SEARCH_PATH) { const file = path.join(dir,name); if (dir && executable(file)) return file; } return ''; }
function isAudio(file) { const base = path.basename(file); return !base.startsWith('.') && AUDIO_EXTS.has(path.extname(base).toLowerCase()); }

async function collectAudio(target, out = []) {
  let info; try { info = await fs.stat(target); } catch { return out; }
  if (info.isFile()) { if (isAudio(target)) out.push(target); return out; }
  if (!info.isDirectory()) return out;
  let entries; try { entries = await fs.readdir(target,{withFileTypes:true}); } catch { return out; }
  entries.sort((a,b)=>a.name.localeCompare(b.name,'es',{numeric:true}));
  for (const entry of entries) {
    if (out.length >= MAX_FILES) break;
    if (entry.name.startsWith('.')) continue;
    const full = path.join(target,entry.name);
    if (entry.isDirectory()) await collectAudio(full,out);
    else if (entry.isFile() && isAudio(full)) out.push(full);
  }
  return out;
}

const CAMELOT = /^(1[0-2]|[1-9])[AB]$/;
const NOTES = ['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'];
const CAMELOT_MAJOR = {0:8,7:9,2:10,9:11,4:12,11:1,6:2,1:3,8:4,3:5,10:6,5:7};
const CAMELOT_MINOR = {9:8,4:9,11:10,6:11,1:12,8:1,3:2,10:3,5:4,0:5,7:6,2:7};
function standardKey(camelot) {
  const minor = camelot.endsWith('A'), n = Number(camelot.slice(0,-1)), table = minor ? CAMELOT_MINOR : CAMELOT_MAJOR;
  const pc = Object.keys(table).find(key=>table[key]===n);
  return pc === undefined ? '' : NOTES[pc]+(minor?'m':'');
}

class Harmonic {
  constructor({userData, config, saveConfig, send}) {
    this.userData = userData; this.config = config; this.saveConfig = saveConfig; this.send = send;
    this.allowed = new Map(); this.jobs = new Map(); this.cache = null; this.cacheDirty = false; this.saving = Promise.resolve();
    this.cachePath = path.join(userData,'harmonic-cache.json');
  }
  settings() {
    const c = this.config();
    return {engineDir:c.harmonicDir||DEFAULTS.engineDir, downloadDir:c.downloadDir||DEFAULTS.downloadDir, beatportDir:c.beatportDir||DEFAULTS.beatportDir};
  }
  python() { return path.join(this.settings().engineDir,'.venv','bin','python'); }
  beatportDest() {
    try { const yml = fsSync.readFileSync(path.join(this.settings().beatportDir,'beatportdl-config.yml'),'utf8'); const m = /^\s*downloads_directory\s*:\s*["']?(.+?)["']?\s*$/m.exec(yml); if (m) return m[1].replace(/^~(?=\/)/, os.homedir()); } catch {}
    return this.settings().downloadDir;
  }
  status() {
    const s = this.settings();
    return {
      ...s,
      beatportDest: this.beatportDest(),
      engine: fsSync.existsSync(path.join(s.engineDir,'engine.py')) && executable(this.python()),
      beatport: executable(path.join(s.beatportDir,'beatportdl')),
      scdl: Boolean(which('scdl')), ytdlp: Boolean(which('yt-dlp')), workers: this.config().harmonicWorkers || 0,
      busy: [...this.jobs.keys()],
    };
  }
  async setWorkers(value) { const n = Number(value); if (![0,1,2,4].includes(n)) throw new Error('Valor no válido.'); this.config().harmonicWorkers = n; await this.saveConfig(); return this.status(); }
  async setSetting(key, value) {
    const map = {engineDir:'harmonicDir', downloadDir:'downloadDir', beatportDir:'beatportDir'};
    if (!map[key] || typeof value !== 'string' || !path.isAbsolute(value)) throw new Error('Ajuste no válido.');
    const info = await fs.stat(value).catch(()=>null); if (!info?.isDirectory()) throw new Error('La carpeta no existe.');
    this.config()[map[key]] = value; await this.saveConfig(); return this.status();
  }

  id(file) { const id = createHash('sha1').update(file).digest('hex').slice(0,20); this.allowed.set(id,file); return id; }
  resolve(id) { const file = typeof id === 'string' && this.allowed.get(id); if (!file) throw new Error('Pista no disponible.'); return file; }

  async loadCache() {
    if (this.cache) return this.cache;
    try { this.cache = JSON.parse(await fs.readFile(this.cachePath,'utf8')); if (!this.cache || typeof this.cache !== 'object') this.cache = {}; }
    catch { this.cache = {}; }
    return this.cache;
  }
  persist() {
    if (!this.cacheDirty) return this.saving; this.cacheDirty = false;
    const data = JSON.stringify(this.cache);
    this.saving = this.saving.then(async()=>{const tmp = this.cachePath+'.tmp';await fs.writeFile(tmp,data,{mode:0o600});await fs.rename(tmp,this.cachePath);}).catch(()=>{});
    return this.saving;
  }

  async describe(files) {
    await this.loadCache(); const rows = [];
    for (const file of [...new Set(files)].slice(0,MAX_FILES)) {
      let info; try { info = await fs.stat(file); } catch { continue; }
      if (!info.isFile()) continue;
      const cached = this.cache[file], fresh = cached && cached.size === info.size && cached.mtime === info.mtimeMs;
      rows.push({id:this.id(file), path:file, filename:path.basename(file), folder:path.basename(path.dirname(file)), size:info.size, modified:info.mtimeMs, analysis:fresh?cached.analysis:null});
    }
    return rows;
  }
  async expand(paths) {
    const files = [];
    for (const target of paths) { if (typeof target === 'string' && path.isAbsolute(target)) await collectAudio(target,files); if (files.length >= MAX_FILES) break; }
    return this.describe(files);
  }

  run(kind, command, payload, onEvent) {
    if (this.jobs.has(kind)) return Promise.reject(new Error(kind==='download'?'Ya hay una descarga en curso.':'Ya hay un análisis o exportación en curso.'));
    const status = this.status();
    // Las descargas no necesitan el motor: si falta su .venv se usa el python3 del sistema.
    const python = status.engine ? this.python() : ['download','preview'].includes(command) ? which('python3') : '';
    if (!python) return Promise.reject(new Error(`No se encuentra el motor de DJ Harmonic en ${status.engineDir} (falta engine.py o .venv).`));
    return new Promise((resolve,reject)=>{
      const child = spawn(python,[bridgeScript(),command],{
        cwd:this.settings().engineDir, stdio:['pipe','pipe','pipe'],
        env:{...process.env, WAVE_HARMONIC_DIR:this.settings().engineDir, PYTHONUNBUFFERED:'1', PYTHONIOENCODING:'utf-8', PATH:SEARCH_PATH.filter(Boolean).join(path.delimiter)},
      });
      this.jobs.set(kind,child); this.send('wave:harmonic-busy',[...this.jobs.keys()]);
      let buffer = '', stderr = '', result = null, failure = null;
      child.stdout.setEncoding('utf8');
      child.stdout.on('data',chunk=>{
        buffer += chunk; let index;
        while ((index = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0,index); buffer = buffer.slice(index+1); if (!line.trim()) continue;
          let event; try { event = JSON.parse(line); } catch { continue; }
          if (event.event === 'done') result = event; else if (event.event === 'error') failure = new Error(event.message);
          try { onEvent(event); } catch {}
        }
      });
      child.stderr.setEncoding('utf8'); child.stderr.on('data',chunk=>{stderr = (stderr+chunk).slice(-4000);});
      child.stdin.on('error',()=>{}); child.stdin.end(JSON.stringify(payload));
      child.on('error',error=>{failure = error;});
      child.on('close',(code,signal)=>{
        this.jobs.delete(kind); this.send('wave:harmonic-busy',[...this.jobs.keys()]);
        if (child.cancelled) resolve({...(result||{}),cancelled:true});
        else if (result) resolve(result);
        else reject(failure || new Error(`El motor terminó inesperadamente (${signal||code}). ${stderr.trim().split('\n').pop()||''}`.trim()));
      });
    });
  }
  cancel(kind) {
    const child = this.jobs.get(kind); if (!child) return false;
    child.cancelled = true; child.kill('SIGTERM'); setTimeout(()=>{ if (child.exitCode === null) child.kill('SIGKILL'); },8000);
    return true;
  }

  async analyze(ids, force = false) {
    if (!Array.isArray(ids) || !ids.length) throw new Error('Añade canciones para analizar.');
    await this.loadCache();
    const items = [];
    for (const id of new Set(ids)) {
      const file = this.resolve(id); const info = await fs.stat(file).catch(()=>null); if (!info) continue;
      const cached = this.cache[file];
      if (!force && cached?.analysis?.status === 'OK' && cached.size === info.size && cached.mtime === info.mtimeMs) continue;
      items.push({id,file,info});
    }
    if (!items.length) return {analyzed:0, total:0, errors:0};
    const byPath = new Map(items.map(item=>[item.file,item])); let errors = 0, analyzed = 0;
    this.send('wave:harmonic',{type:'start',total:items.length,ids:items.map(item=>item.id)});
    const workers = [1,2,4].includes(this.config().harmonicWorkers) ? this.config().harmonicWorkers : 0;
    const result = await this.run('analyze','analyze',{paths:items.map(item=>item.file),workers},event=>{
      if (event.event !== 'track') return;
      const track = event.track, item = byPath.get(track.path); if (!item) return;
      analyzed++; if (track.status !== 'OK') errors++;
      const previous = this.cache[track.path]?.analysis;
      const analysis = {...track, edited:undefined};
      if (previous?.edited && track.status === 'OK') for (const key of previous.edited) analysis[key] = previous[key];
      if (previous?.edited) analysis.edited = previous.edited;
      this.cache[track.path] = {size:item.info.size, mtime:item.info.mtimeMs, analysis}; this.cacheDirty = true;
      if (analyzed % 5 === 0) this.persist();
      this.send('wave:harmonic',{type:'track',id:item.id,analysis,done:event.done,total:event.total});
    });
    await this.persist();
    return {analyzed, total:items.length, errors, cancelled:Boolean(result.cancelled)};
  }

  // Onda de 3 bandas de un archivo: de la caché si el archivo no ha cambiado; si no, se calcula (en cola, de una en una).
  async waveFor(file) {
    await this.loadCache(); const info = await fs.stat(file).catch(()=>null); if (!info) throw new Error('Archivo no disponible.');
    const entry = this.cache[file]; const fresh = entry && entry.size === info.size && entry.mtime === info.mtimeMs;
    const cached = fresh ? [entry.wave, entry.analysis?.wave].find(w => w?.v === 2) : null; if (cached) return cached;
    const job = (this.waveChain || Promise.resolve()).catch(()=>{}).then(async()=>{
      let wave = null;
      await this.run('waveform','waves',{paths:[file]},event=>{ if (event.event === 'wave' && event.path === file) wave = event.wave; });
      if (!wave) throw new Error('No se pudo calcular la onda de este archivo.');
      const current = this.cache[file]; this.cache[file] = current && current.size === info.size && current.mtime === info.mtimeMs ? {...current, wave} : {size:info.size, mtime:info.mtimeMs, analysis:null, wave};
      this.cacheDirty = true; this.persist(); return wave;
    });
    this.waveChain = job; return job;
  }
  async edit(id, field, value) {
    const file = this.resolve(id); await this.loadCache();
    const entry = this.cache[file]; if (!entry?.analysis) throw new Error('Analiza la canción antes de editarla.');
    const a = entry.analysis;
    if (field === 'energy') { const n = Number(value); if (!Number.isInteger(n) || n < 1 || n > 5) throw new Error('La energía va de 1 a 5.'); a.energy = n; }
    else if (field === 'genre') { if (typeof value !== 'string' || value.length > 80) throw new Error('Género no válido.'); a.genre = value.trim(); }
    else if (field === 'camelot') { const key = String(value).trim().toUpperCase(); if (!CAMELOT.test(key)) throw new Error('Tono no válido. Usa notación Camelot, por ejemplo 8A.'); a.camelot = key; a.key_std = standardKey(key); }
    else if (field === 'bpm') { const n = Number(String(value).replace(',','.')); if (!Number.isFinite(n) || n < 40 || n > 250) throw new Error('BPM no válido.'); a.bpm = Math.round(n*100)/100; }
    else throw new Error('Campo no válido.');
    a.edited = [...new Set([...(a.edited||[]), field==='camelot'?'camelot':field, ...(field==='camelot'?['key_std']:[])])];
    this.cacheDirty = true; await this.persist(); return a;
  }

  async exportTracks(ids, options, chooseFolder) {
    await this.loadCache();
    const tracks = [];
    for (const id of new Set(ids||[])) { const file = this.resolve(id); const a = this.cache[file]?.analysis; if (a?.status === 'OK') tracks.push({...a,path:file}); }
    if (!tracks.length) throw new Error('No hay canciones analizadas para exportar.');
    const aiff = options?.aiff !== false, rbxml = Boolean(options?.rbxml), engineDJ = Boolean(options?.engineDJ);
    if (!aiff && !rbxml && !engineDJ) throw new Error('Elige al menos un destino de exportación.');
    const dst = aiff || rbxml ? await chooseFolder() : this.settings().downloadDir; if (!dst) return null;
    const target = [-9,-14].includes(options?.target) ? options.target : null;
    const organize = ['energy','genre','energy+genre'].includes(options?.organize) ? options.organize : null;
    const notation = options?.notation === 'standard' ? 'standard' : 'camelot';
    this.send('wave:harmonic',{type:'export-start',total:tracks.length});
    const result = await this.run('analyze','export',{tracks,dst,target,organize,notation,engineDJ,rbxml,aiff},event=>{
      if (event.event === 'progress') this.send('wave:harmonic',{type:'export-progress',done:event.done,total:event.total,title:event.title});
    });
    return {...result, dst};
  }

  async preview(url) {
    const result = await this.run('preview','preview',{url},()=>{});
    return {title: result.title || '', uploader: result.uploader || '', items: result.items || []};
  }
  async download(urls) {
    const split = (Array.isArray(urls)?urls:[]).flatMap(url=>String(url).replace(/(\S)(https?:\/\/)/gi,'$1 $2').split(/\s+/));
    // beatportdl no entiende /library/playlists/ID (playlists propias): se usa el enlace equivalente /playlists/share/ID.
    const clean = [...new Set(split.map(url=>url.trim().replace(/[.,;)]+$/,'').replace(/^(https?:\/\/(?:www\.)?beatport\.com)\/library\/playlists\/(\d+).*$/i,'$1/playlists/share/$2')).filter(url=>/^https?:\/\/\S+$/i.test(url)))].slice(0,2000);
    if (!clean.length) throw new Error('Pega al menos un enlace válido (Beatport, SoundCloud u otro).');
    const s = this.settings();
    const result = await this.run('download','download',{urls:clean,dest:s.downloadDir,beatportDir:s.beatportDir},event=>{
      if (event.event === 'log') this.send('wave:download',{type:'log',line:event.line,url:event.url});
      else if (event.event === 'progress') this.send('wave:download',{type:'progress',done:event.done,total:event.total,url:event.url});
      else if (event.event === 'start') this.send('wave:download',{type:'start',total:event.total});
      else if (event.event === 'item') this.send('wave:download',{type:'item',url:event.url,ok:event.ok,error:event.error});
    });
    const files = await this.describe(result.files||[]);
    return {files, errors:result.errors||[], dest:result.dest||s.downloadDir, cancelled:Boolean(result.cancelled)};
  }
}

module.exports = {Harmonic, collectAudio, isAudio, standardKey, DEFAULTS, which};

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Carga un script de ui/ con un DOM mínimo: cada id es un nodo falso que guarda sus listeners.
function load(file, globals) {
  const nodes = {}, events = {};
  const node = () => ({children: [], dataset: {}, listeners: {}, classList: {add() {}, toggle() {}},
    get lastChild() { return this.children.at(-1); },
    append(...items) { this.children.push(...items); }, replaceChildren(...items) { this.children = items; },
    addEventListener(name, fn) { this.listeners[name] = fn; }, setAttribute() {}, querySelector: () => null, querySelectorAll: () => [], contains: () => false, focus() {}});
  const context = vm.createContext({
    $: id => nodes[id] ||= node(), element: (tag, text) => Object.assign(node(), {textContent: text}),
    action: (text, run) => Object.assign(node(), {textContent: text, run}), icon: node, notice() {}, toast() {},
    document: {addEventListener() {}, querySelectorAll: () => [], activeElement: null},
    window: {addEventListener(name, fn) { events[name] = fn; }}, setInterval() {}, setTimeout() {}, clearTimeout() {},
    localStorage: {getItem: () => '1', setItem() {}}, ...globals,
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../ui', file), 'utf8'), context);
  return {context, nodes, events};
}
const settle = () => new Promise(resolve => setImmediate(resolve));
const linked = {folder: 'A', url: 'https://soundcloud.com/a', last_sync: null, interval_minutes: 60};

test('una carpeta cargada y borrada no bloquea los avisos', async () => {
  const toasts = [];
  const server = {loaded: true, loadedFolders: new Set(['A', 'A/vieja']), tracks: [{folderPath: 'A/vieja'}], path: 'A/vieja'};
  const {context, events} = load('linked.js', {libraries: {server}, serverGeneration: 0, source: 'local', toast: text => toasts.push(text)});
  context.window.wave = {
    state: async () => ({server: 's'}),
    sourceChanges: async () => ({server: 's', now: 2, changes: [{folder: 'A', new_count: 1}], failing: []}),
    serverFolders: async () => ({folders: [{path: 'A'}]}),
    serverTracks: async folder => { assert.equal(folder, 'A'); return []; },
  };
  context.$('downloads').hidden = true;
  events.focus(); await settle();
  assert.deepEqual(toasts, ['1 canción nueva en A']);
  assert.deepEqual([...server.loadedFolders], ['A']);
  assert.equal(server.tracks.length, 0);
  assert.equal(server.path, '');
});

test('el sondeo no repinta con el selector de intervalo en uso', async () => {
  const {context, events} = load('linked.js', {ago: () => ''});
  context.window.wave = {sources: async () => [linked]};
  context.document.activeElement = {matches: () => true};
  events['wave-linked'](); await settle();
  assert.equal(context.$('ln-list').children.length, 0);
  context.document.activeElement = null;
  events['wave-linked'](); await settle();
  assert.equal(context.$('ln-list').children.length, 1);
});

test('«Actualizando…» caduca si el servidor nunca termina', async () => {
  let now = 0;
  const {context, events} = load('linked.js', {ago: () => '', Date: {now: () => now}});
  context.window.wave = {sources: async () => [linked], sourceRefresh: async () => ({})};
  const status = () => context.$('ln-list').children[0].children[0].children[2].textContent;
  events['wave-linked'](); await settle();
  context.$('ln-list').children[0].children[1].children[2].run(); await settle();
  assert.equal(status(), 'Actualizando…');
  now = 12 * 60000;
  events['wave-linked'](); await settle();
  assert.equal(status(), 'Aún sin revisar');
});

test('las canciones sin descargar salen con su motivo', async () => {
  const {context, events} = load('linked.js', {ago: () => ''});
  context.window.wave = {sources: async () => [{...linked, unmatched: [{title: 'A – B', reason: 'No está en Beatport ni en SoundCloud.'}]}]};
  events['wave-linked'](); await settle();
  const [summary, list] = context.$('ln-list').children[0].children[0].children.at(-1).children;
  assert.equal(summary.textContent, 'Sin descargar (1)');
  assert.equal(list.children[0].textContent, 'A – B. No está en Beatport ni en SoundCloud.');
});

test('una canción que falló se vuelve a cargar tras buscar de nuevo', async () => {
  const audio = {error: null, addEventListener() {}}, loads = [];
  const {context} = load('soundcloud.js', {audio, playing: null, playbackQueue: [], artworkCache: new Map()});
  context.playTrack = track => { if (context.playing?.id !== track.id) { loads.push(track.id); context.playing = {id: track.id}; } };
  context.window.wave = {soundcloudSearch: async () => ({results: [{id: 1, type: 'track', title: 't', available: true}]})};
  const search = async () => {
    context.$('sc-query').value = 'x';
    context.$('sc-form').listeners.submit({preventDefault() {}}); await settle();
    context.$('sc-results').children[0].run();
  };
  await search();
  audio.error = {code: 4};
  await search();
  assert.deepEqual(loads, ['sc1', 'sc1']);
});

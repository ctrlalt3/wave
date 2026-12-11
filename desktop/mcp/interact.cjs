// Fase 2: wave_snapshot, wave_click, wave_type, wave_eval, wave_wait.
// register(mcp, session): corre en server.cjs. Registra herramientas con mcp.registerTool;
//   session.call(orden, args, timeoutMs) ejecuta una orden en la app (falla si no hay sesión).
// harness(h): corre en Electron antes de main.cjs. Registra órdenes con h.command(nombre, async args => resultado);
//   h.window() da la BrowserWindow.
const MAX_OUTPUT = 4000;

function register(mcp, session) {
  const {z} = require('zod');
  const target = z.string().min(1).describe('Ref de wave_snapshot (e12) o selector CSS');
  const tool = (name, description, inputSchema, cmd) => mcp.registerTool(name,{description,inputSchema},
    async args => ({content:[{type:'text',text:await session.call(cmd,args,(args.timeout || 10000) + 5000)}]}));

  tool('wave_snapshot','Lista los elementos visibles de la interfaz: ref, etiqueta, texto y estado.',{
    selector:z.string().optional().describe('Limitar a lo que hay dentro de este selector'),
    limit:z.number().int().min(1).max(500).default(120),
  },'snapshot');
  tool('wave_click','Hace clic en un elemento.',{target},'click');
  tool('wave_type','Sustituye el valor de un campo o elige una opción de un <select>.',{
    target, text:z.string(), enter:z.boolean().default(false).describe('Pulsar Intro después'),
  },'type');
  tool('wave_eval','Evalúa JavaScript. Expresión, o varias sentencias con return.',{
    code:z.string().min(1),
    target:z.enum(['renderer','main']).default('renderer').describe('renderer: la interfaz (window.wave.*). main: proceso principal, con app, Menu, BrowserWindow, require…'),
  },'eval');
  tool('wave_wait','Espera a que un elemento sea visible (o desaparezca) o a que una expresión JavaScript sea verdadera.',{
    selector:z.string().optional(),
    condition:z.string().optional().describe('Expresión JavaScript'),
    gone:z.boolean().default(false).describe('Esperar a que el selector deje de verse'),
    timeout:z.number().int().min(100).max(60000).default(5000).describe('ms'),
  },'wait');
}

// Las funciones page* se serializan y corren en la interfaz: no pueden usar nada de fuera.
function pageSnapshot({selector, limit}) {
  const root = selector ? document.querySelector(selector) : document.body;
  if (!root) return {error:`No existe ningún elemento "${selector}".`};
  const query = 'button,a[href],input,select,textarea,summary,h1,h2,h3,dialog[open],[role],[tabindex],[contenteditable=true],[aria-live]';
  const found = [...(root.matches(query) ? [root] : []),...root.querySelectorAll(query)]
    .filter(el => el.checkVisibility({visibilityProperty:true}) && el.getClientRects().length);
  const clean = value => String(value || '').replace(/\s+/g,' ').trim().slice(0,80);
  const lines = found.slice(0,limit).map(el => {
    if (!el.dataset.mcpRef) el.dataset.mcpRef = 'e' + (window.__mcpRef = (window.__mcpRef || 0) + 1);
    const field = el.matches('input,select,textarea');
    const container = el.matches('dialog,[role=dialog],[role=list],[role=listbox],[role=grid],[role=table],[role=tablist],[role=toolbar],[role=menu],[role=group],[role=region]');
    const name = clean(el.getAttribute('aria-label') || el.labels?.[0]?.innerText || (field || container ? '' : el.innerText) || el.title || el.placeholder);
    const role = el.getAttribute('role');
    const states = [];
    if (field && !['checkbox','radio','password','file'].includes(el.type)) states.push(`value=${JSON.stringify(clean(el.value))}`);
    if (el.matches(':disabled')) states.push('disabled');
    if (el.checked) states.push('checked');
    for (const key of ['pressed','selected','expanded','current','checked','disabled']) {
      const value = el.getAttribute('aria-' + key);
      if (value !== null) states.push(`${key}=${value}`);
    }
    return `${el.dataset.mcpRef} ${el.localName}${el.id ? '#' + el.id : ''}${el.type && field ? `[${el.type}]` : ''}${role ? ` (${role})` : ''}${name ? ` ${JSON.stringify(name)}` : ''}${states.length ? ` [${states.join(' ')}]` : ''}`;
  });
  if (found.length > limit) lines.push(`… ${found.length - limit} elementos más: usa selector o sube limit.`);
  return {value:lines.join('\n') || 'No hay elementos visibles.'};
}

function pageAct({target, text}) {
  let matches;
  try { matches = [...document.querySelectorAll(/^e\d+$/.test(target) ? `[data-mcp-ref="${target}"]` : target)]; }
  catch { return {error:`Selector no válido: "${target}".`}; }
  if (!matches.length) return {error:`No existe ningún elemento "${target}". Usa wave_snapshot para ver los disponibles.`};
  const el = matches.find(item => item.checkVisibility({visibilityProperty:true}));
  if (!el) return {error:`El elemento "${target}" existe pero no está visible.`};
  if (el.matches(':disabled')) return {error:`El elemento "${target}" está deshabilitado.`};
  const modal = document.querySelector('dialog:modal');
  if (modal && !modal.contains(el)) return {error:`El elemento "${target}" está tapado por el diálogo abierto${modal.id ? ' #' + modal.id : ''}.`};
  el.scrollIntoView({block:'nearest'});
  if (text === undefined) { el.click(); return {value:`Clic en ${target}.`}; }
  el.focus();
  if (el.localName === 'select') {
    const option = [...el.options].find(item => item.value === text || item.text.trim() === text);
    if (!option) return {error:`"${target}" no tiene la opción "${text}". Hay: ${[...el.options].map(item => item.text.trim()).join(', ').slice(0,300)}`};
    el.value = option.value;
  } else if (el.matches('textarea,input:not([type=checkbox],[type=radio],[type=file],[type=button],[type=submit])')) {
    el.value = text;
    if (text && !el.value) return {error:`"${target}" no admite el valor "${text}".`};
  } else if (el.isContentEditable) el.textContent = text;
  else return {error:`"${target}" no es un campo de texto ni un <select>.`};
  el.dispatchEvent(new Event('input',{bubbles:true}));
  el.dispatchEvent(new Event('change',{bubbles:true}));
  return {value:`Escrito en ${target}.`};
}

function harness(h) {
  const run = code => h.window().webContents.executeJavaScript(code,true);
  const page = async (fn, args) => {
    const result = await run(`(${fn})(${JSON.stringify(args)})`);
    if (result.error) throw new Error(result.error);
    return result.value;
  };
  const AsyncFunction = (async () => {}).constructor;
  // Admite una expresión o sentencias con return.
  const toBody = code => {
    const expression = `return (${code}\n)`;
    try { new AsyncFunction(expression); return expression; } catch {}
    try { new AsyncFunction(code); return code; } catch (error) { throw new Error('Error de sintaxis: ' + error.message); }
  };
  // executeJavaScript pierde el mensaje de los errores: se compila aquí y se capturan dentro de la página.
  const wrap = code => {
    const body = toBody(code);
    return `(async()=>{try{const v=await(async()=>{${body}\n})();let s;try{s=JSON.stringify(v)}catch{}return {value:s??String(v)}}catch(e){return {error:String(e?.stack||e).slice(0,1000)}}})()`;
  };
  const evaluate = async code => {
    const result = await run(wrap(code));
    if ('error' in result) throw new Error(result.error);
    return result.value;
  };

  const evaluateMain = async code => {
    const fn = new AsyncFunction('electron','require',`with(electron){${toBody(code)}\n}`);
    const value = await fn(require('electron'),require);
    try { return JSON.stringify(value) ?? String(value); } catch { return String(value); }
  };

  h.command('snapshot',args => page(pageSnapshot,args));
  h.command('click',({target}) => page(pageAct,{target}));
  h.command('type',async({target, text, enter}) => {
    const done = await page(pageAct,{target,text});
    if (enter) {
      const contents = h.window().webContents;
      // Sin contents.focus(): pageAct ya enfocó el campo dentro de la página y así no se roba el foco a la persona.
      for (const type of ['keyDown','char','keyUp']) contents.sendInputEvent({type,keyCode:type === 'char' ? '\r' : 'Enter'});
    }
    return done;
  });
  h.command('eval',async({code, target}) => {
    let timer;
    const value = await Promise.race([(target === 'main' ? evaluateMain : evaluate)(code),new Promise((_,reject) => { timer = setTimeout(() => reject(new Error('El código no terminó en 10 s.')),10000); })])
      .finally(() => clearTimeout(timer));
    return value.length > MAX_OUTPUT ? `${value.slice(0,MAX_OUTPUT)}… (${value.length} caracteres, recortado)` : value;
  });
  h.command('wait',async({selector, condition, gone, timeout}) => {
    if (!selector === !condition) throw new Error('Indica selector o condition (solo uno).');
    const code = selector
      ? `return [...document.querySelectorAll(${JSON.stringify(selector)})].some(el=>el.checkVisibility({visibilityProperty:true}))!==${gone}`
      : `return Boolean(await (${condition}\n))`;
    const what = selector ? `el selector "${selector}"${gone ? ' desaparezca' : ' sea visible'}` : `la condición "${condition}"`;
    const start = Date.now();
    let last = '';
    while (Date.now() - start < timeout) {
      let timer;
      try {
        const left = timeout - (Date.now() - start);
        const result = await Promise.race([evaluate(code),new Promise(resolve => { timer = setTimeout(resolve,left,'false'); })]);
        if (result === 'true') return `Cumplido en ${Date.now() - start} ms.`;
        last = '';
      } catch (error) {
        if (/^Error de sintaxis|SyntaxError/.test(error.message)) throw error;
        last = ` Último error: ${error.message.split('\n')[0]}`;
      } finally { clearTimeout(timer); }
      await new Promise(resolve => setTimeout(resolve,100));
    }
    throw new Error(`Tiempo agotado (${timeout} ms) esperando que ${what}.${last}`);
  });
}

module.exports = {register, harness};

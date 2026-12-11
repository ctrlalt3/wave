// Motor de plan de sincronización de archivos (D9/D15): compara servidor, estado de la última
// sincronización (base) y estado local. Es puro: no toca disco ni red. Cada entrada es
// Map|objeto id -> {path, hash}. Nunca borra una copia local modificada ni sobrescribe cambios locales.
const entries = value => value instanceof Map ? value : new Map(Object.entries(value || {}));

function planSync({server, base, local}) {
  server = entries(server); base = entries(base); local = entries(local);
  const plan = {download: [], upload: [], renameLocal: [], renameRemote: [], deleteLocal: [], deleteRemote: [], keepModified: [], conflicts: [], unchanged: 0};
  for (const id of new Set([...server.keys(), ...base.keys(), ...local.keys()])) {
    const s = server.get(id), b = base.get(id), l = local.get(id);
    if (!b) {
      if (s && !l) plan.download.push({id, path: s.path, hash: s.hash});
      else if (!s && l) plan.upload.push({id, path: l.path, hash: l.hash});
      else if (s && l) {
        if (s.hash === l.hash) { if (s.path !== l.path) plan.renameLocal.push({id, from: l.path, to: s.path}); else plan.unchanged++; }
        else plan.conflicts.push({id, kind: 'both-added', server: s, local: l});
      }
      continue;
    }
    if (!s) { // tombstone en el servidor
      if (!l) continue;
      if (l.hash === b.hash) plan.deleteLocal.push({id, path: l.path, hash: l.hash});
      else plan.keepModified.push({id, path: l.path, hash: l.hash, reason: 'deleted-on-server'});
      continue;
    }
    if (!l) { // borrado en local: se propaga como borrado remoto (destructivo, con vista previa)
      if (s.hash === b.hash) plan.deleteRemote.push({id, path: s.path, hash: s.hash});
      else plan.download.push({id, path: s.path, hash: s.hash}); // el servidor cambió después: gana el cambio
      continue;
    }
    const sChanged = s.hash !== b.hash, lChanged = l.hash !== b.hash;
    if (sChanged && lChanged && s.hash !== l.hash) { plan.conflicts.push({id, kind: 'both-modified', server: s, local: l}); plan.keepModified.push({id, path: l.path, hash: l.hash, reason: 'both-modified'}); continue; }
    if (sChanged && !lChanged) plan.download.push({id, path: s.path, hash: s.hash, replace: true});
    else if (lChanged && !sChanged) plan.upload.push({id, path: l.path, hash: l.hash, replace: true});
    const sMoved = s.path !== b.path, lMoved = l.path !== b.path;
    if (sMoved && !lMoved) plan.renameLocal.push({id, from: l.path, to: s.path});
    else if (lMoved && !sMoved) plan.renameRemote.push({id, from: s.path, to: l.path});
    else if (sMoved && lMoved && s.path !== l.path) plan.conflicts.push({id, kind: 'both-renamed', server: s, local: l});
    if (!sChanged && !lChanged && !sMoved && !lMoved) plan.unchanged++;
  }
  return plan;
}

// Acciones destructivas (borrados locales o remotos): requieren vista previa y confirmación.
function destructive(plan) { return {deleteLocal: plan.deleteLocal, deleteRemote: plan.deleteRemote}; }

module.exports = {planSync, destructive};

// Reading progress of one Google account.
//
//   {v:1, root:{t, id, name}, series:{<folder id>:{t, file, page, n, rtl?}}, done:{<file id>:{t, read}}}
//
// Every entry carries the time of its last change (ms): merging two copies keeps the newer entry, so devices can
// read offline and in any order. Ids are Drive's, hence renaming or moving a file does not lose its progress.

export const empty = () => ({v:1, series:{}, done:{}});

const newer = (a, b) => !a ? b : !b ? a : b.t > a.t ? b : a;

function mergeMap(a = {}, b = {}){
  const out = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) out[k] = newer(a[k], b[k]);
  return out;
}

/** Union of two copies; on equal times the first one wins. */
export function merge(a, b){
  const out = {v:1, series:mergeMap(a.series, b.series), done:mergeMap(a.done, b.done)}, root = newer(a.root, b.root);
  if (root) out.root = root;
  return out;
}

/** Same content, whatever the order of the keys. */
export function same(a, b){
  const flat = p => JSON.stringify([p.root?.t, ...["series", "done"].map(k => Object.entries(p[k] || {}).map(([i, e]) => i+e.t).sort())]);
  return flat(a) === flat(b);
}

export const isDone = (p, file) => !!p.done[file]?.read;

/** State of a series: {done, next, page, started, t}; `next` is null when everything is read. */
export function status(p, s){
  const here = p.series[s.id], done = s.files.filter(f => isDone(p, f.id)).length;
  const current = here && s.files.find(f => f.id === here.file);
  const last = s.files.findLastIndex(f => isDone(p, f.id));
  const next = current && !isDone(p, current.id) ? current : s.files.slice(last+1).find(f => !isDone(p, f.id)) || null;
  return {done, next, page:next && next === current ? here.page : 0, started:!!here || done > 0, t:here?.t || 0};
}

/** Page reached. */
export function reach(p, s, file, page, n, now = Date.now()){
  p.series[s.id] = {...p.series[s.id], t:now, file, page, n};
}

/** Volume read to the end. */
export function finish(p, s, file, now = Date.now()){
  p.done[file] = {t:now, read:true};
  p.series[s.id] = {...p.series[s.id], t:now, file, page:0};
}

/** Mark by hand: read up to a volume, or unread from it onwards. */
export function mark(p, s, file, read, now = Date.now()){
  const k = s.files.findIndex(f => f.id === file);
  for (const f of read ? s.files.slice(0, k+1) : s.files.slice(k)) if (isDone(p, f.id) !== read) p.done[f.id] = {t:now, read};
  p.series[s.id] = {...p.series[s.id], t:now, file, page:0};
}

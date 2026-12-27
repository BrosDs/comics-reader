// Reading progress of one Google account.
//
//   {v:1, root:{t, id, name}, series:{<id>:{t, file, page, n, rtl?}}, done:{<file id>:{t, read, s, n?}}}
//
// Every entry carries the time of its last change (ms): merging two copies keeps the newer entry, so devices can
// read offline and in any order. `s` is the series it was read from, `n` the pages of a volume read to the end
// (missing when marked by hand); {by, i} are added by outbox.js. Ids are Drive's, hence renaming or moving a file does not lose its progress.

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

// what was read in the desktop app: {done:Set of file ids, series:{<id>:{t, file (null = all read), page, started}},
// acks:{<device>: last event received}}
let base = {done:new Set(), series:{}, acks:{}};
/** Set the progress that counts where this account has none of its own. */
export const setBase = b => { base = {acks:{}, ...b}; };
export const readInSplash = file => base.done.has(file);
export const acks = () => base.acks;

// an entry the desktop app has received gives way to what it says now
const live = e => e?.by && (base.acks[e.by] || 0) >= e.i ? undefined : e;

export const isDone = (p, file) => live(p.done[file])?.read ?? base.done.has(file);

/** State of a series: {done, next, page, started, touched, t}; `next` is null when everything is read, `touched`
    tells that something was read or marked here and not only in the desktop app. */
export function status(p, s){
  const own = live(p.series[s.id]), pc = base.series[s.id], here = newer(own, pc), done = s.files.filter(f => isDone(p, f.id)).length;
  const current = here && s.files.find(f => f.id === here.file);
  const last = s.files.findLastIndex(f => isDone(p, f.id));
  const next = current && !isDone(p, current.id) ? current : s.files.slice(last+1).find(f => !isDone(p, f.id)) || null;
  const touched = !!own || s.files.some(f => live(p.done[f.id])), started = !!own || !!pc?.started || done > 0, t = here?.t || 0;
  if (here && here === pc && pc.file === null) return {done, next:null, page:0, started, touched, t};
  return {done, next, page:next && next === current ? here.page || 0 : 0, started, touched, t};
}

/* A new position; the reading direction is the only thing that stays. */
const place = (old, e) => old?.rtl === undefined ? e : {...e, rtl:old.rtl};

/** Page reached. */
export function reach(p, s, file, page, n, now = Date.now()){
  p.series[s.id] = place(p.series[s.id], {t:now, file, page, n});
}

/** Volume read to the end. */
export function finish(p, s, file, now = Date.now()){
  const at = p.series[s.id];
  p.done[file] = {t:now, read:true, s:s.id, n:at?.file === file && at.n || 0};
  p.series[s.id] = place(at, {t:now, file, page:0});
}

/** Mark by hand: read up to a volume, or unread from it onwards. */
export function mark(p, s, file, read, now = Date.now()){
  const k = s.files.findIndex(f => f.id === file);
  for (const f of read ? s.files.slice(0, k+1) : s.files.slice(k)) if (f.id === file || isDone(p, f.id) !== read) p.done[f.id] = {t:now, read, s:s.id};
  p.series[s.id] = place(p.series[s.id], {t:now, file, page:0});
}

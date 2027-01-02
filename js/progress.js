// Reading progress of one Google account.
//
//   {v:1, root:{t, id, name}, series:{<id>:{t, file, page, n, rtl?}}, done:{<file id>:{t, read, s, n?}},
//    days:{"<date> <device>":{t, pages, files, sec}}, states:{<series id>:{t, v}}, votes:{<series id>:{t, v}}, marks:{<series, file and page>:{t, s, file, page, text}}}
//
// Every entry carries the time of its last change (ms): merging two copies keeps the newer entry, so devices can
// read offline and in any order. `s` is the series it was read from, `n` the pages of a volume read to the end
// (missing when marked by hand), `sec` the seconds of reading until the entry leaves for the desktop app. `days` are kept
// only by who has no desktop app, which has its own statistics.
// A null vote or bookmark text removes what was there. {by, i} are added by outbox.js. Ids are Drive's, hence renaming or moving a file does not lose its progress.

const MAPS = ["series", "done", "states", "votes", "favs", "marks", "days"];
const MOST = 400;  // pages, at most, from one move: a jump to the end of a long volume is not reading
export const empty = () => ({v:1, ...Object.fromEntries(MAPS.map(k => [k, {}]))});

const newer = (a, b) => !a ? b : !b ? a : b.t > a.t ? b : a;

function mergeMap(a = {}, b = {}){
  const out = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) out[k] = newer(a[k], b[k]);
  return out;
}

/** Union of two copies; on equal times the first one wins. */
export function merge(a, b){
  const out = {v:1, ...Object.fromEntries(MAPS.map(k => [k, mergeMap(a[k], b[k])]))}, root = newer(a.root, b.root);
  if (root) out.root = root;
  return out;
}

/** Same content, whatever the order of the keys. */
export function same(a, b){
  const flat = p => JSON.stringify([p.root?.t, ...MAPS.map(k => Object.entries(p[k] || {}).map(([i, e]) => i+e.t).sort())]);
  return flat(a) === flat(b);
}

// what was read in the desktop app: {done:Set of file ids, series:{<id>:{t, file (null = all read), page, started}},
// acks:{<device>: last event received}}
let base = {done:new Set(), series:{}, acks:{}};
/** Set the progress that counts where this account has none of its own. */
export const setBase = b => { base = {acks:{}, ...b}; };
export const readInSplash = file => base.done.has(file);

// an entry the desktop app has received gives way to what it says now
const live = e => e?.by && (base.acks[e.by] || 0) >= e.i ? undefined : e;

export const isDone = (p, file) => live(p.done[file])?.read ?? base.done.has(file);

/** State of a series: {done, next, page, started, touched, t, state}; `state` is the entry of the state chosen here, `next` is null when everything is read, `touched`
    tells that something was read or marked here and not only in the desktop app. */
export function status(p, s){
  const own = live(p.series[s.id]), pc = base.series[s.id], here = newer(own, pc), done = s.files.filter(f => isDone(p, f.id)).length;
  const current = here && s.files.find(f => f.id === here.file);
  const last = s.files.findLastIndex(f => isDone(p, f.id));
  const next = current && !isDone(p, current.id) ? current : s.files.slice(last+1).find(f => !isDone(p, f.id)) || null;
  const state = live(p.states?.[s.id]);
  const touched = !!own || s.files.some(f => live(p.done[f.id])), started = !!own || !!pc?.started || done > 0, t = here?.t || 0;
  if (state?.v === "letto" && state.t >= t) return {done:s.files.length, next:null, page:0, started:true, touched, t, state};
  if (here && here === pc && pc.file === null) return {done, next:null, page:0, started, touched, t, state};
  return {done, next, page:next && next === current ? here.page || 0 : 0, started, touched, t, state};
}

/* A new position; the reading direction is the only thing that stays. */
const place = (old, e) => old?.rtl === undefined ? e : {...e, rtl:old.rtl};

/* Seconds of a volume not sent yet, with some more. */
const spent = (at, file, sec) => { const all = sec+(at && !at.by && at.file === file && at.sec || 0); return all ? {sec:all} : {}; };

/** Count what is about to be recorded with reach() or finish(): pages read up to `upto`, `files` finished, seconds. */
export function count(p, device, s, file, {upto, files = 0, sec = 0}, now = Date.now()){
  const at = p.series[s.id], d = upto-(at?.file === file ? at.page+1 : 0), k = `${globalThis.Logic.dayOf(new Date(now))} ${device}`, old = p.days[k] || {pages:0, files:0, sec:0};
  const pages = files ? Math.min(Math.max(0, d), MOST) : d > 0 && d <= MOST ? d : 0;
  if (pages || files || sec) p.days[k] = {t:now, pages:old.pages+pages, files:old.files+files, sec:old.sec+sec};
}

/** Page reached, after some seconds of reading. */
export function reach(p, s, file, page, n, now = Date.now(), sec = 0){
  p.series[s.id] = place(p.series[s.id], {t:now, file, page, n, ...spent(p.series[s.id], file, sec)});
}

/** Volume read to the end. */
export function finish(p, s, file, now = Date.now(), sec = 0){
  const at = p.series[s.id];
  p.done[file] = {t:now, read:true, s:s.id, n:at?.file === file && at.n || 0, ...spent(at, file, sec)};
  p.series[s.id] = place(at, {t:now, file, page:0});
}

/** Mark by hand: read up to a volume, or unread from it onwards. */
export function mark(p, s, file, read, now = Date.now()){
  const k = s.files.findIndex(f => f.id === file);
  for (const f of read ? s.files.slice(0, k+1) : s.files.slice(k)) if (f.id === file || isDone(p, f.id) !== read) p.done[f.id] = {t:now, read, s:s.id};
  p.series[s.id] = place(p.series[s.id], {t:now, file, page:0});
}

/** Start a series over, or mark all of it as read; `v` is the state it ends up in. */
export function whole(p, s, all, v, now = Date.now()){
  const act = all ? "c" : "r", first = s.files[0];
  for (const f of s.files) p.done[f.id] = {t:now, read:all, s:s.id, act};
  if (first) p.series[s.id] = place(p.series[s.id], {t:now, file:all ? s.files.at(-1).id : first.id, page:0});
  p.states[s.id] = {t:now, v, act};
}

/** Choose the state of a series, whatever was read. */
export function setState(p, s, v, now = Date.now()){ p.states[s.id] = {t:now, v}; }

/** Vote from 1 to 5, or null for none. */
export function vote(p, s, v, now = Date.now()){ p.votes[s.id] = {t:now, v}; }
export function voteOf(p, s){ const own = live(p.votes[s.id]); return (own ? own.v : s.note?.voto) || 0; }

/** Favorite toggle (readlist heart), per profile. */
export function setFav(p, s, v, now = Date.now()){ (p.favs ||= {})[s.id] = {t:now, v:!!v}; }
export function favOf(p, s){ const own = live(p.favs?.[s.id]); return own ? !!own.v : !!s.note?.preferito; }

/** Bookmark on a page, with an optional text; null removes it. */
export function bookmark(p, s, file, page, text, now = Date.now()){ p.marks[`${s.id} ${file}#${page}`] = {t:now, s:s.id, file, page, text}; }
/** Bookmarks of a series as [{file, page, text}], in reading order; those on files that cannot be opened here are left out. */
export function bookmarks(p, s){
  const idOf = new Map(Object.entries(s.keys || {}).map(([id, key]) => [key, id])), out = new Map(), place = new Map(s.files.map((f, j) => [f.id, j]));
  for (const b of s.note?.segnalibri || []) out.set(`${idOf.get(b.key)}#${b.page}`, {file:idOf.get(b.key), page:b.page, text:b.text});
  for (const e of Object.values(p.marks)) if (e.s === s.id && live(e)) out.set(`${e.file}#${e.page}`, e);
  return [...out.values()].filter(b => b.text !== null && place.has(b.file)).sort((a, b) => place.get(a.file)-place.get(b.file) || a.page-b.page);
}

// What is read here, on its way to the Splash desktop app.
//
// Splash reads splash-telefono-<device>.json files left in the comics folder: {device, events:[{i, t, e, id, item, ...}]},
// with e = "p" page reached, "f" volume finished, "m" marked by hand, "s" state, "v" vote, "b" bookmark, "r" started over, "c" all read; "tempo" in "p" and "f" is the reading time, [[i, seconds], ...]. It applies them in order of i and answers in its
// data with the last i seen of every device. A progress entry that became an event carries {by:device, i}: once
// confirmed it no longer counts, and what Splash says does (see progress.js).

/** Queue of a browser that has never sent anything. */
export const box = () => ({device:Array.from(crypto.getRandomValues(new Uint8Array(4)), b => b.toString(16).padStart(2, "0")).join(""), last:0, sent:0, file:null, events:[]});

const PARTS = 60;  // pieces of time in one event
function push(b, ev, profile){
  if (profile) ev.pf = profile;
  const l = b.events.at(-1), {sec, ...rest} = ev, i = ++b.last;
  const again = "psvl".includes(ev.e) && l?.e === ev.e && l.id === ev.id && l.item === ev.item && l.pf === ev.pf && !(l.tempo?.length > PARTS);
  if (again) b.events.pop();  // only the last one counts, but for the seconds of reading: Splash may have some already
  const tempo = [...(again && l.tempo || []), ...(sec > 0 ? [[i, sec]] : [])];
  b.events.push({i, ...rest, ...(tempo.length ? {tempo} : {})});
  return {by:b.device, i:b.last};
}

/** Turn the entries of `p` that never left into events, oldest first; returns true when there were some.
    `known` tells whether Splash has a volume as read, `profile` who is reading when it is not the owner. */
export function collect(p, library, b, known, profile = ""){
  const jobs = [], taken = new Set();
  for (const s of library){
    if (!s.keys) continue;
    const place = new Map(s.files.map((f, j) => [f.id, j])), groups = new Map();
    for (const f of s.files){
      const e = p.done[f.id];
      // a volume may be in more cards: it goes to the one it was read from
      if (!e || e.by || e.act || taken.has(f.id) || e.s && e.s !== s.id) continue;
      taken.add(f.id);
      const k = `${e.t} ${e.read} ${e.n === undefined ? "" : f.id}`;  // one mark by hand changes many volumes
      groups.set(k, [...(groups.get(k) || []), f.id]);
    }
    for (const ids of groups.values()){
      const e = p.done[ids[0]], id = e.read ? ids.at(-1) : ids[0], item = s.keys[id];
      const old = !e.s && ids.every(x => known(x) === e.read);  // from before this exchange, and nothing new
      jobs.push({t:e.t, to:ids.map(x => ["done", x]), s, ev:old ? null : e.n === undefined ? {e:"m", item, read:e.read} : {e:"f", item, n:e.n, sec:e.sec}});
    }
    const at = p.series[s.id];
    // the position left by a finished or marked volume says nothing more
    if (at && !at.by && place.has(at.file)) jobs.push({t:at.t, to:[["series", s.id]], s, position:true, ev:p.done[at.file]?.t === at.t ? null : {e:"p", item:s.keys[at.file], page:at.page, sec:at.sec}});
    for (const [map, ev] of [["states", v => ({e:"s", stato:v})], ["votes", v => ({e:"v", voto:v})], ["favs", v => ({e:"l", fav:!!v})]]){
      const e = p[map]?.[s.id];
      if (!e || e.by) continue;
      // one event speaks for the whole card, whatever files are known here; what was read afterwards has its own
      const all = e.act ? s.files.filter(f => p.done[f.id]?.act && p.done[f.id].t === e.t).map(f => ["done", f.id]) : [];
      jobs.push({t:e.t, to:[[map, s.id], ...all], s, ev:e.act ? {e:e.act} : ev(e.v)});
    }
    for (const [k, e] of Object.entries(p.marks)) if (!e.by && e.s === s.id && s.keys[e.file]) jobs.push({t:e.t, to:[["marks", k]], s, ev:{e:"b", item:s.keys[e.file], page:e.page, text:e.text}});
  }
  jobs.sort((x, y) => x.t-y.t || !!x.position-!!y.position);
  for (const {t, to, s, position, ev} of jobs){
    const tag = ev ? push(b, {t:Math.round(t/1000), id:s.id, ...ev}, profile) : position ? {by:b.device, i:b.last} : {by:b.device, i:0};
    // one ms later, so that the entry wins over its copies without the tag
    for (const [map, k] of to) p[map][k] = {...p[map][k], ...tag, t:t+1};
  }
  return jobs.length > 0;
}

/** Forget what Splash has confirmed. */
export function prune(b, acks){ b.events = b.events.filter(e => e.i > (acks[b.device] || 0)); }

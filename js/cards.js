// Cards and reading paths of the Splash desktop app, for those who use it on the same comics folder.
//
// Splash leaves Schede/_telefono/libreria.json in the folder: {v:1, notes:[card], paths:[path]}, plus covers. With it
// a series is a card instead of a folder, and what was read on the PC counts as read here. What is read here
// goes back through outbox.js.
// In a folder shared by somebody else the cards count, their reading does not: see anonymous().

const CLOSED = ["letto", "abbandonato"];
const num = x => { const v = parseFloat(x); return isNaN(v) ? 0 : v; };
const manga = n => n.tipo === "manga";
const order = new Intl.Collator("it", {numeric:true, sensitivity:"base"});

/** The same data without any trace of who read what. */
export const anonymous = snap => ({...snap, ricevuti:{}, notes:snap.notes.map(n => ({...n, stato:n.stato === "da-procurare" ? n.stato : "da-leggere", letto_fino_a:0, letto_vol:0, posizione:"", voto:null, visto:0}))});

/** What was read of a card, by the rules of the desktop app: {done: [bool per item], next: key or null, page}. */
export function readState(n){
  const pos = String(n.posizione || ""), cut = pos.lastIndexOf("#"), at = cut < 0 ? pos : pos.slice(0, cut), page = cut < 0 ? 0 : num(pos.slice(cut+1));
  if (n.stato === "letto" && !at) return {done:n.items.map(() => true), next:null, page:0};
  const ch = num(n.letto_fino_a), vol = num(n.letto_vol), here = at && n.items.some(i => i.key === at);
  let done, next = null;
  if (manga(n)){
    done = n.items.map(i => i.kind === "chapter" ? i.num <= ch : i.kind === "volume" ? i.num <= vol : false);
    if (here) next = at;
    else {
      const open = k => n.items.filter((i, j) => i.kind === k && !done[j]), c = open("chapter"), v = open("volume"), o = open("other");
      if (v.length && (!c.length || c[0].num > Math.trunc(ch)+1)) next = v[0].key;
      else if (c.length) next = c[0].key;
      else if (o.length && !ch && !vol) next = o[0].key;
    }
  } else {
    done = n.items.map((i, j) => j < Math.trunc(ch));
    next = here ? at : n.items[Math.trunc(ch)]?.key ?? null;
  }
  return {done, next, page:here ? page : 0};
}

/** Series made of cards, then the folders no card speaks of; `base` is the progress made on the PC. */
export function fromCards(snap, folders, covers){
  const byPath = new Map(folders.flatMap(s => s.files.map(f => [f.path, f]))), used = new Set(), series = [], base = {done:new Set(), series:{}, acks:snap.ricevuti || {}};
  let missing = 0;
  for (const n of [...snap.notes].sort((a, b) => order.compare(a.gruppo || a.titolo || a.nome, b.gruppo || b.titolo || b.nome) || num(a.ordine)-num(b.ordine))){
    const r = readState(n), files = [], idOf = {}, keys = {};
    n.items.forEach((i, j) => {
      const f = byPath.get(i.key.normalize("NFC"));
      if (!f){ missing += i.fmt === "cbz"; return; }
      files.push(f); used.add(f.id); idOf[i.key] = f.id; keys[f.id] = i.key;
      if (r.done[j]) base.done.add(f.id);
    });
    const image = covers.get(n.cover);
    series.push({id:n.id, name:n.titolo || n.nome, group:n.gruppo || "", rtl:n.verso ? n.verso === "rtl" : manga(n),
      note:n, files, keys, other:n.items.length-files.length, cover:image && {...image, image:true}});
    // no known file: left out, and the first unread volume comes next
    if (r.next === null || idOf[r.next]) base.series[n.id] = {t:(n.visto || 0)*1000, file:r.next && idOf[r.next], page:r.page, started:!!n.posizione || r.done.some(Boolean)};
  }
  for (const s of folders){
    const files = s.files.filter(f => !used.has(f.id));
    if (files.length) series.push({...s, files, group:s.group || "Altre cartelle"});
  }
  return {series, base, missing};
}

/** State of a series, as the desktop app names it, from its progress here. */
export function stateOf(s, t){
  const was = s.note?.stato;
  if (was && !t.touched) return was;
  if (!s.files.length || ["abbandonato", "in-pausa"].includes(was)) return was || "da-leggere";
  if (t.next) return t.started ? "in-lettura" : "da-leggere";
  return was === "in-pari" || s.note?.in_corso || num(s.note?.n_mancanti) > 0 ? "in-pari" : s.other && was !== "letto" ? was : "letto";
}

/** Paths with the state of every step; `status(series)` is the progress here, `find(id)` the series of a card. */
export function pathStates(snap, find, status){
  const state = s => {
    const here = find(s.note_id);
    if (!here) return "non-in-libreria";
    const t = status(here);
    // a step can be just the first part of a volume; the page is 0-based, minus one for spreads
    return s.fine && t.page+2 >= +s.fine ? "letto" : stateOf(here, t);
  };
  return snap.paths.map(p => {
    const steps = p.passi.map(s => ({...s, stato:state(s)})), by = new Map(steps.filter(s => s.id).map(s => [s.id, s.stato]));
    const open = steps.filter(s => !CLOSED.includes(s.stato)), main = steps.filter(s => !s.facoltativo);
    const nexts = p.corsie.length ? open.filter(s => s.dopo.every(d => CLOSED.includes(by.get(d) ?? "letto"))) : open.slice(0, 1);
    return {...p, passi:steps, nexts:nexts.map(s => s.i), done:main.filter(s => s.stato === "letto").length, tot:main.length};
  });
}

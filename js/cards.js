// Cards and reading paths of the Splash desktop app, for those who use it on the same comics folder.
//
// Splash leaves Schede/_telefono/libreria.json in the folder: {v:1, notes:[card], paths:[path]}, plus covers. With it
// a series is a card instead of a folder, and what was read on the PC counts as read here. What is read here
// goes back through outbox.js.
// In a folder shared by somebody else the cards count, their reading does not: see anonymous().
import "./logic.js";

const CLOSED = ["letto", "abbandonato"];
const num = x => { const v = parseFloat(x); return isNaN(v) ? 0 : v; };
const manga = n => n.tipo === "manga";
/* Page reached in the next volume. */
function pageOf(n){ const pos = String(n.posizione || ""), cut = pos.lastIndexOf("#"); return cut > 0 && pos.slice(0, cut) === n.next ? num(pos.slice(cut+1)) : 0; }
const order = new Intl.Collator("it", {numeric:true, sensitivity:"base"});

/** The same data without any trace of who read what. */
export const anonymous = snap => ({...snap, ricevuti:{}, stati:{}, statistiche:{}, profili:[], notes:snap.notes.map(n => ({...n, stato:n.stato === "da-procurare" ? n.stato : "da-leggere", letto_fino_a:0, letto_vol:0, posizione:"", voto:null, preferito:false, segnalibri:[], visto:0}))});

/** The data as a profile of the desktop app sees them, with what other devices have read and the PC does not know yet:
    `boxes` are the queues of all devices, this one included. */
export function current(snap, boxes, profile){
  const notes = globalThis.Logic.build(snap, {device:"", events:[]}, boxes, profile), ricevuti = {...snap.ricevuti};
  for (const {device, events} of boxes) ricevuti[device] = Math.max(ricevuti[device] || 0, ...events.map(e => e.i));
  return {...snap, notes:[...notes.values()], ricevuti};
}

/** Series made of the cards of current(), then the folders no card speaks of; `base` is the progress made on the PC. */
export function fromCards(snap, folders, covers){
  const byPath = new Map(folders.flatMap(s => s.files.map(f => [f.path, f]))), used = new Set(), series = [], base = {done:new Set(), series:{}, acks:snap.ricevuti || {}};
  let missing = 0;
  for (const n of [...snap.notes].sort((a, b) => order.compare(a.gruppo || a.titolo || a.nome, b.gruppo || b.titolo || b.nome) || num(a.ordine)-num(b.ordine))){
    const files = [], idOf = {}, keys = {};
    n.items.forEach((i, j) => {
      const f = byPath.get(i.key.normalize("NFC"));
      if (!f){ missing += i.fmt === "cbz"; return; }
      files.push(f); used.add(f.id); idOf[i.key] = f.id; keys[f.id] = i.key;
      if (n.marked[j].done) base.done.add(f.id);
    });
    const image = covers.get(n.cover);
    series.push({id:n.id, name:n.titolo || n.nome, group:n.gruppo || "", rtl:n.verso ? n.verso === "rtl" : manga(n),
      note:n, files, keys, other:n.items.length-files.length, cover:image && {...image, image:true}});
    // no known file: left out, and the first unread volume comes next
    if (n.next === null || idOf[n.next]) base.series[n.id] = {t:(n.visto || 0)*1000, file:n.next && idOf[n.next], page:pageOf(n), started:!!n.posizione || n.done > 0};
  }
  for (const s of folders){
    const files = s.files.filter(f => !used.has(f.id));
    if (files.length) series.push({...s, files, group:s.group || "Altre cartelle"});
  }
  return {series, base, missing};
}

/** State of a series, as the desktop app names it, from its progress here. */
export function stateOf(s, t){
  const own = t.state, was = own ? own.v : s.note?.stato;
  if (was && (own ? own.t >= t.t : !t.touched)) return was;  // nothing read after that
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

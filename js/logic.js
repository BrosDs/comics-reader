"use strict";
/* Reading rules shared by the reader for Android and the web reader: this file is the same in both.
   Reading state = the snapshot written by the PC (libreria.json) plus the events it has not confirmed yet, of this
   device and of the others. The rules are those of the desktop app (mark_items, finish_item, mark_item,
   recompute_stato in server.py; receive in phone.py); tools/check_logic.py of the Android app compares the two. */
const Logic = (() => {
  const DONE = ["letto", "abbandonato"], OWNER = "principale";
  const PERSONAL = ["stato", "letto_fino_a", "letto_vol", "posizione", "verso", "voto", "visto"];
  const num = x => { const v = parseFloat(x); return isNaN(v) ? 0 : v; };
  const manga = n => n.tipo === "manga";

  /* Items with "done", and the key of the next one to read. */
  function mark(n){
    const pos = String(n.posizione || ""), cut = pos.lastIndexOf("#"), at = cut < 0 ? pos : pos.slice(0, cut);
    if (n.stato === "letto" && !at) return {items:n.items.map(i => ({...i, done:true})), next:null};
    const ch = num(n.letto_fino_a), vol = num(n.letto_vol);
    let next = null, items;
    if (manga(n)){
      items = n.items.map(i => ({...i, done: i.kind === "chapter" ? i.num <= ch : i.kind === "volume" ? i.num <= vol : false}));
      if (at && items.some(i => i.key === at)) next = at;
      else {
        const open = k => items.filter(i => i.kind === k && !i.done), c = open("chapter"), v = open("volume"), o = open("other");
        if (v.length && (!c.length || c[0].num > Math.trunc(ch)+1)) next = v[0].key;
        else if (c.length) next = c[0].key;
        else if (o.length && !ch && !vol) next = o[0].key;
      }
    } else {
      const k = Math.trunc(ch);
      items = n.items.map((i, j) => ({...i, done: j < k}));
      next = at && items.some(i => i.key === at) ? at : (items[k]?.key ?? null);
    }
    return {items, next};
  }

  function restate(n){
    if (["in-pausa", "abbandonato"].includes(n.stato)) return;
    const {items, next} = mark(n);
    if (!items.length) return;
    if (!(items.some(i => i.done) || num(n.letto_fino_a) > 0 || num(n.letto_vol) > 0)) n.stato = "da-leggere";
    else if (next) n.stato = "in-lettura";
    else n.stato = manga(n) && (n.in_corso || num(n.n_mancanti) > 0) ? "in-pari" : "letto";
  }

  /* Apply one event to a card, in place; `newer` tells that the card was read on the PC after the event. */
  function apply(n, ev, newer = false){
    const pos = String(n.posizione || "");
    if (newer && ev.e !== "f") return;  // only a finished volume still counts
    step(n, ev);
    if (newer && pos && !pos.startsWith(ev.item+"#")) n.posizione = pos;
  }
  function step(n, ev){
    const j = n.items.findIndex(i => i.key === ev.item), it = n.items[j];
    if (ev.e === "p"){
      n.posizione = `${ev.item}#${ev.page}`;
      if (n.stato === "da-leggere") n.stato = "in-lettura";
      return;
    }
    if (!it) return;
    if (ev.e === "f"){
      n.posizione = "";
      if (!manga(n)) n.letto_fino_a = Math.max(num(n.letto_fino_a), j+1);
      else if (it.kind === "chapter") n.letto_fino_a = Math.max(num(n.letto_fino_a), it.num);
      else if (it.kind === "volume"){
        n.letto_vol = Math.max(num(n.letto_vol), it.num);
        if (it.last) n.letto_fino_a = Math.max(num(n.letto_fino_a), it.last);
      }
    } else if (ev.e === "m"){
      n.posizione = "";
      if (["letto", "in-pari"].includes(n.stato)) n.stato = "in-lettura";
      if (!manga(n)) n.letto_fino_a = ev.read ? j+1 : j;
      else if (it.kind === "chapter"){
        const vols = n.items.filter(i => i.kind === "volume" && i.last);
        if (ev.read){
          n.letto_fino_a = it.num;
          const v = vols.filter(i => i.last <= it.num).map(i => i.num);
          if (v.length) n.letto_vol = Math.max(num(n.letto_vol), ...v);
        } else {
          const prev = n.items.filter(i => i.kind === "chapter" && i.num < it.num).map(i => i.num);
          n.letto_fino_a = prev.length ? Math.max(...prev) : Math.max(0, it.num-1);
          const v = vols.filter(i => i.last >= it.num).map(i => i.num);
          if (v.length) n.letto_vol = Math.min(num(n.letto_vol), Math.min(...v)-1) || null;
        }
      } else if (it.kind === "volume"){
        n.letto_vol = ev.read ? it.num : (it.num-1 || null);
        if (it.last) n.letto_fino_a = ev.read ? it.last : Math.min(num(n.letto_fino_a), it.first-1);
      }
    }
    restate(n);
  }

  const mine = (ev, profile) => (ev.pf || OWNER) === (profile || OWNER);
  /* Events the PC has not confirmed, of all devices ([{device, events}]), oldest first. */
  function pending(snap, boxes, profile){
    const out = [];
    for (const {device, events} of boxes){
      const seen = (snap.ricevuti || {})[device] || 0;
      let t = 0;
      for (const ev of [...events].sort((a, b) => a.i-b.i)){
        t = Math.max(t, ev.t);  // a clock set back must not change the order inside a device
        if (ev.i > seen && mine(ev, profile)) out.push({t, device, ev});
      }
    }
    return out.sort((a, b) => a.t-b.t || (a.device < b.device ? -1 : a.device > b.device ? 1 : a.ev.i-b.ev.i)).map(x => x.ev);
  }
  /* Cards by id as a profile sees them, with the unconfirmed events applied and the derived fields filled in.
     `state` is the queue of this device, `others` those of the other devices. */
  function build(snap, state, others = [], profile = OWNER){
    const states = profile === OWNER ? null : (snap.stati || {})[profile] || {}, notes = new Map();
    for (const n of snap.notes){
      const c = {...n};
      if (states){ for (const k of PERSONAL) delete c[k]; Object.assign(c, {stato:n.items.length ? "da-leggere" : "da-procurare"}, states[n.id]); }
      notes.set(n.id, c);
    }
    const last = new Map([...notes.values()].map(n => [n.id, n.visto || 0]));
    for (const ev of pending(snap, [state, ...others.filter(o => o.device !== state.device)], profile)){
      const n = notes.get(ev.id);
      if (!n) continue;
      apply(n, ev, last.get(ev.id) > ev.t);
      n.visto = Math.max(n.visto || 0, ev.t);
    }
    for (const n of notes.values()) refresh(n);
    return notes;
  }
  function refresh(n){
    const m = mark(n);
    n.marked = m.items; n.next = m.next; n.done = m.items.filter(i => i.done).length;
  }

  /* Record an event (with `pf`, the profile, unless it is the owner); page moves on the same file replace each other under a new number. */
  function record(state, ev){
    const last = state.events[state.events.length-1];
    if (ev.e === "p" && last && last.e === "p" && last.item === ev.item && last.id === ev.id && last.pf === ev.pf) state.events.pop();
    ev = {i:++state.last, t:Math.round(Date.now()/1000), ...ev};
    state.events.push(ev);
    return ev;
  }
  /* Forget what the PC has confirmed. */
  function prune(state, snap){
    const seen = (snap.ricevuti || {})[state.device] || 0;
    state.events = state.events.filter(e => e.i > seen);
  }

  /* Paths with the state of every step and the steps to read next. */
  function paths(snap, notes){
    return snap.paths.map(p => {
      const steps = p.passi.map(s => {
        const n = notes.get(s.note_id);
        let stato = n ? n.stato || "da-leggere" : "non-in-libreria";
        // a step can be just the first part of a volume; the page is 0-based, minus one for spreads
        const at = n && String(n.posizione || "").split("#").pop();
        if (n && s.fine && !DONE.includes(stato) && /^\d+$/.test(at) && +at+2 >= +s.fine) stato = "letto";
        return {...s, stato};
      });
      const state = new Map(steps.filter(s => s.id).map(s => [s.id, s.stato])), open = s => !DONE.includes(s.stato);
      const nexts = p.corsie.length ? steps.filter(s => open(s) && s.dopo.every(d => DONE.includes(state.get(d) ?? "letto")))
                                    : steps.filter(open).slice(0, 1);
      const main = steps.filter(s => !s.facoltativo);
      return {...p, passi:steps, nexts:nexts.map(s => s.i), done:main.filter(s => s.stato === "letto").length, tot:main.length};
    });
  }
  return {build, refresh, apply, record, prune, paths, manga};
})();
globalThis.Logic = Logic;  // the web reader imports this file as a module
if (typeof module !== "undefined") module.exports = Logic;

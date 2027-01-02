"use strict";
/* Reading rules shared by the reader for Android and the web reader: this file is the same in both.
   Reading state = the snapshot written by the PC (libreria.json) plus the events it has not confirmed yet, of this
   device and of the others. The rules are those of the desktop app (mark_items, finish_item, mark_item,
   reset_reading, complete_reading, recompute_stato, news_of, stats in server.py; receive in phone.py); tools/check_logic.py of the Android app compares the two. */
const Logic = (() => {
  const DONE = ["letto", "abbandonato"], OWNER = "principale";
  const PERSONAL = ["stato", "letto_fino_a", "letto_vol", "posizione", "verso", "voto", "preferito", "visto", "segnalibri"];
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

  /* Text of a bookmark as the PC keeps it. */
  const tidy = text => [...String(text ?? "").replace(/\s+/g, " ").trim()].slice(0, 300).join("");  // characters
  function note(n, ev){
    if (ev.e === "v") n.voto = ev.voto || null;
    else if (ev.e === "l") n.preferito = !!ev.fav;
    else if (ev.e === "s"){ n.stato = ev.stato; if (ev.stato === "letto") n.posizione = ""; }
    else {
      const place = b => n.items.findIndex(i => i.key === b.key), l = (n.segnalibri || []).filter(b => b.key !== ev.item || b.page !== ev.page);
      if (ev.text !== null) l.push({key:ev.item, page:ev.page, text:tidy(ev.text)});
      n.segnalibri = l.sort((a, b) => place(a)-place(b) || a.page-b.page);  // a new list: cards share theirs with the snapshot
    }
  }

  /* Reading started over, or every file read. */
  function whole(n, all){
    const nums = k => n.items.filter(i => i.kind === k).map(i => i.num || 0);
    n.posizione = "";
    if (!all){
      n.letto_fino_a = 0; n.letto_vol = null;
      if (["letto", "in-pari"].includes(n.stato)) n.stato = "in-lettura";
      return restate(n);
    }
    if (!n.items.length) return;
    if (manga(n)){
      n.letto_fino_a = Math.max(num(n.letto_fino_a), ...nums("chapter"), ...n.items.filter(i => i.kind === "volume").map(i => i.last || 0));
      if (nums("volume").length) n.letto_vol = Math.max(num(n.letto_vol), ...nums("volume"));
    } else n.letto_fino_a = n.items.length;
    restate(n);
    if (mark(n).next || !["letto", "in-pari"].includes(n.stato)) n.stato = "letto";  // files without a number, or a series on hold
  }

  /* Apply one event to a card, in place; `newer` tells that the card was read on the PC after the event. */
  function apply(n, ev, newer = false){
    const pos = String(n.posizione || "");
    if (ev.e === "v" || ev.e === "b" || ev.e === "l") return note(n, ev);
    if (newer && ev.e !== "f") return;  // only a finished volume still counts
    if (ev.e === "s") return note(n, ev);
    if (ev.e === "r" || ev.e === "c") return whole(n, ev.e === "c");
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

  /* Votes, states and bookmarks are not reading. */
  const reads = ev => "pfmrc".includes(ev.e);
  const mine = (ev, profile) => (ev.pf || OWNER) === (profile || OWNER);
  /* Events the PC has not confirmed, of all devices ([{device, events}]), oldest first. */
  function pending(snap, boxes, profile){
    const out = [];
    for (const {device, events} of boxes){
      const seen = (snap.ricevuti || {})[device] || 0;
      let t = 0;
      for (const ev of [...events].sort((a, b) => a.i-b.i)){
        t = Math.max(t, ev.t);  // a clock set back must not change the order inside a device
        if (ev.i > seen && mine(ev, profile)) out.push({t, device, ev:{...ev, sec:(ev.tempo || []).reduce((s, [i, x]) => i > seen ? s+x : s, 0)}});
      }
    }
    return out.sort((a, b) => a.t-b.t || (a.device < b.device ? -1 : a.device > b.device ? 1 : a.ev.i-b.ev.i)).map(x => x.ev);
  }
  /* Cards by id as a profile sees them, with the unconfirmed events applied and the derived fields filled in.
     `state` is the queue of this device, `others` those of the other devices; `log`, a list, receives what the
     events add to the statistics. */
  function build(snap, state, others = [], profile = OWNER, log = null){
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
      if (log) gain(log, n, ev);
      apply(n, ev, last.get(ev.id) > ev.t);
      if (reads(ev)) n.visto = Math.max(n.visto || 0, ev.t);
    }
    for (const n of notes.values()) refresh(n);
    return notes;
  }
  function refresh(n){
    const m = mark(n);
    n.marked = m.items; n.next = m.next; n.done = m.items.filter(i => i.done).length;
  }

  const PARTS = 60;  // pieces of time in one event
  /* --- Statistics --- */
  const MOST = 400;  // pages, at most, from one event: a jump to the end of a long volume is not reading
  /* What an event adds, given the card before it. */
  function gain(log, n, ev){
    const pos = String(n.posizione || ""), seen = pos.startsWith(ev.item+"#") ? +pos.slice(ev.item.length+1)+1 || 0 : 0, e = {t:ev.t, id:ev.id, item:ev.item, sec:ev.sec};
    if (ev.e === "p"){
      const d = ev.page+1-seen, pages = d > 0 && d <= MOST ? d : 0;
      if (pages || ev.sec) log.push({...e, pages, files:0});
    } else if (ev.e === "f" && n.items.some(i => i.key === ev.item)) log.push({...e, n:ev.n || 0, pages:Math.min(Math.max(0, (ev.n || 0)-seen), MOST), files:1});
  }
  const DAYS = 30, SHOWN = 40, SESSION = 600;  // days in the chart, finished files listed, s between events of one session
  const dayOf = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  /* `base` is {giorni:{day:[pages, files, minutes]}, finiti:[newest first], dal, ultimo}, `log` what came after. */
  function tally(base, log, now = Date.now()){
    const days = new Map(Object.entries(base.giorni || {}).map(([d, v]) => [d, [...v]])), back = i => { const d = new Date(now); d.setHours(12); d.setDate(d.getDate()-i); return dayOf(d); };
    let prev = base.ultimo || 0;
    for (const e of [...log].sort((a, b) => a.t-b.t)){
      const k = dayOf(new Date(e.t*1000)), d = days.get(k) || [0, 0, 0], gap = e.t-prev;
      d[0] += e.pages; d[1] += e.files; d[2] += e.sec ? e.sec/60 : prev && gap > 0 && gap <= SESSION ? gap/60 : 0;
      days.set(k, d); prev = e.t;
    }
    const list = Array.from({length:DAYS}, (_, i) => { const date = back(DAYS-1-i), [pages, files, min] = days.get(date) || [0, 0, 0]; return {date, pages, files, min}; });
    const sum = (l, k) => l.reduce((s, d) => s+d[k], 0), week = list.slice(-7), read = i => days.get(back(i))?.[0] > 0;
    let streak = 0;
    for (let i = read(0) ? 0 : 1; read(i); i++) streak++;
    const since = Math.min(base.dal || Infinity, ...log.map(e => e.t));
    return {days:list, week_pages:sum(week, "pages"), week_min:Math.round(sum(week, "min")), month_files:sum(list, "files"), streak, rate:Math.round(sum(list, "pages")/DAYS*10)/10,
      total_pages:[...days.values()].reduce((s, d) => s+d[0], 0), since:since === Infinity ? null : since,
      history:[...log.filter(e => e.files), ...(base.finiti || [])].sort((a, b) => b.t-a.t).slice(0, SHOWN)};
  }
  const TYPICAL = {volume:190, chapter:20, other:30};  // pages of a file, when the PC does not know
  const RANK = ["in-lettura", "in-pari", "da-leggere"];
  /* Pages and days left in the series under way, at a rate of pages a day. */
  function estimates(cards, rate){
    return cards.filter(n => RANK.includes(n.stato)).map(n => {
      const left = n.marked.filter(i => !i.done), pages = Math.round(left.reduce((s, i) => s+(n.pagine || TYPICAL[i.kind] || TYPICAL.other), 0));
      return {id:n.id, stato:n.stato, files:left.length, pages, days:rate ? pages/rate : null};
    }).filter(e => e.files).sort((a, b) => RANK.indexOf(a.stato)-RANK.indexOf(b.stato) || a.pages-b.pages).slice(0, 12);
  }
  /* Statistics of a profile, as those of the desktop app. */
  function stats(snap, state, others = [], profile = OWNER, now = Date.now()){
    const log = [], notes = build(snap, state, others, profile, log), out = tally((snap.statistiche || {})[profile] || {}, log, now);
    return {...out, estimates:estimates([...notes.values()], out.rate)};
  }
  /* Seconds of reading: tick() at every page, stop() when the reader goes away, take() what was not taken yet. */
  function clock(){
    let last = 0, sum = 0;
    const tick = (now = Date.now()) => { const gap = (now-last)/1000; if (last && gap > 0 && gap <= SESSION) sum += gap; last = now; };
    return {tick, stop(now){ tick(now); last = 0; }, take(){ const s = Math.round(sum); sum = Math.max(0, sum-s); return s; }, held:() => Math.round(sum)};
  }

  /* --- News and downloads --- */
  const NEW_DAYS = 14;  // a file is new for this long
  /* {n: unread files just arrived, t: the latest, usciti: chapters to get}, or null. */
  function news(n, now = Date.now()){
    if (["in-pausa", "abbandonato"].includes(n.stato)) return null;
    const start = now/1000-NEW_DAYS*86400, times = n.marked.filter(i => !i.done && i.nuovo > start).map(i => i.nuovo);
    return times.length || n.usciti ? {n:times.length, t:Math.max(0, ...times), usciti:n.usciti || ""} : null;
  }
  /* Files to keep ready: the next `each` of every series under way, the last read first, within `bytes`. `has(key)`
     tells those that are here anyway, `skip` those the user does not want. */
  function ahead(cards, {each, bytes, has = () => false, skip = []}){
    const rows = cards.filter(n => n.next && ["in-lettura", "in-pari"].includes(n.stato)).sort((a, b) => (b.visto || 0)-(a.visto || 0))
      .map(n => n.marked.slice(n.marked.findIndex(i => i.key === n.next)).filter(i => !i.done || i.key === n.next).slice(0, each));
    const out = [], full = new Set();
    let left = bytes;
    for (let k = 0; k < each; k++) rows.forEach((l, r) => {
      const i = l[k];
      if (!i || full.has(r) || i.fmt === "pc" || has(i.key) || skip.includes(i.key) || out.includes(i.key)) return;
      if (i.size > left) return full.add(r);  // the ones after it are of no use without it
      left -= i.size; out.push(i.key);
    });
    return out;
  }

  /* Record an event (with `pf`, the profile, unless it is the owner); page moves on the same file,
     votes and states of the same card replace each other under a new number. `sec`, the seconds of reading, are kept
     apart for every number: the PC may have received some already. */
  function record(state, ev){
    const last = state.events[state.events.length-1];
    const again = last && "psvl".includes(ev.e) && last.e === ev.e && last.item === ev.item && last.id === ev.id && last.pf === ev.pf && !(last.tempo?.length > PARTS);
    if (again) state.events.pop();
    const {sec, ...rest} = ev, i = ++state.last, tempo = [...(again && last.tempo || []), ...(sec > 0 ? [[i, sec]] : [])];
    ev = {i, t:Math.round(Date.now()/1000), ...rest, ...(tempo.length ? {tempo} : {})};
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
  return {build, refresh, apply, record, prune, paths, manga, reads, tidy, stats, tally, estimates, clock, news, ahead, dayOf, NEW_DAYS};
})();
globalThis.Logic = Logic;  // the web reader imports this file as a module
if (typeof module !== "undefined") module.exports = Logic;

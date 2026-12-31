"use strict";
/* The atlas of the publishing eras, the pages of characters and authors, the recaps and the context menu, shared by the
   desktop app, the reader for Android and the web reader: this file is the same in all three, and so is guide.css.
   It knows nothing of the page around it. The host passes a context:
     atlases   [{nome, famiglie:[{id, nome, tinta}], ere:[{id, nome, dal, al, ..., opere:[work]}]}], resolved by the PC (resolve_atlas in server.py)
     paths     paths with the state of their steps
     cards     [{id, title, stato, anni, autori, personaggi, editore, tipo, files, ready, visto}], `ready` when there is something to open
     cover(id or null, title), pill(state)   HTML
     canAdd    whether a missing work can become a card here
     query     text of the search
   and puts data-g attributes in the page; a click on one goes to act(), which answers with what the host has to do. */
const Guide = (() => {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const read = (k, d) => { try{ return JSON.parse(localStorage.getItem(k)) ?? d; }catch{ return d; } };
  const V = typeof localStorage === "undefined" ? {} : {mode:"ere", ...read("guide", {})};  // {mode: ere | personaggi | autori, era, who}
  const keep = () => localStorage.setItem("guide", JSON.stringify(V));
  const MODES = [["ere", "Epoche"], ["personaggi", "Personaggi"], ["autori", "Autori"]];
  const list = s => String(s || "").split(",").map(x => x.trim()).filter(Boolean);
  const order = new Intl.Collator("it", {numeric:true, sensitivity:"base"});

  /* --- Data --- */
  /** First and last year of "2001–2004", "1973" or "2023–" (still running: null); nothing without a year. */
  function years(text){
    const m = /^\s*(\d{4})\s*(?:([–-])\s*(\d{4})?)?\s*$/.exec(text || "");
    return m ? [+m[1], m[3] ? +m[3] : m[2] ? null : +m[1]] : null;
  }
  const HAVE = ["in-lettura", "in-pari", "in-pausa", "letto"];
  /** Works of the atlases joined with the cards, then the cards of no atlas. */
  function works(ctx){
    const card = new Map(ctx.cards.map(c => [c.id, c])), out = [], used = new Set();
    ctx.atlases.forEach((a, ai) => a.ere.forEach((e, ei) => e.opere.forEach((w, wi) => {
      const c = card.get(w.note_id);
      if (c) used.add(c.id);
      out.push({...w, key:`${ai}:${ei}:${wi}`, atlas:ai, era:ei, card:c, stato:c ? c.stato || "da-leggere" : "non-in-libreria", span:years(w.anni),
        autori:list(w.autori), personaggi:list(w.personaggi), have:!!c && (c.files > 0 || HAVE.includes(c.stato))});
    })));
    for (const c of ctx.cards) if (!used.has(c.id) && (c.autori || c.personaggi))
      out.push({titolo:c.title, key:`c:${c.id}`, card:c, note_id:c.id, stato:c.stato, anni:c.anni, span:years(c.anni), autori:list(c.autori), personaggi:list(c.personaggi), have:c.files > 0 || HAVE.includes(c.stato)});
    return out;
  }
  const byYear = (a, b) => (a.span?.[0] ?? 9999)-(b.span?.[0] ?? 9999) || (a.span?.[1] ?? 9999)-(b.span?.[1] ?? 9999) || order.compare(a.titolo, b.titolo);
  /** The work being read, or the last one read: where the reader is. */
  function here(all){
    const l = all.filter(w => w.card && w.era !== undefined && (w.card.visto || w.stato === "in-lettura")), going = l.filter(w => w.stato === "in-lettura");
    return (going.length ? going : l).sort((a, b) => (b.card.visto || 0)-(a.card.visto || 0))[0];
  }
  const eraYears = e => `${e.dal}–${e.al ?? "oggi"}`;
  function coverage(l){
    const main = l.filter(w => w.fondamentale);
    return {tot:main.length, have:main.filter(w => w.have).length, read:main.filter(w => w.stato === "letto").length};
  }
  /** Eras a card belongs to, as [{key, nome}]. */
  function erasOf(ctx, id){
    return ctx.atlases.flatMap((a, ai) => a.ere.flatMap((e, ei) => e.opere.some(w => w.note_id === id) ? [{key:`${ai}:${ei}`, nome:e.nome}] : []));
  }

  /* --- Pieces of the page --- */
  const link = (act, html, cls = "", more = "") => `<button class="${cls}" data-g="${esc(act)}" ${more}>${html}</button>`;
  const names = (kind, l) => l.map(n => link(`who:${kind}:${n}`, esc(n), "g-name")).join(", ");
  function tile(ctx, w, extra = ""){
    const acts = (w.card?.ready && w.stato !== "letto" ? link(`read:${w.card.id}`, "▶ Leggi", "g-b pri") : "") + (!w.card && ctx.canAdd ? link(`add:${w.key}`, "＋ Da procurare", "g-b") : "");
    return `<div class="g-w ${w.have ? "" : "g-miss"}" data-s="${esc(w.stato)}" data-k="${esc(w.key)}" ${w.card ? `data-g="${esc(`open:${w.card.id}`)}" role="button" tabindex="0"` : ""}>${ctx.cover(w.card?.id ?? null, w.titolo)}
      <div class="g-t"><b>${w.fondamentale ? '<i class="g-star" title="Fondamentale">★</i> ' : ""}${esc(w.titolo)}</b><small>${esc([w.anni, w.albi].filter(Boolean).join(" · "))}${extra}</small>${w.nota ? `<p>${esc(w.nota)}</p>` : ""}
      ${w.autori.length ? `<small>${names("autori", w.autori)}</small>` : ""}<div class="g-r">${ctx.pill(w.stato)}${acts}</div></div></div>`;
  }
  const tiles = (ctx, l, extra) => `<div class="g-grid">${l.map(w => tile(ctx, w, extra?.(w))).join("")}</div>`;

  /** The whole page. */
  function view(ctx){
    const all = works(ctx), q = (ctx.query || "").trim().toLowerCase();
    if (!MODES.some(([k]) => k === V.mode) || !ctx.atlases.length && V.mode === "ere") V.mode = ctx.atlases.length ? "ere" : "autori";
    const modes = `<div class="g-modes">${MODES.filter(([k]) => k !== "ere" || ctx.atlases.length).map(([k, l]) => link(`mode:${k}`, l, `g-b ${V.mode === k ? "on" : ""}`)).join("")}</div>`;
    if (q){
      const words = q.split(/\s+/), l = all.filter(w => { const t = [w.titolo, w.anni, ...w.autori, ...w.personaggi].join(" ").toLowerCase(); return words.every(x => t.includes(x)); }).sort(byYear);
      return `<div class="g">${modes}<h4>${l.length} ${l.length === 1 ? "opera" : "opere"}</h4>${tiles(ctx, l, w => eraLink(ctx, w))}</div>`;
    }
    return `<div class="g">${modes}${V.mode === "ere" ? eras(ctx, all) : people(ctx, all, V.mode)}</div>`;
  }
  const eraLink = (ctx, w) => w.era === undefined ? "" : ` · ${link(`era:${w.atlas}:${w.era}`, esc(ctx.atlases[w.atlas].ere[w.era].nome), "g-name")}`;

  function eras(ctx, all){
    const me = here(all), flat = ctx.atlases.flatMap((a, ai) => a.ere.map((e, ei) => ({a, e, key:`${ai}:${ei}`, l:all.filter(w => w.atlas === ai && w.era === ei)})));
    const at = Math.max(0, flat.findIndex(x => x.key === (V.era ?? (me && `${me.atlas}:${me.era}`)))), {a, e, l, key} = flat[at], c = coverage(l);
    const strip = flat.map(x => { const k = coverage(x.l), on = x.key === key, mine = me && x.key === `${me.atlas}:${me.era}`;
      return link(`era:${x.key}`, `<small>${ctx.atlases.length > 1 ? `${esc(x.a.nome)} · ` : ""}${eraYears(x.e)}</small><b>${esc(x.e.nome)}</b><span class="g-bar"><i data-w="${k.tot ? 100*k.have/k.tot : 0}"></i><i class="r" data-w="${k.tot ? 100*k.read/k.tot : 0}"></i></span><small>${mine ? '<em>● sei qui</em>' : `${k.have} su ${k.tot}`}</small>`, `g-era ${on ? "on" : ""}`, on ? 'aria-current="true"' : ""); }).join("");
    const start = l.filter(w => w.ingresso), events = l.filter(w => w.evento).sort(byYear), ids = new Set(l.map(w => w.note_id).filter(Boolean));
    const through = ctx.paths.filter(p => p.passi.some(s => ids.has(s.note_id)));
    const facts = [["Cosa cambia", e.cambia], ["Chi la guida", e.guida], ["Perché conta", e.conta]].filter(([, t]) => t);
    return `<div class="g-strip">${strip}</div>
      <section><h3>${esc(e.nome)} <span>${eraYears(e)}</span></h3>${e.sotto ? `<p class="g-sub">${esc(e.sotto)}</p>` : ""}<p class="g-lead">${esc(e.breve)}</p>
      <dl>${facts.map(([k, t]) => `<div><dt>${k}</dt><dd>${esc(t)}</dd></div>`).join("")}</dl>
      <p class="g-sub">★ Opere fondamentali: ne hai ${c.have} su ${c.tot}, ${c.read === 1 ? "1 letta" : `${c.read} lette`}.${me && `${me.atlas}:${me.era}` === key ? ` <em>● Sei qui: ${esc(me.titolo)}.</em>` : ""}</p>
      ${start.length ? `<h4>Da dove entrare</h4><div class="g-in">${start.map(w => link(`jump:${w.key}`, `${ctx.cover(w.card?.id ?? null, w.titolo)}<span>${esc(w.titolo)}</span>`, w.have ? "" : "g-miss")).join("")}</div>` : ""}
      ${events.length ? `<h4>Eventi cardine</h4><ol class="g-ev">${events.map(w => `<li data-s="${esc(w.stato)}">${link(`jump:${w.key}`, `<small>${esc(w.anni)}</small> ${esc(w.titolo)}`)}</li>`).join("")}</ol>` : ""}
      <h4>In parallelo</h4>${chart(a, e, all, l)}
      ${through.length ? `<h4>Percorsi che passano di qui</h4><div class="g-r">${through.map(p => link(`path:${p.nome}`, esc(p.nome), "g-b")).join("")}</div>` : ""}
      ${[...a.famiglie, {id:"", nome:"Altro in libreria", tinta:215}].map(f => { const x = l.filter(w => (w.famiglia || "") === f.id).sort(byYear); return x.length ? `<h4 data-h="${f.tinta}" class="g-fam">${esc(f.nome)}</h4>${tiles(ctx, x)}` : ""; }).join("")}
      <div class="g-r g-foot">${at ? link(`era:${flat[at-1].key}`, `‹ ${esc(flat[at-1].e.nome)}`, "g-b") : ""}<span></span>${at < flat.length-1 ? link(`era:${flat[at+1].key}`, `${esc(flat[at+1].e.nome)} ›`, "g-b") : ""}</div></section>`;
  }

  /* Works along the years, a band for every family. What began in an earlier era and still goes on is there too, paler. */
  function chart(a, e, all, l){
    const end = e.al ?? Math.max(new Date().getFullYear(), ...l.map(w => w.span?.[1] ?? 0)), mine = new Set(l), ai = l[0]?.atlas;
    const on = all.filter(w => w.atlas === ai && w.span && (mine.has(w) || w.span[0] < e.dal && (w.span[1] ?? end) > e.dal));
    const from = Math.min(e.dal, ...l.map(w => w.span?.[0] ?? e.dal)), to = end+1;
    const bands = [...a.famiglie, {id:"", nome:"Altro in libreria", tinta:215}].map(f => {
      const x = on.filter(w => (w.famiglia || "") === f.id).sort(byYear);
      return x.length ? `<div class="g-band" data-h="${f.tinta}"><div class="g-bn">${esc(f.nome)}</div><div class="g-lane">${x.map(w =>
        link(mine.has(w) ? `jump:${w.key}` : `era:${w.atlas}:${w.era}:${w.key}`, `<span>${esc(w.titolo)}</span>`, `${mine.has(w) ? "" : "old"} ${w.have ? "" : "g-miss"} ${w.evento ? "ev" : ""}`, `data-a="${Math.max(from, w.span[0])}" data-b="${Math.min(to, (w.span[1] ?? end)+1)}" data-s="${esc(w.stato)}" title="${esc(`${w.titolo} (${w.anni})`)}"`)).join("")}</div></div>` : ""; }).join("");
    return `<div class="g-scroll"><div class="g-chart" data-from="${from}" data-to="${to}"><div class="g-axis"></div>${bands}</div></div><p class="g-sub">Pieno: ce l'hai. Vuoto: ti manca. Sbiadito: continua da un'epoca precedente.</p>`;
  }
  const YEAR = 74, LABEL = 6.6, ROW = 30, MIN = 14;  // px: least width of a year, a letter, a row, a bar
  function place(el){
    const from = +el.dataset.from, n = +el.dataset.to-from, w = Math.max(el.parentElement.clientWidth, n*YEAR), k = w/n, axis = el.querySelector(".g-axis"), step = Math.ceil(46/k);
    el.style.width = `${w}px`;
    axis.replaceChildren(...Array.from({length:Math.ceil(n/step)}, (_, i) => { const s = document.createElement("span"); s.textContent = from+i*step; s.style.left = `${i*step*k}px`; return s; }));
    el.querySelectorAll(".g-lane").forEach(lane => {
      const rows = [];
      for (const b of lane.children){
        const x = (b.dataset.a-from)*k, wide = Math.max(MIN, (b.dataset.b-b.dataset.a)*k-3), need = Math.min(230, b.textContent.length*LABEL+18), out = need > wide;
        // a label that does not fit goes past the bar, or before it at the right edge
        const left = out && x+wide+need > w, a = left ? Math.max(0, x-need) : x, z = left || !out ? x+wide : x+wide+need;
        let r = rows.findIndex(l => l.every(([p, q]) => z <= p || a >= q));
        if (r < 0) r = rows.push([])-1;
        rows[r].push([a, z]);
        b.style.left = `${x}px`; b.style.width = `${wide}px`; b.style.top = `${r*ROW}px`;
        b.firstElementChild.style.maxWidth = left ? `${x-a}px` : "";
        b.classList.toggle("out", out); b.classList.toggle("left", left);
      }
      lane.style.height = `${rows.length*ROW}px`;
    });
  }

  /** Years, authors, characters and eras of a card, with links to their pages. */
  function about(ctx, c){
    const l = [["Uscita", esc(c.anni)], ["Autori", names("autori", list(c.autori))], ["Personaggi", names("personaggi", list(c.personaggi))],
      ["Epoca", erasOf(ctx, c.id).map(e => link(`era:${e.key}`, esc(e.nome), "g-name")).join(", ")]].filter(([, x]) => x);
    return l.length ? `<div class="g g-about">${l.map(([k, x]) => `<div><small>${k}</small> ${x}</div>`).join("")}</div>` : "";
  }

  /* --- Characters and authors --- */
  function people(ctx, all, kind){
    const by = new Map();
    for (const w of all) for (const n of w[kind]) by.set(n, [...(by.get(n) || []), w]);
    if (V.who && by.has(V.who)){
      const l = by.get(V.who).sort(byYear), c = {have:l.filter(w => w.have).length, read:l.filter(w => w.stato === "letto").length}, other = kind === "autori" ? "personaggi" : "autori", near = new Map();
      for (const w of l) for (const n of w[other]) near.set(n, (near.get(n) || 0)+1);
      const top = [...near].sort((a, b) => b[1]-a[1] || order.compare(a[0], b[0])).slice(0, 8).map(([n]) => n);
      return `<div class="g-r">${link("who:", "‹ Tutti", "g-b")}</div><section><h3>${esc(V.who)}</h3><p class="g-sub">${l.length} ${l.length === 1 ? "opera" : "opere"} in ordine di uscita · ne hai ${c.have} · ${c.read === 1 ? "1 letta" : `${c.read} lette`}</p>
        ${top.length ? `<p class="g-sub">${kind === "autori" ? "Con" : "Autori"}: ${names(other, top)}</p>` : ""}${tiles(ctx, l, w => eraLink(ctx, w))}</section>`;
    }
    V.who = null;
    const rows = [...by].map(([n, l]) => [n, l.length, l.filter(w => w.have).length]).sort((a, b) => b[2]-a[2] || b[1]-a[1] || order.compare(a[0], b[0]));
    return `<p class="g-sub">Prima chi compare di più tra i fumetti che hai. Il numero è quante opere hai su quante ce ne sono qui.</p><div class="g-people">${rows.map(([n, t, h]) => link(`who:${kind}:${n}`, `${esc(n)} <small>${h}/${t}</small>`, `g-b ${h ? "" : "g-miss"}`)).join("")}</div>`;
  }

  /** What a click asks for: {open|read: card}, {add: work}, {path: name}, {redraw, top} or nothing. */
  function act(value){
    const [what, ...rest] = value.split(":"), arg = rest.join(":");
    if (what === "open" || what === "read") return {[what]:arg};
    if (what === "add"){ const [a, e, w] = rest.map(Number); return {add:{a, e, w}}; }
    if (what === "path") return {path:arg};
    if (what === "jump"){ jump(arg); return null; }
    if (what === "mode"){ V.mode = arg; V.who = null; }
    if (what === "era"){ V.mode = "ere"; V.era = rest.slice(0, 2).join(":"); if (rest.length > 2) setTimeout(jump, 60, rest.slice(2).join(":")); }
    if (what === "who"){ if (arg) V.mode = rest[0]; V.who = rest.slice(1).join(":") || null; }
    keep();
    return {redraw:true, top:what !== "era" || rest.length === 2};
  }
  function jump(key){
    const e = document.querySelector(`.g-w[data-k="${CSS.escape(key)}"]`);
    if (!e) return;
    e.scrollIntoView({block:"center", behavior:"smooth"});
    e.classList.remove("g-flash"); void e.offsetWidth; e.classList.add("g-flash");
  }
  /** Leave the page of a character or author; false when there is nothing to leave. */
  function back(){ if (V.mode === "ere") return false; if (V.who) V.who = null; else V.mode = "ere"; keep(); return true; }

  const seen = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(l => l.forEach(x => { const c = x.target.firstElementChild; if (c && x.target.clientWidth) place(c); }));
  let slid = 0;
  /** After the page is in the document. */
  function bind(root){
    seen.disconnect();
    root.querySelectorAll(".g [data-h]").forEach(e => e.style.setProperty("--h", e.dataset.h));
    root.querySelectorAll(".g-bar [data-w]").forEach(e => { e.style.width = `${e.dataset.w}%`; });
    root.querySelectorAll(".g-scroll").forEach(e => seen.observe(e));
    const strip = root.querySelector(".g-strip"), on = strip?.querySelector(".on");
    if (!on) return;
    strip.scrollLeft = slid;
    if (on.offsetLeft < slid || on.offsetLeft+on.offsetWidth > slid+strip.clientWidth) strip.scrollLeft = on.offsetLeft-(strip.clientWidth-on.offsetWidth)/2;
    slid = strip.scrollLeft; strip.onscroll = () => { slid = strip.scrollLeft; };
  }

  /* --- Where we left off, and what comes next --- */
  const PAUSE = 21;  // days without reading after which a reminder is useful
  /** "5 settimane" since a time in s, or nothing when it is too recent. */
  function pause(t, now = Date.now()){
    const d = t ? Math.floor((now/1000-t)/86400) : 0;
    if (d < PAUSE) return "";
    return d < 60 ? `${Math.floor(d/7)} settimane` : d < 730 ? `${Math.floor(d/30.4)} mesi` : `${Math.floor(d/365)} anni`;
  }
  const CLOSED = ["letto", "abbandonato"], READ = ["letto", "in-pari"];
  /** Unread steps that follow a card, one for every path or branch, as [{percorso, ...step}]; the rule of next_in_paths in server.py. */
  function after(paths, id){
    const out = [];
    for (const p of paths){
      const mine = p.passi.filter(s => s.note_id === id);
      if (!mine.length) continue;
      if (!p.corsie.length){
        const s = p.passi.slice(p.passi.indexOf(mine.at(-1))+1).find(x => !CLOSED.includes(x.stato));
        if (s) out.push({percorso:p.nome, ...s});
        continue;
      }
      const met = new Set(mine), queue = mine.map(s => s.id), found = [];
      while (queue.length){
        const k = queue.pop();
        for (const s of p.passi) if (!met.has(s) && [...s.dopo, ...(s.meglio_dopo || [])].includes(k)){ met.add(s); CLOSED.includes(s.stato) ? queue.push(s.id) : found.push(s); }
      }
      out.push(...found.sort((x, y) => x.i-y.i).map(s => ({percorso:p.nome, ...s})));
    }
    return out;
  }
  /** Recaps already written that this reader may see: of the card itself, up to a file already read, and of the sagas
      before it. `saved` = {serie:{card:[{item, nome, testo}]}, passi:{step title: text}}, `done` tells whether a file of the card is read. */
  function recaps(saved, paths, id, title, done){
    const own = (saved?.serie?.[id] || []).filter(r => done(r.item)).at(-1), out = [], met = new Set();
    if (own) out.push({title, upto:own.nome, text:own.testo, own:true});
    for (const p of paths){
      const me = p.passi.find(s => s.note_id === id && !CLOSED.includes(s.stato)) || p.passi.find(s => s.note_id === id);
      if (!me) continue;
      const by = new Map(p.passi.map(s => [s.id, s])), up = s => [...s.dopo, ...(s.meglio_dopo || [])].map(k => by.get(k)).filter(Boolean), before = new Set(p.corsie.length ? [] : p.passi.slice(0, p.passi.indexOf(me)));
      if (p.corsie.length) for (const queue = up(me); queue.length;){ const s = queue.pop(); if (!before.has(s)){ before.add(s); queue.push(...up(s)); } }
      if (READ.includes(me.stato)) before.add(me);
      for (const s of p.passi) if (before.has(s) && READ.includes(s.stato) && saved?.passi?.[s.titolo] && !met.has(s.titolo)){ met.add(s.titolo); out.push({title:s.titolo, text:saved.passi[s.titolo]}); }
    }
    return out;
  }
  /** A recap as HTML: paragraphs, **bold** and "- " lists. */
  function prose(text){
    const inline = x => esc(x).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
    let out = "", items = [], para = [];
    const flush = () => { if (para.length) out += `<p>${para.map(inline).join(" ")}</p>`; if (items.length) out += `<ul>${items.map(x => `<li>${inline(x)}</li>`).join("")}</ul>`; para = []; items = []; };
    for (const l of text.split("\n")){
      const m = l.match(/^\s*[-*•] +(.*)/);
      if (m){ if (para.length) flush(); items.push(m[1]); }
      else if (!l.trim()) flush();
      else { if (items.length) flush(); para.push(l.trim()); }
    }
    flush();
    return out;
  }

  /* --- Context menu --- */
  let close = null;
  /** Menu at a point of the window; `items` are [label, value, danger]. Resolves to the value, or null when dismissed. */
  function menu(x, y, items){
    close?.();
    const box = document.createElement("div");
    box.className = "g-menu"; box.setAttribute("role", "menu");
    for (const [label, value, danger] of items){ const b = document.createElement("button"); b.textContent = label; b.setAttribute("role", "menuitem"); if (danger) b.className = "danger"; b.onclick = () => close(value); box.append(b); }
    document.body.append(box);
    box.style.left = `${Math.max(8, Math.min(x, innerWidth-box.offsetWidth-8))}px`; box.style.top = `${Math.max(8, Math.min(y, innerHeight-box.offsetHeight-8))}px`;
    box.firstElementChild.focus();
    return new Promise(res => {
      const off = new AbortController(), on = (t, f) => addEventListener(t, f, {capture:true, signal:off.signal});
      close = v => { close = null; off.abort(); box.remove(); res(v ?? null); };
      // a click elsewhere only closes the menu
      on("pointerdown", e => { if (!box.contains(e.target)){ addEventListener("click", s => { s.stopPropagation(); s.preventDefault(); }, {capture:true, once:true, signal:AbortSignal.timeout(500)}); close(); } });
      on("scroll", () => close()); on("resize", () => close());
      on("keydown", e => {
        const l = [...box.children], i = l.indexOf(document.activeElement), d = {ArrowDown:1, ArrowUp:-1}[e.key];
        if (d) l[(i+d+l.length) % l.length].focus(); else if (e.key === "Escape") close(); else return;
        e.preventDefault(); e.stopPropagation();
      });
    });
  }
  return {view, bind, act, back, about, erasOf, years, works, here, coverage, pause, after, recaps, prose, menu};
})();
globalThis.Guide = Guide;  // the web reader imports this file as a module
if (typeof module !== "undefined") module.exports = Guide;

// Screens and navigation. The browser history holds the route {tab, series, file}, so its back gesture works.
import {LoginNeeded, canWrite, configured, finishLogin, login} from "./auth.js";
import * as cards from "./cards.js";
import {cover, watch} from "./covers.js";
import * as drive from "./drive.js";
import {buildLibrary} from "./library.js";
import "./catalog.js";
import "./guide.js";
import * as offline from "./offline.js";
import * as paths from "./paths.js";
import * as picker from "./picker.js";
import * as progress from "./progress.js";
import * as reader from "./reader.js";
import * as statistics from "./statistics.js";
import {S, boxes, changed, device, forget, open, put, setProfile, sync, useAccount} from "./store.js";
import {$, applyStyles, ask, esc, size, toast} from "./ui.js";

const Guide = globalThis.Guide, Catalog = globalThis.Catalog;
const OWNER = "principale";  // id of the owner among the profiles of the desktop app
const FRESH = 60e3;  // ms between two looks at Drive
const STATES = ["in-lettura", "in-pari", "da-leggere", "in-pausa", "da-procurare", "letto", "abbandonato"];
const order = new Intl.Collator("it", {numeric:true, sensitivity:"base"});
let route = {tab:"home"}, query = "", lastLook = 0;
const FILTERS = {editore:"", stato:"", decade:"", autore:"", personaggio:"", disp:"", soloFav:false, sort:localStorage.getItem("csort") || "az", mode:localStorage.getItem("cmode") || "grid"};
const DFILTER = {q:"", onlyUnread:false, desc:false};

const find = id => S.library?.find(s => s.id === id);
const status = s => progress.status(S.progress, s);
const voteOf = s => progress.voteOf(S.progress, s);
const favOf = s => progress.favOf(S.progress, s);
const stateOf = s => cards.stateOf(s, status(s));
const toggleFav = s => { progress.setFav(S.progress, s, !favOf(s)); changed(); render(); };
const normCard = s => {
  const t = status(s), n = s.note || {};
  return {id:s.id, title:s.name, tipo:n.tipo || (s.rtl ? "manga" : "marvel"), editore:n.editore || "", gruppo:s.group || "",
    ordine:n.ordine ?? null, stato:stateOf(s), anni:n.anni || "", autori:n.autori || "", personaggi:n.personaggi || "",
    sinossi:n.sinossi || "", voto:voteOf(s), preferito:favOf(s), progress:percent(s, t)/100, n_items:s.files.length,
    n_done:t.done, ready:left(s, t), has_files:s.files.length > 0, missing:!!(n.mancanti || Number(n.n_mancanti) > 0),
    added_t:n.added_t || 0, visto:Math.round((t.t || 0)/1000), next_item:t.next?.id || null, has_pos:!!t.page};
};
const allCards = () => (S.library || []).map(normCard);
const goCatalog = (patch = {}) => { Object.assign(FILTERS, {editore:"", stato:"", decade:"", autore:"", personaggio:"", disp:"", soloFav:false}, patch); localStorage.setItem("tab", "catalogo"); go({tab:"catalogo"}); };
const pathList = () => S.cards ? cards.pathStates(S.cards.snap, find, status) : [];
const lock = () => document.documentElement.classList.toggle("lock", !!(route.series || route.file));

/* --- Messages and sign-in --- */
function message(text, label, act){
  $("#head").hidden = true;
  $("#app").innerHTML = `<div class="msg"><p>${esc(text)}</p>${label ? `<button class="btn pri">${esc(label)}</button>` : ""}</div>`;
  if (label) $("#app button").onclick = act;
}
const here = () => ({tab:route.tab, series:route.series, file:route.file});
const signIn = () => login(here(), S.account?.email);
const connect = () => login(here(), S.account.email, true);
/* Reading can go back to the desktop app, but the permission to leave it a file is missing. */
const unlinked = () => S.cards?.mine && !canWrite();
function welcome(error){
  if (!configured()) message("Manca l'identificativo Google del sito: va scritto in js/config.js.");
  else message(error || "Leggi i fumetti che hai su Google Drive. Il sito non ha un server: i tuoi file e i tuoi progressi restano nel tuo account.", "Accedi con Google", signIn);
  $(".msg").insertAdjacentHTML("afterbegin", '<img class="big" src="icons/icon-512.png" alt=""><h1>Comics Reader</h1>');
  $(".msg").insertAdjacentHTML("beforeend", '<p class="legal"><a href="privacy.html">Privacy</a> · <a href="terms.html">Termini</a></p>');
}
/* A token lasts an hour: what is already on the screen stays usable, and a box offers to renew it. */
function failed(e){
  if (e instanceof LoginNeeded) return S.library ? $("#renew").classList.add("on") : welcome();
  if (S.library) toast(e.message); else if (!navigator.onLine) message("Senza rete. Riprova quando torna la connessione.", "Riprova", start); else message(e.message, "Riprova", start);
}

async function start(){
  const answer = finishLogin();
  await open();
  if (answer?.error && !S.account) return welcome(answer.error);
  if (answer?.error) toast(answer.error);
  if (!S.account && !answer) return welcome();
  try{
    if (answer && !answer.error){
      if (!S.library) message("Un momento…");
      const a = await drive.account(), other = S.account && S.account.id !== a.id;
      await useAccount(a);
      if (other) answer.back = null;
    }
    await offline.load();
    history.replaceState(route = {tab:answer?.back?.tab || localStorage.getItem("tab") || "home"}, "");
    if (S.folders){ assemble(); render(); restore(answer?.back); offline.resume(); }
    lastLook = Date.now();
    const news = await sync(), root = S.progress.root;
    if (!root) return choose();
    if (!S.library || S.scanned !== root.id) await scan();
    else if (await loadCards() || news) redraw();
  }catch(e){ failed(e); }
}
function restore(back){
  const s = back?.series && find(back.series);
  if (!s) return;
  go({...route, series:s.id});
  if (back.file && s.files.some(f => f.id === back.file)) go({...route, file:back.file});
}
async function look(){
  if (!S.library || Date.now()-lastLook < FRESH) return;
  lastLook = Date.now();
  try{
    const news = await sync();
    if (await loadCards() || news) redraw();
  }catch(e){ if (e instanceof LoginNeeded) failed(e); }
}

/* --- Choice and scan of the folder --- */
function choose(){
  const first = !S.library;
  if (first) message("");
  picker.open({
    use(folder){
      picker.close(); S.progress.root = {t:Date.now(), id:folder.id, name:folder.name}; changed();
      S.library = S.cards = null; scan().catch(failed);
    },
    cancel: first ? null : picker.close,
    failed(e){ if (e instanceof LoginNeeded){ if (first) picker.close(); failed(e); } },
  });
}
async function scan(){
  const root = S.progress.root, first = !S.library;
  if (first) message("Leggo la cartella…");
  const [entries, data] = await Promise.all([drive.tree(root.id, n => { if (first && $(".msg p")) $(".msg p").textContent = `Leggo la cartella… ${n} elementi`; }), fetchCards()]);
  const folders = buildLibrary(root, entries);
  if (!folders.length && first) return message(`In «${root.name}» non ci sono file CBZ.`, "Scegli un'altra cartella", choose);
  await loadOthers(data);
  S.folders = folders; S.scanned = root.id; S.cards = data;
  await put("library", {root:root.id, series:folders}); await put("cards", data);
  assemble(); redraw();
}

/* --- Data of the desktop app, when the folder has them --- */
async function fetchCards(){
  let at = {id:S.progress.root.id};
  for (const name of ["Schede", "_telefono"]) if (!(at = await drive.child(at.id, name))) return null;
  const inside = await drive.entries(at.id), file = inside.find(f => f.name === "libreria.json"), images = inside.find(f => f.folder && f.name === "copertine");
  if (!file) return null;
  if (S.cards?.v === file.v && S.cards.folder) return S.cards;
  const [json, covers] = await Promise.all([drive.bytes(file.id, 0, file.size), images ? drive.entries(images.id) : []]);
  const snap = JSON.parse(new TextDecoder().decode(json));
  if (snap.v !== 1) return null;
  return {v:file.v, folder:at.id, mine:file.mine, snap:file.mine ? snap : cards.anonymous(snap), covers:covers.map(({id, name, size, v}) => [name, {id, size, v}])};
}
/* Resolves to true when another device has read something. */
async function loadOthers(data){
  if (!data?.mine) return false;
  const others = await drive.boxes(S.others), flat = l => l.map(o => o.id+o.v).sort().join();
  if (flat(others) === flat(S.others)) return false;
  S.others = others; await put("others", others);
  return true;
}
/* Resolves to true when the desktop app or another device has written something new. */
async function loadCards(){
  const data = await fetchCards(), news = await loadOthers(data);
  if (data === S.cards){ if (news) assemble(); return news; }
  S.cards = data; await put("cards", data);
  if (assemble()) await scan();  // volumes added on the PC after the last scan
  return true;
}
const profiles = () => S.cards?.mine && S.cards.snap.profili || [];
/* Library out of folders and cards; returns the number of volumes in the cards that the scan did not see. */
function assemble(){
  if (S.profile && S.cards && !profiles().some(p => p.id === S.profile)) setProfile("");  // deleted on the PC
  if (!S.cards){ S.library = S.folders; progress.setBase({done:new Set(), series:{}}); return 0; }
  const {series, base, missing} = cards.fromCards(cards.current(S.cards.snap, S.cards.mine ? boxes() : [], S.profile || undefined), S.folders, new Map(S.cards.covers));
  S.library = series; progress.setBase(base);
  return missing;
}

/* --- Pieces of the screens --- */
const front = s => cover(s.cover || s.files[0], s.name);
const manga = s => s.note ? s.note.tipo === "manga" : s.rtl;
const left = (s, t) => t.next ? s.files.length-t.done : 0;
const percent = (s, t) => s.files.length ? 100*(t.next ? t.done : s.files.length)/s.files.length : 0;
const count = (s, t) => s.files.length ? `${t.next ? t.done : s.files.length} / ${s.files.length} file` : "";
const bar = (s, t) => `<div class="prog"><i data-w="${percent(s, t)}"></i></div>`;
function card(s, menu){
  const t = status(s), n = left(s, t), idle = menu === true ? Guide.pause(Math.round(t.t/1000)) : "", fav = favOf(s);
  return `<article class="card" data-series="${esc(s.id)}" ${menu === true ? `data-menu="${esc(s.id)}"` : ""} role="button" tabindex="0"><button class="fav-btn ${fav ? "on" : ""}" data-fav="${esc(s.id)}" aria-label="Preferito">${fav ? "♥" : "♡"}</button>${menu === true ? `<button class="g-dots" data-dots="${esc(s.id)}" aria-label="Altre azioni" title="Altre azioni">⋯</button>` : ""}${front(s)}<div class="body"><div class="t">${esc(s.name)}</div>
    <div class="s">${t.next ? `${t.page ? "Riprendi: " : "Prossimo: "}${esc(t.next.name)}` : esc(count(s, t))}</div>${bar(s, t)}<div class="s">${count(s, t)}${n ? ` · <b>${n} da leggere</b>` : ""}</div>${idle ? `<div class="s">Ferma da ${idle}</div>` : ""}
    ${t.next ? `<div class="act"><button class="btn pri sm" data-read="${esc(s.id)}">▶ ${t.page ? "Riprendi" : t.done ? "Continua" : "Inizia"}</button></div>` : ""}</div></article>`;
}
const C = {
  t:{h:"Titolo", f:s => `<b>${favOf(s) ? '<span class="fav-star">♥</span> ' : ""}${esc(s.name)}</b>`}, st:{h:"Stato", f:s => paths.pill(stateOf(s))},
  pr:{h:"Avanzamento", f:(s, t) => `<div class="pcell">${bar(s, t)}<span class="muted">${count(s, t)}</span></div>`}, rd:{h:"Da leggere", r:1, f:(s, t) => left(s, t) || "—"},
  mi:{h:"Mancanti", f:s => esc(s.note?.mancanti)}, gr:{h:"Gruppo", f:s => esc(s.group)}, or:{h:"#", r:1, f:s => esc(s.note?.ordine ?? "—")},
  vo:{h:"Voto", f:s => "★".repeat(voteOf(s))}, go:{h:"", f:(s, t) => t.next ? `<button class="btn sm" data-read="${esc(s.id)}">Leggi</button>` : ""},
};
function table(rows, cols){
  if (!rows.length) return '<div class="empty">Niente qui.</div>';
  const cell = c => `c-${c} ${C[c].r ? "num" : ""}`;
  return `<table><thead><tr>${cols.map(c => `<th class="${cell(c)} w-${c}">${C[c].h}</th>`).join("")}</tr></thead><tbody>${rows.map(s => { const t = status(s); return `<tr data-series="${esc(s.id)}">${cols.map(c => `<td class="${cell(c)}">${C[c].f(s, t)}</td>`).join("")}</tr>`; }).join("")}</tbody></table>`;
}
function grouped(rows, key, cols, by = (a, b) => order.compare(a, b), title = esc){
  const g = new Map();
  for (const s of rows) g.set(key(s), [...(g.get(key(s)) || []), s]);
  return [...g].sort((a, b) => by(a[0], b[0])).map(([k, l]) => `<div class="grp">${title(k)} <span class="faint">${l.length}</span></div>${table(l, cols)}`).join("") || '<div class="empty">Niente qui.</div>';
}
const byName = (a, b) => order.compare(a.name, b.name), place = s => s.note?.ordine ?? 99;

/* --- Atlas, recaps and the menu of a card --- */
function guideContext(){
  const {snap} = S.cards;
  return {atlases:snap.atlanti || [], paths:pathList(), canAdd:false, query, pill:paths.pill,
    cards:S.library.filter(s => s.note).map(s => { const t = status(s), n = s.note; return {id:s.id, title:s.name, stato:stateOf(s), anni:n.anni, autori:n.autori, personaggi:n.personaggi, files:n.items.length, ready:!!t.next && s.files.length > 0, visto:t.t/1000}; }),
    cover:(id, title) => { const s = id && find(id); return s ? front(s) : cover(null, title); }};
}
const aboutCard = s => s.note ? Guide.about({atlases:S.cards.snap.atlanti || []}, {id:s.id, anni:s.note.anni, autori:s.note.autori, personaggi:s.note.personaggi}) : "";
function recapsOf(s){
  if (!s.note) return [];
  const t = status(s), idOf = new Map(Object.entries(s.keys).map(([id, key]) => [key, id]));
  return Guide.recaps(S.cards.snap.riassunti, pathList(), s.id, s.name, key => !t.next || progress.isDone(S.progress, idOf.get(key)));
}
function showRecaps(s){
  const box = $("#ask"), l = recapsOf(s);
  box.firstElementChild.innerHTML = `<h2>Dove eravamo rimasti</h2>${l.map((r, i) => `<details class="g-recap" ${i ? "" : "open"}><summary>${esc(r.title)}${r.upto ? `, fino a ${esc(r.upto)}` : ""}</summary>${Guide.prose(r.text)}</details>`).join("")}<button class="btn" data-c>Chiudi</button>`;
  box.classList.add("on"); box.firstElementChild.scrollTop = 0;
  box.onclick = e => { if (e.target === box || e.target.closest("[data-c]")) box.classList.remove("on"); };
}
async function cardMenu(s, x, y){
  const what = await Guide.menu(x, y, [["Apri la scheda", "open"], ...(recapsOf(s).length ? [["Dove eravamo rimasti", "recap"]] : []), ["Segna tutto come letto", "all"], ["Azzera e togli dalla lettura", "none", true]]);
  if (what === "open") return go({...route, series:s.id});
  if (what === "recap") return showRecaps(s);
  if (!what) return;
  const all = what === "all", n = s.note, ongoing = n && manga(s) && (n.in_corso || Number(n.n_mancanti) > 0);
  if (!await ask(all ? `Segno come letti tutti i file di «${s.name}»?` : `Azzero «${s.name}»? I file letti e la pagina salvata si perdono e la serie torna tra quelle da leggere.`, [[all ? "Segna tutto come letto" : "Azzera", true, true], ["Annulla", null]])) return;
  progress.whole(S.progress, s, all, all ? ongoing ? "in-pari" : "letto" : "da-leggere"); changed(); render();
  toast(all ? "Segnata come letta" : "Lettura azzerata");
}
function guideAct(value){
  const a = Guide.act(value);
  if (!a) return;
  if (a.open) return go({...route, series:a.open});
  if (a.read) return read(find(a.read));
  const tab = a.path ? "percorsi" : "atlante";
  localStorage.setItem("tab", tab);
  const same = route.tab === tab;
  if (!same || route.series) go({tab}, !route.series);
  if (same) render();  // going to the page one is on only closes the card
  if (a.top) scrollTo(0, 0);
  if (a.path) [...document.querySelectorAll(".path")].find(p => p.querySelector(".hd b").textContent === a.path)?.scrollIntoView({block:"center"});
}

/* What is new in a series; without the desktop app the dates are those of Drive. */
function newsOf(s){
  const t = status(s), when = new Map((s.note?.marked || []).map(i => [i.key, i.nuovo]));
  return globalThis.Logic.news({stato:stateOf(s), usciti:s.note?.usciti, marked:s.files.map(f => ({done:!t.next || progress.isDone(S.progress, f.id), nuovo:s.note ? when.get(s.keys[f.id]) : Date.parse(f.v)/1000}))});
}
function news(list){
  const going = s => ["in-lettura", "in-pari"].includes(stateOf(s));  // what is being read comes first
  const all = list.map(s => [s, newsOf(s)]).filter(([, w]) => w).sort((a, b) => going(b[0])-going(a[0]) || b[1].t-a[1].t || byName(a[0], b[0]));
  if (!all.length) return "";
  return `<h2>Novità</h2><table class="news"><thead><tr><th class="w-t">Serie</th><th>Cosa c'è di nuovo</th><th class="w-or2">Quando</th><th class="w-go"></th></tr></thead><tbody>${all.slice(0, NEWS_SHOWN).map(([s, w]) => `<tr data-series="${esc(s.id)}"><td><b>${esc(s.name)}</b></td>
    <td>${[w.n ? `${w.n} ${w.n === 1 ? "file nuovo" : "file nuovi"} da leggere` : "", w.usciti ? `<span class="muted">cap. ${esc(w.usciti)} ${w.usciti.includes("–") ? "usciti" : "uscito"}, da procurare</span>` : ""].filter(Boolean).join(" · ")}</td>
    <td class="faint">${w.t ? new Date(w.t*1000).toLocaleDateString("it-IT", {day:"numeric", month:"short"}) : ""}</td><td>${w.n ? `<button class="btn sm pri" data-read="${esc(s.id)}">▶ Leggi</button>` : ""}</td></tr>`).join("")}</tbody></table>${all.length > NEWS_SHOWN ? `<p class="faint">e altre ${all.length-NEWS_SHOWN} serie</p>` : ""}`;
}

/* --- Volumes kept in this browser --- */
const places = () => new Map(S.library.flatMap(s => s.files.map(f => [f.id, [s, f]])));
/* Volumes kept here and already read. */
function readHere(){
  const at = places();
  return Object.keys(offline.list()).filter(id => { const [s] = at.get(id) || []; return s && offline.saved(id) && (!status(s).next || progress.isDone(S.progress, id)) && status(s).next?.id !== id; });
}
const progressOf = (id, o) => o.error || (offline.saved(id) ? size(o.size) : offline.current() === id ? `${Math.floor(100*o.got/o.size)}% di ${size(o.size)}` : `in attesa · ${size(o.size)}`);
function downloads(){
  const l = Object.entries(offline.list()), at = places(), read = readHere(), stuck = l.some(([id]) => !offline.saved(id)) && !offline.current(), standalone = navigator.standalone || matchMedia("(display-mode:standalone)").matches;
  const tip = /iPhone|iPad/.test(navigator.userAgent) && !standalone ? '<div class="callout">Su iPhone aggiungi prima il sito alla schermata Home (Condividi › Aggiungi alla schermata Home) e scarica da lì: Safari può cancellare i dati dei siti che non apri da una settimana.</div>' : "";
  if (!l.length) return `${tip}<div class="empty">Niente di scaricato. Apri una serie e tocca «⤓ Prossimi ${AHEAD}»: quei volumi si leggono anche senza rete.</div>`;
  return `${tip}<p class="muted">${size(l.reduce((x, [, o]) => x+o.got, 0))} in questo browser. I download vanno avanti finché il sito resta aperto.</p>
    <div class="acts">${stuck ? '<button class="btn pri" data-resume>Riprendi</button>' : ""}${read.length ? `<button class="btn" data-clean>Togli i ${read.length} già letti</button>` : ""}</div>
    <div class="files">${l.map(([id, o]) => { const [s, f] = at.get(id) || []; return `<div ${f ? `data-open="${esc(id)}"` : ""} title="${esc(o.name)}"><span class="${offline.saved(id) ? "ok" : "faint"}">⤓</span><span class="nm">${esc(o.name)}<small class="faint">${esc(s?.name || "non più in libreria")}</small></span><span class="faint">${esc(progressOf(id, o))}</span><button class="more keep" data-drop="${esc(id)}" aria-label="Rimuovi">✕</button></div>`; }).join("")}</div>`;
}

/* --- Screens --- */
const TABS = [["home", "Home"], ["catalogo", "Catalogo"], ["percorsi", "Percorsi"], ["atlante", "Atlante"], ["procurare", "Da procurare"], ["scaricati", "Scaricati"], ["statistiche", "Statistiche"]];
const NEWS_SHOWN = 8;  // series; the others are counted
const AHEAD = 3;  // volumes downloaded with one tap
function tabs(){
  const with_ = S.cards ? ["percorsi", "atlante", "procurare"] : [];
  return TABS.filter(([k]) => ["home", "catalogo", "scaricati", "statistiche", ...with_].includes(k) && (k !== "percorsi" || S.cards?.snap.paths.length) && (k !== "atlante" || S.cards?.snap.atlanti?.length));
}
function railHTML(heading, items, {menu = false, action = ""} = {}){
  if (!items.length) return "";
  return `<div class="sec-hd"><h2>${heading}</h2>${action}</div><div class="rail">${items.map(s => card(s, menu)).join("")}</div>`;
}
const VIEWS = {
  home(list){
    const cardsList = query ? Catalog.filter(allCards(), {q:query}) : allCards(), sec = Catalog.homeSections(cardsList);
    const toSeries = l => l.map(c => find(c.id)).filter(Boolean);
    const all = S.library.map(s => [s, status(s), stateOf(s)]), n = st => all.filter(([, , x]) => st.includes(x)).length;
    const numbers = [[n(["in-lettura", "in-pari"]), "in lettura / in pari"], [sec.favorites.length, "preferiti ♥"], [all.reduce((x, [s, t, st]) => x+(["in-lettura", "in-pari", "da-leggere"].includes(st) ? left(s, t) : 0), 0), "file da leggere"],
      ...(S.cards ? [[n(["da-procurare"]), "saghe da procurare"]] : []), [n(["letto"]), "letti"]];
    const steps = pathList().flatMap(p => p.nexts.map(i => [p, p.passi[i]]));
    const offer = unlinked() && !localStorage.getItem("alone") ? '<div class="callout offer"><span>Quello che leggi qui non arriva ancora a Splash sul PC. Google ti chiederà il permesso di salvare un file nel tuo Drive.</span><button class="btn sm pri" data-link="1">Collega</button><button class="btn sm" data-link="">Non ora</button></div>' : "";
    if (query) return `${offer}<h2>Risultati per «${esc(query)}» (${cardsList.length})</h2>${cardsList.length ? `<div class="grid cat-grid">${toSeries(cardsList).map(s => card(s)).join("")}</div>` : '<div class="empty">Nessun risultato.</div>'}`;
    return `${offer}<div class="stats">${numbers.map(([v, l]) => `<div class="stat"><div class="v">${v}</div><div class="l">${l}</div></div>`).join("")}</div>
      ${railHTML("Continua a leggere", toSeries(sec.reading), {menu:true})}
      ${railHTML("Preferiti ♥", toSeries(sec.favorites), {action:'<button class="btn sm ghost" data-gocat="fav">Vedi tutti ›</button>'})}
      ${railHTML("Aggiunti di recente", toSeries(sec.recent), {action:'<button class="btn sm ghost" data-gocat="recent">Vedi tutti ›</button>'})}
      ${news(list)}` +
      (steps.length ? `<h2>Prossimo passo nei percorsi</h2><table><thead><tr><th class="w-t">Percorso</th><th>Prossimo passo</th><th class="w-st">Stato</th><th class="w-go"></th></tr></thead><tbody>${steps.map(([p, s]) => { const h = find(s.note_id);
        return `<tr ${h ? `data-series="${esc(h.id)}"` : ""}><td>${esc(p.nome)} <span class="faint">${p.done}/${p.tot}</span></td><td>${esc(s.titolo)}</td><td>${paths.pill(s.stato)}</td><td>${h?.files.length ? `<button class="btn sm pri" data-read="${esc(h.id)}">▶ Leggi</button>` : ""}</td></tr>`; }).join("")}</tbody></table>` : "") +
      `<div class="sec-hd"><h2>Sfoglia per editore</h2><button class="btn sm ghost" data-gocat="all">Catalogo ›</button></div>
      <div class="pub-grid">${sec.publishers.map(p => `<button class="pub-card" data-gopub="${esc(p.editore)}"><b>${esc(p.editore)}</b><small>${p.available} in libreria · ${p.total} totali · ${p.read} letti</small></button>`).join("")}</div>`;
  },
  catalogo(){
    const all = allCards(), fac = Catalog.facets(all), filtered = Catalog.sort(Catalog.filter(all, {...FILTERS, q:query}), FILTERS.sort);
    const opt = (l, cur, lab) => `<option value="">${lab}</option>` + l.map(x => `<option value="${esc(x.value)}" ${cur === x.value ? "selected" : ""}>${esc(x.value)} (${x.count})</option>`).join("");
    const active = [
      FILTERS.editore && ["editore", `Editore: ${FILTERS.editore}`], FILTERS.stato && ["stato", `Stato: ${paths.NAMES[FILTERS.stato] || FILTERS.stato}`],
      FILTERS.decade && ["decade", `Decade: ${FILTERS.decade}`], FILTERS.personaggio && ["personaggio", `Personaggio: ${FILTERS.personaggio}`],
      FILTERS.autore && ["autore", `Autore: ${FILTERS.autore}`], FILTERS.disp === "in-libreria" && ["disp", "In libreria"],
      FILTERS.soloFav && ["soloFav", "Preferiti ♥"],
    ].filter(Boolean);
    const rows = filtered.map(c => find(c.id)).filter(Boolean);
    return `<div class="fbar">
        <select id="fPub" aria-label="Editore">${opt(fac.editori, FILTERS.editore, "Editore")}</select>
        <select id="fStato" aria-label="Stato">${opt(fac.stati, FILTERS.stato, "Stato")}</select>
        <select id="fDec" aria-label="Decade">${opt(fac.decadi, FILTERS.decade, "Decade")}</select>
        <select id="fPers" aria-label="Personaggio">${opt(fac.personaggi.slice(0, 80), FILTERS.personaggio, "Personaggio")}</select>
        <select id="fAut" aria-label="Autore">${opt(fac.autori.slice(0, 80), FILTERS.autore, "Autore")}</select>
        <button class="fchip ${FILTERS.disp === "in-libreria" ? "on" : ""}" id="fAvail">In libreria (${fac.disponibili})</button>
        <button class="fchip fav ${FILTERS.soloFav ? "on" : ""}" id="fFav">♥ Preferiti (${fac.preferiti})</button>
        <div class="fbar-right">
          <select id="fSort" aria-label="Ordina">
            <option value="az" ${FILTERS.sort === "az" ? "selected" : ""}>A–Z</option>
            <option value="recenti" ${FILTERS.sort === "recenti" ? "selected" : ""}>Aggiunti di recente</option>
            <option value="visto" ${FILTERS.sort === "visto" ? "selected" : ""}>Letti di recente</option>
            <option value="anno-desc" ${FILTERS.sort === "anno-desc" ? "selected" : ""}>Anno ↓</option>
            <option value="anno-asc" ${FILTERS.sort === "anno-asc" ? "selected" : ""}>Anno ↑</option>
            <option value="voto" ${FILTERS.sort === "voto" ? "selected" : ""}>Voto ★</option>
            <option value="avanzamento" ${FILTERS.sort === "avanzamento" ? "selected" : ""}>Avanzamento</option>
            <option value="gruppo" ${FILTERS.sort === "gruppo" ? "selected" : ""}>Gruppo</option>
          </select>
          <button class="btn sm ${FILTERS.mode === "grid" ? "on" : ""}" data-cmode="grid">▦</button>
          <button class="btn sm ${FILTERS.mode === "list" ? "on" : ""}" data-cmode="list">☰</button>
        </div>
      </div>
      <div class="fmeta"><span><b>${rows.length}</b> su ${all.length}</span>${active.map(([k, l]) => `<button class="active-chip" data-clearf="${esc(k)}">${esc(l)} ✕</button>`).join("")}${active.length ? '<button class="btn sm ghost" id="fReset">Azzera</button>' : ""}</div>` +
      (!rows.length ? '<div class="empty">Nessun risultato.</div>' : FILTERS.mode === "grid" ? `<div class="grid cat-grid">${rows.map(s => card(s)).join("")}</div>` : table(rows, ["t", "gr", "st", "pr", "vo", "go"]));
  },
  percorsi: () => paths.view(pathList().filter(p => !query || `${p.nome} ${p.passi.map(s => s.titolo).join(" ")}`.toLowerCase().includes(query)), find),
  atlante: () => Guide.view(guideContext()),
  procurare: list => table(list.filter(s => s.note && (s.note.stato === "da-procurare" || Number(s.note.n_mancanti) > 0)).sort((a, b) => (b.note.n_mancanti || 0)-(a.note.n_mancanti || 0)), ["t", "st", "mi"]),
  scaricati: downloads,
  statistiche: () => statistics.view(find, stateOf),
};
function render(){
  if (!S.library) return;
  const y = scrollY, app = $("#app"), shown = tabs();
  if (!shown.some(([k]) => k === route.tab)) route.tab = "home";
  $("#head").hidden = false;
  $("#tabs").innerHTML = shown.map(([k, l]) => `<button data-tab="${k}" class="${k === route.tab ? "on" : ""}">${l}</button>`).join("");
  const strip = $("#tabs"), on = $("#tabs .on");  // on a phone the tabs are wider than the screen
  if (on.offsetLeft < strip.scrollLeft || on.offsetLeft+on.offsetWidth > strip.scrollLeft+strip.clientWidth) strip.scrollLeft = on.offsetLeft-strip.clientWidth/2;
  const matched = query ? Catalog.filter(allCards(), {q:query}).map(c => find(c.id)).filter(Boolean) : S.library;
  app.innerHTML = VIEWS[route.tab](matched);
  applyStyles(app); watch(app);
  if (route.tab === "catalogo") bindCatalog(app);
  if (route.tab === "percorsi") paths.bind();
  if (route.tab === "atlante") Guide.bind(app);
  if (route.tab === "statistiche") statistics.draw();
  scrollTo(0, y);
  drawDrawer();
}
function bindCatalog(app){
  const set = (k, v) => { FILTERS[k] = v; render(); };
  $("#fPub").onchange = e => set("editore", e.target.value);
  $("#fStato").onchange = e => set("stato", e.target.value);
  $("#fDec").onchange = e => set("decade", e.target.value);
  $("#fPers").onchange = e => set("personaggio", e.target.value);
  $("#fAut").onchange = e => set("autore", e.target.value);
  $("#fAvail").onclick = () => set("disp", FILTERS.disp === "in-libreria" ? "" : "in-libreria");
  $("#fFav").onclick = () => set("soloFav", !FILTERS.soloFav);
  $("#fSort").onchange = e => { FILTERS.sort = e.target.value; localStorage.setItem("csort", FILTERS.sort); render(); };
  app.querySelectorAll("[data-cmode]").forEach(b => { b.onclick = () => { FILTERS.mode = b.dataset.cmode; localStorage.setItem("cmode", FILTERS.mode); render(); }; });
  app.querySelectorAll("[data-clearf]").forEach(b => { b.onclick = () => set(b.dataset.clearf, b.dataset.clearf === "soloFav" ? false : ""); });
  if ($("#fReset")) $("#fReset").onclick = () => goCatalog({});
}
/* Redraw after news from Drive, unless somebody is reading. */
const redraw = () => { if (!reader.reading()) render(); };

/* States to choose from: "da procurare" follows the files, so it is offered only when there are none. */
const choices = (s, now) => STATES.filter(k => k === now || (s.files.length || s.note?.items.length ? k !== "da-procurare" : ["da-procurare", "letto", "abbandonato"].includes(k)));
function drawDrawer(){
  const s = find(route.series), box = $("#drawer");
  box.classList.toggle("on", !!s); $("#scrim").classList.toggle("on", !!s); lock();
  if (!s) return;
  const t = status(s), n = s.note, top = box.scrollTop, state = stateOf(s), vote = voteOf(s), marks = progress.bookmarks(S.progress, s), all = pathList(), mine = all.filter(p => p.passi.some(x => x.note_id === s.id));
  const after = mine.flatMap(p => { const me = p.passi.find(x => x.note_id === s.id), k = p.passi.indexOf(me); return (p.corsie.length ? p.passi.filter(x => x.dopo.includes(me.id)) : p.passi.slice(k+1, k+2)).map(x => [p, x]); });
  const recaps = recapsOf(s), idle = Guide.pause(Math.round(t.t/1000)), fav = favOf(s);
  const ahead = t.next ? s.files.slice(s.files.indexOf(t.next)).filter(f => !progress.isDone(S.progress, f.id) && !offline.list()[f.id]).slice(0, AHEAD) : [];
  const fileItems = s.files.map(f => ({id:f.id, key:f.id, name:f.name, done:!t.next || progress.isDone(S.progress, f.id), file:f}));
  const shownFiles = Catalog.filterItems(fileItems, DFILTER);
  const rel = Catalog.related(normCard(s), allCards(), all, 6).map(r => find(r.card.id)).filter(Boolean);
  const chips = [
    ...Catalog.list(n?.autori).map(a => `<button class="chip" data-faut="${esc(a)}">${esc(a)}</button>`),
    ...Catalog.list(n?.personaggi).map(p => `<button class="chip" data-fpers="${esc(p)}">${esc(p)}</button>`),
  ].join("");
  box.innerHTML = `<div class="dhero"><div class="bd">${front(s)}</div><button class="btn sm ghost" id="dClose" title="Chiudi (Esc)">✕</button>${front(s)}<div class="dmeta">
      <div class="faint">${esc([...new Set([n && (n.editore || (manga(s) ? "Manga" : n.tipo)), s.group].filter(Boolean))].join(" · "))}</div><h3>${esc(s.name)}</h3><div>${paths.pill(state)}</div>${bar(s, t)}<small>${count(s, t)}${vote ? ` · ${"★".repeat(vote)}` : ""}</small></div></div>
    <div class="db"><div class="acts">${t.next ? `<button class="btn pri" data-read="${esc(s.id)}">▶ ${t.page ? "Riprendi" : "Leggi"}: ${esc(t.next.name)}</button>` : ""}<button class="btn fav ${fav ? "on" : ""}" id="dFav">${fav ? "♥ Preferito" : "♡ Preferiti"}</button>${ahead.length ? `<button class="btn" id="dAhead" title="Per leggerli senza rete">⤓ ${ahead.length === 1 ? "Scarica il prossimo" : `Prossimi ${ahead.length}`} (${size(ahead.reduce((x, f) => x+f.size, 0))})</button>` : ""}${t.started && s.files.length ? '<button class="btn ghost" id="dReset">↺ Ricomincia da capo</button>' : ""}</div>
    ${n?.sinossi ? `<p class="syn">${esc(n.sinossi)}</p>` : ""}
    ${chips ? `<div class="chips">${chips}</div>` : ""}
    ${recaps.length ? `<div class="callout"><b>Dove eravamo rimasti</b>${idle ? `: ferma da ${idle}` : ""} <button class="btn sm" id="dRecap">↺ Riassunto</button></div>` : idle && t.next && t.started ? `<div class="callout">Ferma da ${idle}.</div>` : ""}
    ${aboutCard(s)}
    <div class="form"><label for="dState">Stato</label><select class="in" id="dState">${choices(s, state).map(k => `<option value="${k}" ${k === state ? "selected" : ""}>${paths.NAMES[k]}</option>`).join("")}</select>
      <label>Voto</label><div class="stars">${[1, 2, 3, 4, 5].map(i => `<button data-star="${i}" class="${vote >= i ? "on" : ""}" aria-label="${i} su 5">★</button>`).join("")}</div></div>
    ${n?.mancanti ? `<div class="callout">Mancano: <b>${esc(n.mancanti)}</b></div>` : ""}${s.other ? `<div class="callout">Altri ${s.other} file sono in formati che qui non si aprono (PDF, CBR, pagine web).</div>` : ""}
    ${after.length ? `<div class="callout">Dopo questa, nei percorsi:${after.map(([p, x]) => `<div>→ <b>${esc(x.titolo)}</b> <span class="faint">(${esc(p.nome)})</span> ${paths.pill(x.stato)}</div>`).join("")}</div>` : ""}
    ${s.files.length ? `<h2>File (${t.next ? t.done : s.files.length}/${s.files.length} letti)</h2><div class="ifilter"><input type="search" id="dItemQ" placeholder="Filtra albi…" value="${esc(DFILTER.q)}"><button class="btn sm ${DFILTER.onlyUnread ? "pri" : ""}" id="dUnread">Da leggere</button><button class="btn sm" id="dDesc">${DFILTER.desc ? "↓" : "↑"}</button></div><div class="files">${shownFiles.map(({file:f, done}) => { const o = offline.list()[f.id];
      return `<div data-file="${esc(f.id)}" title="${esc(f.name)}"><span class="${done ? "ok" : f === t.next ? "nx" : "faint"}">${done ? "✓" : f === t.next ? "▶" : "·"}</span><span class="nm">${esc(f.name)}${f === t.next && t.page ? ` <span class="faint">pagina ${t.page+1}</span>` : ""}</span>${o ? `<span class="faint" title="Scaricato in questo browser">⤓${offline.saved(f.id) ? "" : ` ${Math.floor(100*o.got/o.size)}%`}</span>` : ""}<span class="fa"><button data-keep>${o ? "rimuovi" : "scarica"}</button><button data-mark="1">letto fin qui</button><button data-mark="0">non letto da qui</button></span><button class="more" data-more aria-label="Altro">⋯</button></div>`; }).join("")}</div>` : ""}
    ${marks.length ? `<h2>Segnalibri</h2><div class="files">${marks.map((b, i) => `<div data-bookmark="${i}"><span class="bm">🔖</span><span class="nm">${esc(s.files.find(f => f.id === b.file).name)} · p. ${b.page+1}${b.text ? ` <span class="faint">— ${esc(b.text)}</span>` : ""}</span><button class="more keep" data-unmark="${i}" aria-label="Rimuovi segnalibro">✕</button></div>`).join("")}</div>` : ""}
    ${mine.length ? `<h2>Percorsi</h2>${mine.map(p => `<div class="muted">• ${esc(p.nome)}</div>`).join("")}` : ""}
    ${rel.length ? `<h2>Serie correlate</h2><div class="rail">${rel.map(r => card(r)).join("")}</div>` : ""}</div>`;
  applyStyles(box); watch(box); box.scrollTop = top;
  if ($("#dItemQ")) $("#dItemQ").oninput = e => { DFILTER.q = e.target.value; drawDrawer(); const inp = $("#dItemQ"); if (inp){ inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } };
}

/* --- Navigation --- */
function go(r, replace){ history[replace ? "replaceState" : "pushState"](r, ""); follow(r); }
function follow(r){
  const was = route;
  route = r;
  if (r.file){
    const s = find(r.series), f = s?.files.find(x => x.id === r.file);
    if (!f) return;
    const t = status(s);
    lock();
    return reader.show(f, {owner:s.id, page:r.page ?? (t.next === f ? t.page : 0), rtl:S.progress.series[s.id]?.rtl ?? s.rtl});
  }
  if (reader.reading()){ reader.hide(); sync().catch(failed); }
  // opening and closing a series leaves the page behind it alone, unless something was read
  if (r.tab === was.tab && !was.file) drawDrawer(); else render();
  if (r.tab !== was.tab) scrollTo(0, 0);
  if (r.series !== was.series) $("#drawer").scrollTop = 0;
}
addEventListener("popstate", e => { if (S.library) follow(e.state || {tab:"home"}); });
const read = s => { const {next} = status(s); if (next) go({...route, series:s.id, file:next.id}); };
const openFile = f => go({...route, file:f.id, page:undefined}, true);

reader.setup({
  close: () => history.back(),
  subtitle: id => find(id).name,
  items(id){ const s = find(id), t = s && status(s); return (s?.files || []).map(f => ({id:f.id, name:f.name, done:!t.next || progress.isDone(S.progress, f.id), file:f})); },
  neighbour(d){ const l = find(route.series)?.files || []; return l[l.findIndex(f => f.id === route.file)+d]; },
  open: openFile,
  // the route may already be another one when the reader hands over the last page
  page(id, f, p, n, sec){
    const s = find(id);
    if (!S.cards?.mine) progress.count(S.progress, device(), s, f.id, {upto:p+1, sec});
    progress.reach(S.progress, s, f.id, p, n, Date.now(), sec); changed();
  },
  finished(id, f, n, sec){
    const s = find(id);
    if (!S.cards?.mine) progress.count(S.progress, device(), s, f.id, {upto:n, files:1, sec});
    progress.finish(S.progress, s, f.id, Date.now(), sec); changed();
    const {next} = status(s);
    if (next) return [[`Prossimo: ${next.name}`, () => openFile(next)]];
    const l = Guide.after(pathList(), id).map(x => [x, find(x.note_id)]).filter(([, m]) => m?.files.length && status(m).next);
    return l.slice(0, 3).map(([x, m]) => [`Prosegue in: ${x.titolo}`, () => go({...route, series:m.id, file:status(m).next.id, page:undefined}, true)]);
  },
  direction(id, f, rtl){ S.progress.series[id] = {file:f.id, page:status(find(id)).page, ...S.progress.series[id], t:Date.now(), rtl}; changed(); },
  marks: (id, f) => progress.bookmarks(S.progress, find(id)).filter(b => b.file === f.id),
  mark(id, f, page, text){ progress.bookmark(S.progress, find(id), f.id, page, text === null ? null : globalThis.Logic.tidy(text)); changed(); toast(text === null ? "Segnalibro rimosso" : `Segnalibro a pagina ${page+1}`); },
  failed: e => e instanceof LoginNeeded ? ["L'accesso a Google è scaduto: dura un'ora.", "Rinnova l'accesso", signIn] : [e.message],
});

let drawT;
offline.setup({
  // a piece every few seconds; the page is not redrawn under a finger more often than that
  changed(){ clearTimeout(drawT); drawT = setTimeout(() => { if (S.library && !reader.reading() && (route.tab === "scaricati" || route.series)) route.series ? drawDrawer() : render(); }, 300); },
  failed: e => failed(e),
});
const download = files => { toast(files.length === 1 ? "Scarico il volume" : `Scarico ${files.length} volumi`); offline.add(files)?.catch(failed); };
async function drop(ids){ for (const id of ids) await offline.remove(id); render(); }

/* --- Clicks and keys --- */
function drawTheme(){ const t = localStorage.getItem("theme"); $("#theme").textContent = {light:"☀", dark:"☾"}[t] || "◐"; $("#theme").title = `Tema: ${{light:"chiaro", dark:"scuro"}[t] || "automatico"}`; }
$("#theme").onclick = () => {
  const next = {light:"dark", dark:""}[localStorage.getItem("theme")] ?? "light";
  if (next){ localStorage.setItem("theme", next); document.documentElement.dataset.theme = next; } else { localStorage.removeItem("theme"); delete document.documentElement.dataset.theme; }
  drawTheme();
};
$("#tabs").onclick = e => { const k = e.target.closest("[data-tab]")?.dataset.tab; if (k && k !== route.tab){ localStorage.setItem("tab", k); go({tab:k}, true); } };
$("#q").oninput = e => { query = e.target.value.trim().toLowerCase(); render(); };
$("#renew button").onclick = signIn;
$("#scan").onclick = e => {
  const b = e.currentTarget;
  b.disabled = true; toast("Cerco nuovi volumi…");
  scan().then(() => toast("Libreria aggiornata"), failed).finally(() => { b.disabled = false; });
};
$("#account").onclick = async () => {
  const all = profiles(), me = all.find(p => p.id === (S.profile || OWNER));
  const volumes = S.library.reduce((n, s) => n+s.files.length, 0);
  const a = await ask(`${S.account.email}${all.length > 1 ? `\nProfilo: ${me?.nome}` : ""}\nCartella: ${S.progress.root?.name}\n${S.library.length} serie, ${volumes} volumi${S.cards?.mine ? `\nSplash sul PC: ${canWrite() ? "collegato" : "non riceve quello che leggi qui"}` : ""}`, [...(unlinked() ? [["Collega a Splash", "link"]] : []), ...(all.length > 1 ? all.filter(p => p !== me).map(p => [`Passa a ${p.nome}`, `profile ${p.id}`]) : []), ["Cambia cartella", "folder"], ["Privacy", "privacy.html"], ["Termini", "terms.html"], ["Esci e cancella i dati da questo browser", "out"]]);
  if (a === "folder") return choose();
  if (a === "link") return connect();
  if (a?.startsWith("profile ")) return setProfile(a.slice(8).replace(OWNER, ""));
  if (a?.endsWith(".html")) return location.assign(a);
  if (a !== "out") return;
  await sync().catch(() => {});  // the progress already saved stays in the Google account
  offline.halt(); await forget(); location.reload();
};
$("#scrim").onclick = () => history.back();
$("#app").addEventListener("click", e => {
  const t = e.target.closest("[data-fav],[data-gocat],[data-gopub],[data-g],[data-dots],[data-link],[data-read],[data-mapmode],[data-resume],[data-clean],[data-drop],[data-open],[data-series]");
  if (!t || !S.library) return;
  if (t.dataset.fav){ e.stopPropagation(); return toggleFav(find(t.dataset.fav)); }
  if (t.dataset.gocat){ return goCatalog(t.dataset.gocat === "fav" ? {soloFav:true} : t.dataset.gocat === "recent" ? {sort:"recenti"} : {}); }
  if (t.dataset.gopub){ return goCatalog({editore:t.dataset.gopub}); }
  if (t.dataset.g) return guideAct(t.dataset.g);
  if (t.dataset.dots){ const r = t.getBoundingClientRect(); return cardMenu(find(t.dataset.dots), r.left, r.bottom+4); }
  if ("resume" in t.dataset) return offline.resume();
  if ("clean" in t.dataset) return drop(readHere());
  if (t.dataset.drop) return drop([t.dataset.drop]);
  if (t.dataset.open) return go({...route, series:places().get(t.dataset.open)[0].id, file:t.dataset.open});
  if (t.dataset.link) return connect();
  if (t.dataset.link === ""){ localStorage.setItem("alone", "1"); return render(); }
  if (t.dataset.mapmode){ paths.setMode(t.dataset.mapmode); return render(); }
  if (t.dataset.read) return read(find(t.dataset.read));
  go({...route, series:t.dataset.series});
});
$("#app").addEventListener("contextmenu", e => { const c = e.target.closest("[data-menu]"); if (c && S.library){ e.preventDefault(); cardMenu(find(c.dataset.menu), e.clientX, e.clientY); } });
$("#drawer").addEventListener("click", async e => {
  const t = e.target.closest("[data-fav],[data-series],[data-faut],[data-fpers],#dFav,#dUnread,#dDesc,[data-g],#dRecap,#dClose,#dReset,#dAhead,[data-keep],[data-read],[data-star],[data-unmark],[data-bookmark],[data-mark],[data-more],[data-file]"), s = find(route.series);
  if (!t || !s) return;
  if (t.dataset.fav){ e.stopPropagation(); return toggleFav(find(t.dataset.fav)); }
  if (t.dataset.series){ return go({...route, series:t.dataset.series}); }
  if (t.dataset.faut){ return goCatalog({autore:t.dataset.faut}); }
  if (t.dataset.fpers){ return goCatalog({personaggio:t.dataset.fpers}); }
  if (t.id === "dFav"){ return toggleFav(s); }
  if (t.id === "dUnread"){ DFILTER.onlyUnread = !DFILTER.onlyUnread; return drawDrawer(); }
  if (t.id === "dDesc"){ DFILTER.desc = !DFILTER.desc; return drawDrawer(); }
  if (t.dataset.g) return guideAct(t.dataset.g);
  if (t.id === "dRecap") return showRecaps(s);
  if (t.id === "dClose") return history.back();
  if (t.dataset.read) return read(s);
  if (t.id === "dAhead"){ const {next} = status(s); return download(s.files.slice(s.files.indexOf(next)).filter(f => !progress.isDone(S.progress, f.id) && !offline.list()[f.id]).slice(0, AHEAD)); }
  if (t.dataset.star){ progress.vote(S.progress, s, voteOf(s) === +t.dataset.star ? null : +t.dataset.star); changed(); return render(); }
  const b = progress.bookmarks(S.progress, s)[t.dataset.unmark ?? t.dataset.bookmark];
  if (b && t.dataset.unmark){ progress.bookmark(S.progress, s, b.file, b.page, null); changed(); return render(); }
  if (b) return go({...route, file:b.file, page:b.page});
  const f = s.files.find(x => x.id === t.closest("[data-file]")?.dataset.file) || s.files[0];
  const kept = !!offline.list()[f.id], keep = () => kept ? drop([f.id]) : download([f]);
  if ("keep" in t.dataset) return keep();
  let value = t.dataset.mark;
  if (t.id === "dReset") value = await ask(`Segno come non letti tutti i file di «${s.name}»?`, [["Ricomincia da capo", "0", true], ["Annulla", null]]);
  else if ("more" in t.dataset) value = await ask(f.name, [["Letto fin qui", "1"], ["Non letto da qui", "0"], kept ? ["Rimuovi da questo browser", "keep"] : [`Scarica (${size(f.size)})`, "keep"]]);
  else if (!value) return go({...route, file:f.id});
  if (value === "keep") return keep();
  if (value){ progress.mark(S.progress, s, f.id, value === "1"); changed(); render(); }
});
$("#drawer").addEventListener("change", e => {
  const s = find(route.series);
  if (e.target.id === "dState" && s){ progress.setState(S.progress, s, e.target.value); changed(); render(); }
});
addEventListener("keydown", e => {
  if (reader.reading()) return;
  if (e.key === "Enter" && e.target.matches("[role=button]")) return e.target.click();
  if (e.key === "/" && e.target.tagName !== "INPUT" && S.library){ e.preventDefault(); return $("#q").focus(); }
  if (e.key !== "Escape") return;
  if ($("#ask").classList.contains("on")) $("#ask").click();
  else if (picker.isOpen()) $("#picker [data-cancel]")?.click();
  else if (route.series) history.back();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden){ reader.back(); offline.resume(); return look(); }
  reader.leave();
  if (S.account && S.library) sync().catch(() => {});
});
setInterval(() => { if (!document.hidden && !reader.reading() && !$("#ask").classList.contains("on") && !picker.isOpen()) look(); }, FRESH);
addEventListener("online", () => { lastLook = 0; offline.resume(); look(); });
addEventListener("resize", () => { if (route.tab === "statistiche" && !reader.reading()) statistics.draw(); });
navigator.serviceWorker?.register("sw.js").catch(() => {});  // without it the site needs the network to open
drawTheme();
start();

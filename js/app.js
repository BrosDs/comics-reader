// Screens and navigation. The browser history holds the route {tab, series, file}, so its back gesture works.
import {LoginNeeded, configured, finishLogin, login} from "./auth.js";
import * as books from "./books.js";
import * as drive from "./drive.js";
import {buildLibrary} from "./library.js";
import * as progress from "./progress.js";
import * as reader from "./reader.js";
import {S, changed, forget, open, put, sync, useAccount} from "./store.js";
import {$, ask, esc, size, toast} from "./ui.js";

const FRESH = 60e3;  // ms between two looks at the progress on Drive
let route = {tab:"home"}, query = "", trail = null, lastLook = 0;

const find = id => S.library?.find(s => s.id === id);
const seriesOf = file => S.library.find(s => s.files.some(f => f.id === file.id));
const status = s => progress.status(S.progress, s);

/* --- Messages and sign-in --- */
function message(text, label, act){
  $("nav").hidden = true; $("#sheet").classList.remove("on");
  $("#app").innerHTML = `<div class="msg"><p>${esc(text)}</p>${label ? `<button class="pri">${esc(label)}</button>` : ""}</div>`;
  if (label) $("#app button").onclick = act;
}
const signIn = () => login({series:route.series, file:route.file}, S.account?.email);
function welcome(error){
  if (!configured()) message("Manca l'identificativo Google del sito: va scritto in js/config.js.");
  else message(error || "Leggi i fumetti che hai sul tuo Google Drive. Il sito non ha un server: i tuoi file e i tuoi progressi restano nel tuo account.", "Accedi con Google", signIn);
  $(".msg").insertAdjacentHTML("afterbegin", '<img class="logo" src="icons/icon-512.png" alt=""><h1>Comics Reader</h1>');
  $(".msg").insertAdjacentHTML("beforeend", '<p class="legal"><a href="privacy.html">Privacy</a> · <a href="terms.html">Termini</a></p>');
}
/* A token lasts an hour: what is already on the screen stays usable, and a bar offers to renew it. */
function failed(e){
  if (e instanceof LoginNeeded) return S.library ? $("#renew").classList.add("on") : welcome();
  if (S.library) toast(e.message); else message(e.message, "Riprova", start);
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
    history.replaceState(route = {tab:"home"}, "");
    if (S.library){ render(); restore(answer?.back); }
    lastLook = Date.now();
    const news = await sync(), root = S.progress.root;
    if (!root) return pick([{id:"root", name:"Il mio Drive"}]);
    if (!S.library || S.scanned !== root.id) await scan();
    else if (news && !reader.reading()) render();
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
  try{ if (await sync() && !reader.reading() && !trail) render(); }catch(e){ if (e instanceof LoginNeeded) failed(e); }
}

/* --- Choice and scan of the folder --- */
async function pick(t){
  trail = t;
  const here = t.at(-1);
  message("Carico le cartelle…");
  try{
    const folders = await drive.subfolders(here.id);
    if (trail !== t) return;
    $("#app").innerHTML = `<header>${t.length > 1 || S.library ? '<button id="up" aria-label="Indietro">‹</button>' : ""}<h1>${esc(here.name)}</h1></header>
      <p class="hint">Apri la cartella in cui tieni i tuoi fumetti in formato CBZ e scegli «Usa questa cartella».</p>` +
      (t.length > 1 ? '<div class="acts"><button class="pri" id="use">Usa questa cartella</button></div>' : "") +
      (folders.map((f, k) => `<div class="row" data-k="${k}"><span>📁 ${esc(f.name)}</span><small>›</small></div>`).join("") || '<p class="hint">Nessuna sottocartella.</p>');
    $("#app").querySelectorAll("[data-k]").forEach(r => r.onclick = () => pick([...t, folders[r.dataset.k]]));
    if ($("#up")) $("#up").onclick = () => { if (t.length > 1) return pick(t.slice(0, -1)); trail = null; render(); };
    if ($("#use")) $("#use").onclick = () => {
      trail = null; S.progress.root = {t:Date.now(), id:here.id, name:here.name}; changed();
      S.library = null; scan().catch(failed);
    };
  }catch(e){ if (e instanceof LoginNeeded) S.library = null; failed(e); }
}
async function scan(){
  const root = S.progress.root, first = !S.library;
  if (first) message("Leggo la cartella…"); else toast("Cerco le novità…");
  const entries = await drive.tree(root.id, n => { if (first && $(".msg p")) $(".msg p").textContent = `Leggo la cartella… ${n} elementi`; });
  const library = buildLibrary(root, entries);
  if (!library.length && first){ message(`In «${root.name}» non ci sono file CBZ.`, "Scegli un'altra cartella", () => pick([{id:"root", name:"Il mio Drive"}])); return; }
  S.library = library; S.scanned = root.id;
  await put("library", {root:root.id, series:library});
  if (!reader.reading()) render();
}

/* --- Screens --- */
const cover = f => `<div class="cover" data-cover="${esc(f.id)}"></div>`;
const tile = s => { const t = status(s); return `<div class="tile" data-series="${esc(s.id)}">${cover(s.files[0])}<div class="t">${esc(s.name)}</div><small>${t.done}/${s.files.length}${t.next ? "" : " ✓"}</small></div>`; };
const VIEWS = {
  home(){
    const active = S.library.map(s => [s, status(s)]).filter(([, t]) => t.started && t.next).sort((a, b) => b[1].t-a[1].t), [first, ...rest] = active;
    let h = '<header><h1>Comics Reader</h1></header>';
    if (first){ const [s, t] = first; h += `<h2>Continua a leggere</h2><div class="big"><div class="side" data-series="${esc(s.id)}">${cover(t.next)}</div><div><b>${esc(s.name)}</b><small>${esc(t.next.name)}${t.page ? ` · pagina ${t.page+1}` : ""}</small><button class="pri" data-read="${esc(s.id)}">Continua</button></div></div>`; }
    if (rest.length) h += `<h2>In lettura</h2><div class="grid">${rest.map(([s]) => tile(s)).join("")}</div>`;
    return h + (first ? "" : '<div class="msg"><p>Niente in lettura: scegli qualcosa dalla Libreria.</p></div>');
  },
  lib: () => `<header><input id="q" type="search" placeholder="Cerca" value="${esc(query)}"></header><div id="found">${found()}</div>`,
  more: () => `<header><h1>Altro</h1></header><p class="hint">Account: ${esc(S.account.email)}<br>Cartella: ${esc(S.progress.root?.name)}<br>${S.library.length} serie, ${S.library.reduce((n, s) => n+s.files.length, 0)} volumi</p>
    <div class="acts col"><button id="scan">Cerca nuovi volumi</button><button id="folder">Cambia cartella</button><button id="out">Esci e cancella i dati da questo browser</button></div>`,
};
function found(){
  const q = query.trim().toLowerCase(), out = new Map();
  for (const s of S.library) if (!q || `${s.name} ${s.group}`.toLowerCase().includes(q)) out.set(s.group, [...(out.get(s.group) || []), s]);
  return [...out].map(([g, l]) => `${g ? `<h2>${esc(g)}</h2>` : ""}<div class="grid">${l.map(tile).join("")}</div>`).join("") || '<p class="hint">Nessun risultato.</p>';
}
function drawSheet(){
  const s = find(route.series), box = $("#sheet");
  box.classList.toggle("on", !!s);
  if (!s) return;
  const t = status(s), top = box.scrollTop;
  box.innerHTML = `<header><button data-back aria-label="Indietro">‹</button><h1></h1></header><div class="head">${cover(s.files[0])}<div><h3>${esc(s.name)}</h3><small>${t.done} di ${s.files.length} letti</small></div></div>
    <div class="acts">${t.next ? `<button class="pri" data-read="${esc(s.id)}">${t.started ? "Continua" : "Inizia"}: ${esc(t.next.name)}</button>` : ""}</div>` +
    s.files.map(f => `<div class="row ${progress.isDone(S.progress, f.id) ? "off" : ""}" data-file="${esc(f.id)}">${progress.isDone(S.progress, f.id) ? "✓" : f === t.next ? "▸" : ""}<span>${esc(f.name)}<small>${size(f.size)}${f === t.next && t.page ? ` · pagina ${t.page+1}` : ""}</small></span><button class="flat" data-more="${esc(f.id)}" aria-label="Altro">⋯</button></div>`).join("");
  box.scrollTop = top;
  watchCovers(box);
}
function render(){
  if (!S.library || trail) return;
  $("nav").hidden = false;
  document.querySelectorAll("nav button").forEach(b => b.classList.toggle("on", b.dataset.tab === route.tab));
  const y = scrollY;
  $("#app").innerHTML = VIEWS[route.tab](); scrollTo(0, y);
  watchCovers($("#app")); drawSheet();
}

/* Covers are made from the volumes, so only the ones that come into view are asked for. */
const files = () => new Map(S.library.flatMap(s => s.files.map(f => [f.id, f])));
const eye = new IntersectionObserver(seen => {
  for (const {target, isIntersecting} of seen) if (isIntersecting){
    eye.unobserve(target);
    const f = target.file;
    books.cover(f).then(url => { const i = new Image(); i.alt = ""; i.src = url; target.replaceChildren(i); }, () => { target.textContent = f.name; });
  }
}, {rootMargin:"200px"});
function watchCovers(box){
  const all = files();
  box.querySelectorAll("[data-cover]").forEach(c => { c.file = all.get(c.dataset.cover); if (c.file) eye.observe(c); });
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
    return reader.show(f, {page:t.next === f ? t.page : 0, rtl:S.progress.series[s.id]?.rtl ?? s.rtl});
  }
  if (reader.reading()){ reader.hide(); sync().catch(failed); }
  render();
  if (r.tab !== was.tab) scrollTo(0, 0);
  if (r.series !== was.series) $("#sheet").scrollTop = 0;
}
addEventListener("popstate", e => { if (S.library && !trail) follow(e.state || {tab:"home"}); });
const read = s => { const {next} = status(s); if (next) go({...route, series:s.id, file:next.id}); };

reader.setup({
  close: () => history.back(),
  // the route may already be another one when the reader hands over the last page
  page(f, p, n){ progress.reach(S.progress, seriesOf(f), f.id, p, n); changed(); },
  finished(f){
    const s = seriesOf(f);
    progress.finish(S.progress, s, f.id); changed();
    const {next} = status(s);
    return next ? [[`Prossimo: ${next.name}`, () => go({...route, file:next.id}, true)]] : [];
  },
  direction(rtl){ const s = find(route.series); S.progress.series[s.id] = {file:route.file, page:0, ...S.progress.series[s.id], t:Date.now(), rtl}; changed(); },
  failed: e => e instanceof LoginNeeded ? ["L'accesso a Google è scaduto: dura un'ora.", "Rinnova l'accesso", signIn] : [e.message],
});

$("nav").onclick = e => { const b = e.target.closest("[data-tab]"); if (b && b.dataset.tab !== route.tab) go({tab:b.dataset.tab}, true); };
$("#renew button").onclick = signIn;
$("#app").addEventListener("input", e => { if (e.target.id === "q"){ query = e.target.value; $("#found").innerHTML = found(); watchCovers($("#found")); } });
$("#app").addEventListener("click", async e => {
  const t = e.target.closest("[data-read],[data-series],#scan,#folder,#out");
  if (!t || !S.library || trail) return;
  if (t.dataset.read) return read(find(t.dataset.read));
  if (t.dataset.series) return go({...route, series:t.dataset.series});
  if (t.id === "scan") return scan().then(() => toast("Libreria aggiornata"), failed);
  if (t.id === "folder") return pick([{id:"root", name:"Il mio Drive"}]);
  if (await ask("Esco e cancello i dati da questo browser? I progressi già salvati restano nel tuo account Google.", [["Esci", 1, true], ["Annulla", null]])){
    await sync().catch(() => {});
    await forget(); location.reload();
  }
});
$("#sheet").addEventListener("click", async e => {
  const t = e.target.closest("[data-back],[data-read],[data-more],[data-file]"), s = find(route.series);
  if (!t) return;
  if ("back" in t.dataset) return history.back();
  if (t.dataset.read) return read(s);
  if (t.dataset.file) return go({...route, file:t.dataset.file});
  const f = s.files.find(x => x.id === t.dataset.more);
  const a = await ask(f.name, [["Segna letto fino a qui", "read"], ["Da leggere, da qui in poi", "unread"]]);
  if (a){ progress.mark(S.progress, s, f.id, a === "read"); changed(); render(); }
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return look();
  reader.flush();
  if (S.account && S.library) sync().catch(() => {});
});
start();

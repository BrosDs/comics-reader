// The page reader. It knows volumes and gestures; what happens around it is up to the callbacks of setup().
import * as books from "./books.js";
import {$, ask, asking} from "./ui.js";
import "./views.js";

const LINGER = 5;  // s on the last page that are worth recording
const SAVE = 1200;  // ms on a page before it counts as reached
const MAX_ZOOM = 6;
const NIGHTS = ["", "dim", "invert"];
const VIEWS = {page:["one", "Pagina singola (M)"], double:["pair", "Doppia pagina (M)"], scroll:["", "Scorrimento continuo (M)"]};
let view = VIEWS[localStorage.getItem("view")] ? localStorage.getItem("view") : localStorage.getItem("double") === "1" ? "double" : "page", night = localStorage.getItem("night") || "";
let offset = localStorage.getItem("offset") === "1", autoNext = localStorage.getItem("autonext") === "1";

let R = null, turnNo = 0, saveT, on = {};

/** Callbacks: close(), subtitle(owner), neighbour(d) -> file or undefined, open(file), page(owner, file, p, n, seconds), finished(owner, file, n, seconds) -> buttons [label, action], direction(owner, file, rtl), marks(owner, file) -> bookmarks {page, text}, mark(owner, file, page, text or null to remove), failed(error) -> [text, label, action]. */
export function setup(callbacks){ on = callbacks; }

export const reading = () => R;

const scrolling = () => view === "scroll";
const flow = globalThis.Views.flow($("#flow"), {load:n => books.page(n), page:scrolled, end:() => finish(autoNext), failed:e => on.failed(e)});
const strip = globalThis.Views.strip($("#strip"), {thumb:books.thumb, pick:n => go(n)});

export async function show(file, {page = 0, rtl = false, owner}){
  hide();
  const mine = R = {file, n:0, p:0, count:1, rtl, owner, clock:globalThis.Logic.clock()};
  $("#name").textContent = file.name; $("#sub").textContent = on.subtitle(owner); drawButtons(); $("#pos").textContent = ""; $("#end").classList.remove("on");
  $("#reader").className = "on ui"; drawDir(); wait("Apro il volume…");
  try{
    const n = await books.openBook(file);
    if (R !== mine) return;
    if (!n) throw new Error("nessuna pagina");
    R.n = n; $("#seek").max = n-1; strip.open(n);
    go(Math.min(page, n-1));
  }catch(e){ if (R === mine) trouble(e, () => show(file, {page, rtl, owner})); }
}

/** Close, recording the page in view. */
export function hide(){
  if (!R) return;
  leave(); R = null; turnNo++; flow.close(); strip.close(); $("#pickbox").hidden = true;
  $("#img").removeAttribute("src"); $("#img2").removeAttribute("src"); $("#img").alt = ""; $("#reader").className = "";
}

/* Record the page in view; when leaving, also the time spent on it since. */
function flush(leaving = false){
  clearTimeout(saveT);
  if (!R?.n || !R.dirty && !(leaving && !R.done && R.clock.held() >= LINGER)) return;
  R.dirty = false; on.page(R.owner, R.file, R.p, R.n, R.clock.take());
}
/** The page is hidden and the browser may be about to stop it, or the volume is being closed. */
export function leave(){ if (R){ R.clock.stop(); flush(true); } }
/** The page is back in view. */
export function back(){ R?.clock.tick(); }

function wait(text, label, act){
  const w = $("#wait");
  w.textContent = text || ""; w.classList.toggle("on", !!text);
  if (label){ const b = document.createElement("button"); b.className = "btn"; b.textContent = label; b.onclick = act; w.append(b); }
}
function trouble(e, retry){ const [text, label, act] = on.failed(e); wait(text, label || "Riprova", act || retry); }

async function go(p){
  if (!R?.n || p < 0) return;
  if (p >= R.n) return finish();
  const mine = ++turnNo;
  flush(); R.done = false;
  if (scrolling()){ R.failed = false; R.count = 1; wait(""); return flow.on() ? flow.jump(p) : flow.open(R.n, p); }
  R.p = p; R.failed = false; $("#seek").value = p; label(1);
  const slow = setTimeout(() => mine === turnNo && wait("Carico…"), 250);  // ms; no flicker on pages already here
  try{
    const first = await books.page(p), pair = await facing(p, first);
    if (mine !== turnNo) return;
    R.count = pair ? 2 : 1;
    $("#img").src = first.url; $("#img").alt = `Pagina ${p+1}`;
    if (pair) $("#img2").src = pair.url; else $("#img2").removeAttribute("src");
    $("#stage").classList.toggle("two", !!pair); label(R.count);
    zoom(1, 0, 0); wait(""); strip.start(); R.clock.tick();
    R.dirty = true; clearTimeout(saveT); saveT = setTimeout(flush, SAVE);
  }catch(e){ if (mine === turnNo){ R.failed = true; trouble(e, () => go(p)); } }
  finally{ clearTimeout(slow); }
}
/* The page in view while scrolling; recorded once it is there and the reader rests on it. */
function scrolled(p, loaded){
  if (!R) return;
  if (!loaded) flush();
  R.p = p; $("#seek").value = p; label(1);
  if (loaded){ strip.start(); R.clock.tick(); R.done = false; R.dirty = true; clearTimeout(saveT); saveT = setTimeout(flush, SAVE); }
}
/* The page to show beside p: respects cover offset toggle (`offset`). */
async function facing(p, first){
  if (view !== "double" || (!offset && p < 1) || p+1 >= R.n || first.wide || rd.clientWidth < rd.clientHeight) return null;
  const next = await books.page(p+1);
  return next.wide ? null : next;
}
function label(count){ $("#pos").textContent = `${R.p+1}${count > 1 ? `–${R.p+2}` : ""}/${R.n}`; $("#bar i").style.width = `${100*(R.p+count)/R.n}%`; drawMark(count); }
/* Bookmark on the page in view, or on the second of two. */
const marked = (count = R.count) => on.marks(R.owner, R.file).find(b => b.page >= R.p && b.page < R.p+count);
function drawMark(count){ const b = marked(count); $("#mark").classList.toggle("on", !!b); $("#mark").title = b?.text || "Segnalibro su questa pagina (B)";
  strip.mark(count > 1 ? [R.p, R.p+1] : [R.p], on.marks(R.owner, R.file).map(b => b.page));
}
async function bookmark(){
  if (!R?.n || asking()) return;
  const mine = R, b = marked(), page = b?.page ?? R.p;
  const a = await ask(`Segnalibro a pagina ${page+1}`, [["Salva", 1, true], ...(b ? [["Rimuovi", 0]] : []), ["Annulla", null]], b?.text || "");
  if (!a || a[0] === null) return;
  on.mark(mine.owner, mine.file, page, a[0] ? a[1] : null);
  if (R === mine) drawMark(R.count);
}
async function turn(d){
  if (!R || $("#end").classList.contains("on")) return;
  if (scrolling()) return flow.on() && flow.by(d*.9);
  if (R.failed) return go(R.p);
  if (d > 0) return go(R.p+R.count);
  const at = R.p;
  if (view === "double" && at > (offset ? 1 : 2)){
    const before = await books.page(at-2).catch(() => null);
    if (R?.p !== at) return;
    if (before && await facing(at-2, before).catch(() => null)) return R?.p === at && go(at-2);
  }
  go(at-1);
}

function finish(auto = false){
  if (!R?.n) return;
  clearTimeout(saveT); R.dirty = false; R.done = true; R.clock.tick();
  const actions = on.finished(R.owner, R.file, R.n, R.clock.take());
  if (auto && on.neighbour(1)) return on.open(on.neighbour(1));
  const box = $("#end").firstElementChild, title = document.createElement("b"), name = document.createElement("small");
  box.className = "box"; title.textContent = "Finito!"; name.textContent = R.file.name; box.replaceChildren(title, name);
  const buttons = [...actions, ["Torna all'ultima pagina", () => $("#end").classList.remove("on")], ["Chiudi", on.close]];
  buttons.forEach(([label, act], i) => { const b = document.createElement("button"); b.textContent = label; b.className = i ? "btn" : "btn pri"; b.onclick = act; box.append(b); });
  $("#end").classList.add("on");
}
function drawButtons(){
  const icon = document.createElement("i"), m = $("#mode");
  [icon.className, m.title] = VIEWS[view]; m.dataset.view = view; m.replaceChildren(scrolling() ? "⇅" : icon); $("#stage").hidden = scrolling(); $("#dir").hidden = scrolling();
  $("#offset").hidden = view !== "double"; $("#offset").classList.toggle("on", offset);
  $("#autonext").hidden = !scrolling(); $("#autonext").classList.toggle("on", autoNext);
  $("#night").textContent = {"":"☾", dim:"☾ notte", invert:"☾ inverti"}[night]; $("#stage").dataset.night = $("#flow").dataset.night = night;
  $("#prev").disabled = !on.neighbour(-1); $("#next").disabled = !on.neighbour(1);
}
function drawPicker(q = ""){
  const list = globalThis.Catalog ? globalThis.Catalog.filterItems(on.items?.(R.owner) || [], {q}) : (on.items?.(R.owner) || []);
  const box = $("#picklist");
  box.replaceChildren(...list.map(it => {
    const b = document.createElement("button");
    if (it.id === R.file.id) b.className = "cur"; else if (it.done) b.className = "done";
    b.textContent = `${it.id === R.file.id ? "▶ " : it.done ? "✓ " : "· "}${it.name}`;
    b.onclick = () => { $("#pickbox").hidden = true; on.open(it.file); };
    return b;
  }));
}
function togglePicker(){
  if (!R) return;
  const p = $("#pickbox"), show = p.hidden;
  p.hidden = !show;
  if (show){ rd.classList.add("ui"); $("#pickq").value = ""; drawPicker(""); $("#pickq").focus(); }
}
function drawDir(){ $("#dir").textContent = R.rtl ? "←" : "→"; $("#dir").title = R.rtl ? "Verso di lettura: da destra, manga (D)" : "Verso di lettura: da sinistra (D)"; $("#stage").classList.toggle("rtl", R.rtl); $("#seek").dir = $("#strip").dir = R.rtl ? "rtl" : "ltr"; }

/* --- Gestures: tap the sides or swipe to turn, tap the centre for the bars, pinch or double tap to zoom.
   While scrolling the browser moves the pages, and a tap anywhere is a tap on the centre --- */
let Z = {s:1, x:0, y:0}, G = null, tapT = 0, tapTimer;
const fingers = new Map(), rd = $("#reader");
function zoom(s, x, y){
  s = Math.max(1, Math.min(MAX_ZOOM, s));
  Z = {s, x:Math.min(0, Math.max(rd.clientWidth*(1-s), x)), y:Math.min(0, Math.max(rd.clientHeight*(1-s), y))};
  $("#stage").style.transform = `translate(${Z.x}px,${Z.y}px) scale(${s})`;
}
const zoomAt = (s, cx, cy) => { if (scrolling()) return flow.on() && flow.zoom(s, cx, cy); s = Math.max(1, Math.min(MAX_ZOOM, s)); zoom(s, cx-(cx-Z.x)*s/Z.s, cy-(cy-Z.y)*s/Z.s); };
const scale = () => scrolling() ? flow.scale() : Z.s;
const spread = () => { const [a, b] = [...fingers.values()]; return {d:Math.hypot(a.x-b.x, a.y-b.y), x:(a.x+b.x)/2, y:(a.y+b.y)/2}; };
rd.addEventListener("pointerdown", e => {
  if (e.target.closest(".rb,#end,#pickbox,button")) return;
  if (!$("#pickbox").hidden){ $("#pickbox").hidden = true; return; }
  if (!scrolling()) rd.setPointerCapture(e.pointerId);
  fingers.set(e.pointerId, {x:e.clientX, y:e.clientY});
  if (fingers.size === 1) G = {x:e.clientX, y:e.clientY, t:Date.now(), zx:Z.x, zy:Z.y, stop:flow.moving()};
  if (fingers.size === 2) G = {pinch:spread(), s:scale()};
});
rd.addEventListener("pointermove", e => {
  if (!fingers.has(e.pointerId) || !G) return;
  fingers.set(e.pointerId, {x:e.clientX, y:e.clientY});
  if (G.pinch && fingers.size === 2){ const n = spread(); zoomAt(G.s*n.d/G.pinch.d, n.x, n.y); }
  else if (!G.pinch && !scrolling() && Z.s > 1) zoom(Z.s, G.zx+e.clientX-G.x, G.zy+e.clientY-G.y);
});
function lift(e){
  if (!fingers.delete(e.pointerId) || !G || !R) return;
  if (G.pinch){ if (!fingers.size) G = null; return; }
  const dx = e.clientX-G.x, dy = e.clientY-G.y, dt = Date.now()-G.t, stop = G.stop;
  G = null;
  if (e.type === "pointercancel" || stop) return;
  if (Math.hypot(dx, dy) < 12 && dt < 400) return tap(e.clientX, e.clientY);  // px, ms
  if (!scrolling() && Z.s === 1 && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)*1.5) turn((dx < 0) !== R.rtl ? 1 : -1);
}
rd.addEventListener("pointerup", lift); rd.addEventListener("pointercancel", lift);
function tap(x, y){
  const side = scrolling() ? 0 : x < rd.clientWidth*.28 ? -1 : x > rd.clientWidth*.72 ? 1 : 0;
  if (side && Z.s === 1) return turn(R.rtl ? -side : side);
  if (Date.now()-tapT < 280){ clearTimeout(tapTimer); tapT = 0; return zoomAt(scale() > 1 ? 1 : 2.5, x, y); }
  tapT = Date.now(); tapTimer = setTimeout(() => { rd.classList.toggle("ui"); strip.focus(); }, 280);
}
rd.addEventListener("gesturestart", e => e.preventDefault());  // Safari zooms the whole page otherwise
const wide = () => rd.clientWidth >= rd.clientHeight;
let wasWide = wide();
addEventListener("resize", () => {
  zoom(1, 0, 0);
  if (!R || wasWide === wide()) return;
  wasWide = wide();
  if (R.n && view === "double" && !$("#end").classList.contains("on")) go(R.p);  // one page or two
});
const direction = () => { R.rtl = !R.rtl; drawDir(); on.direction(R.owner, R.file, R.rtl); };
const mode = () => {
  const all = Object.keys(VIEWS).filter(v => v !== "double" || rd.clientWidth > 699);  // px; two pages need room
  flush(); view = all[(all.indexOf(view)+1) % all.length]; localStorage.setItem("view", view);
  if (!scrolling()) flow.close();
  drawButtons(); if (R.n) go(R.p);
};
const nightLight = () => { night = NIGHTS[(NIGHTS.indexOf(night)+1) % NIGHTS.length]; localStorage.setItem("night", night); drawButtons(); };
const toggleOffset = () => { if (view !== "double") return; offset = !offset; localStorage.setItem("offset", offset ? "1" : "0"); drawButtons(); if (R?.n) go(R.p); };
const toggleAutoNext = () => { autoNext = !autoNext; localStorage.setItem("autonext", autoNext ? "1" : "0"); drawButtons(); };
const KEYS = {ArrowRight:() => turn(R.rtl && !scrolling() ? -1 : 1), ArrowLeft:() => turn(R.rtl && !scrolling() ? 1 : -1), " ":() => turn(1), PageDown:() => turn(1), PageUp:() => turn(-1),
  Escape:() => !$("#pickbox").hidden ? ($("#pickbox").hidden = true) : on.close(), d:direction, m:mode, o:toggleOffset, g:togglePicker, n:nightLight, b:bookmark};
addEventListener("keydown", e => {
  if (R && asking()){ if (e.key === "Escape") $("#ask").click(); return; }
  if (!R || e.ctrlKey || e.metaKey || e.altKey || (e.target.id === "seek" || e.target.id === "pickq") && e.key !== "Escape" || e.key === " " && e.target.matches("button")) return;
  const act = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (act){ e.preventDefault(); act(); }
});
rd.addEventListener("wheel", e => { if (scrolling() && !e.ctrlKey) return; if (R && Z.s > 1 && !e.ctrlKey) zoom(Z.s, Z.x-e.deltaX, Z.y-e.deltaY); else if (R && e.ctrlKey) zoomAt(scale()*Math.exp(-e.deltaY/200), e.clientX, e.clientY); e.preventDefault(); }, {passive:false});
$("#dir").onclick = direction; $("#mode").onclick = mode; $("#offset").onclick = toggleOffset; $("#autonext").onclick = toggleAutoNext; $("#night").onclick = nightLight; $("#mark").onclick = bookmark; $("#done").onclick = () => finish(false);
$("#pick").onclick = togglePicker; $("#ti").onclick = togglePicker; $("#pickq").oninput = e => drawPicker(e.target.value);
$("#prev").onclick = () => on.open(on.neighbour(-1)); $("#next").onclick = () => on.open(on.neighbour(1));
$("#close").onclick = () => on.close();
$("#seek").oninput = e => $("#pos").textContent = `${+e.target.value+1}/${R.n}`;
$("#seek").onchange = e => go(+e.target.value);

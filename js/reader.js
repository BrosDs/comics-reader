// The page reader. It knows volumes and gestures; what happens around it is up to the callbacks of setup().
import * as books from "./books.js";
import {$, ask, asking} from "./ui.js";

const SAVE = 1200;  // ms on a page before it counts as reached
const MAX_ZOOM = 6;
const NIGHTS = ["", "dim", "invert"];
let double = localStorage.getItem("double") === "1", night = localStorage.getItem("night") || "";

let R = null, turnNo = 0, saveT, on = {};

/** Callbacks: close(), subtitle(owner), neighbour(d) -> file or undefined, open(file), page(owner, file, p, n), finished(owner, file) -> buttons [label, action], direction(owner, file, rtl), marks(owner, file) -> bookmarks {page, text}, mark(owner, file, page, text or null to remove), failed(error) -> [text, label, action]. */
export function setup(callbacks){ on = callbacks; }

export const reading = () => R;

export async function show(file, {page = 0, rtl = false, owner}){
  hide();
  const mine = R = {file, n:0, p:0, count:1, rtl, owner};
  $("#name").textContent = file.name; $("#sub").textContent = on.subtitle(owner); drawButtons(); $("#pos").textContent = ""; $("#end").classList.remove("on");
  $("#reader").className = "on ui"; drawDir(); wait("Apro il volume…");
  try{
    const n = await books.openBook(file);
    if (R !== mine) return;
    if (!n) throw new Error("nessuna pagina");
    R.n = n; $("#seek").max = n-1;
    go(Math.min(page, n-1));
  }catch(e){ if (R === mine) trouble(e, () => show(file, {page, rtl, owner})); }
}

/** Close, recording the page in view. */
export function hide(){
  if (!R) return;
  flush(); R = null; turnNo++;
  $("#img").removeAttribute("src"); $("#img2").removeAttribute("src"); $("#img").alt = ""; $("#reader").className = "";
}

/** Record the page in view now: the browser may be about to stop the app. */
export function flush(){
  clearTimeout(saveT);
  if (R?.dirty){ R.dirty = false; on.page(R.owner, R.file, R.p, R.n); }
}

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
  flush();
  R.p = p; R.failed = false; $("#seek").value = p; label(1);
  const slow = setTimeout(() => mine === turnNo && wait("Carico…"), 250);  // ms; no flicker on pages already here
  try{
    const first = await books.page(p), pair = await facing(p, first);
    if (mine !== turnNo) return;
    R.count = pair ? 2 : 1;
    $("#img").src = first.url; $("#img").alt = `Pagina ${p+1}`;
    if (pair) $("#img2").src = pair.url; else $("#img2").removeAttribute("src");
    $("#stage").classList.toggle("two", !!pair); label(R.count);
    zoom(1, 0, 0); wait("");
    R.dirty = true; clearTimeout(saveT); saveT = setTimeout(flush, SAVE);
  }catch(e){ if (mine === turnNo){ R.failed = true; trouble(e, () => go(p)); } }
  finally{ clearTimeout(slow); }
}
/* The page to show beside p: never beside the cover or a spread. */
async function facing(p, first){
  if (!double || p < 1 || p+1 >= R.n || first.wide || rd.clientWidth < rd.clientHeight) return null;
  const next = await books.page(p+1);
  return next.wide ? null : next;
}
function label(count){ $("#pos").textContent = `${R.p+1}${count > 1 ? `–${R.p+2}` : ""}/${R.n}`; $("#bar i").style.width = `${100*(R.p+count)/R.n}%`; drawMark(count); }
/* Bookmark on the page in view, or on the second of two. */
const marked = (count = R.count) => on.marks(R.owner, R.file).find(b => b.page >= R.p && b.page < R.p+count);
function drawMark(count){ const b = marked(count); $("#mark").classList.toggle("on", !!b); $("#mark").title = b?.text || "Segnalibro su questa pagina (B)"; }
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
  if (R.failed) return go(R.p);
  if (d > 0) return go(R.p+R.count);
  const at = R.p;
  if (double && at > 2){
    const before = await books.page(at-2).catch(() => null);
    if (R?.p !== at) return;
    if (before && await facing(at-2, before).catch(() => null)) return R?.p === at && go(at-2);
  }
  go(at-1);
}

function finish(){
  if (!R?.n) return;
  clearTimeout(saveT); R.dirty = false;
  const box = $("#end").firstElementChild, title = document.createElement("b"), name = document.createElement("small");
  box.className = "box"; title.textContent = "Finito!"; name.textContent = R.file.name; box.replaceChildren(title, name);
  const buttons = [...on.finished(R.owner, R.file), ["Torna all'ultima pagina", () => $("#end").classList.remove("on")], ["Chiudi", on.close]];
  buttons.forEach(([label, act], i) => { const b = document.createElement("button"); b.textContent = label; b.className = i ? "btn" : "btn pri"; b.onclick = act; box.append(b); });
  $("#end").classList.add("on");
}
function drawButtons(){
  $("#mode").textContent = double ? "▯▯" : "▯"; $("#mode").title = double ? "Doppia pagina (M)" : "Pagina singola (M)";
  $("#night").textContent = {"":"☾", dim:"☾ notte", invert:"☾ inverti"}[night]; $("#stage").dataset.night = night;
  $("#prev").disabled = !on.neighbour(-1); $("#next").disabled = !on.neighbour(1);
}
function drawDir(){ $("#dir").textContent = R.rtl ? "←" : "→"; $("#dir").title = R.rtl ? "Verso di lettura: da destra, manga (D)" : "Verso di lettura: da sinistra (D)"; $("#stage").classList.toggle("rtl", R.rtl); $("#seek").dir = R.rtl ? "rtl" : "ltr"; }

/* --- Gestures: tap the sides or swipe to turn, tap the centre for the bars, pinch or double tap to zoom --- */
let Z = {s:1, x:0, y:0}, G = null, tapT = 0, tapTimer;
const fingers = new Map(), rd = $("#reader");
function zoom(s, x, y){
  s = Math.max(1, Math.min(MAX_ZOOM, s));
  Z = {s, x:Math.min(0, Math.max(rd.clientWidth*(1-s), x)), y:Math.min(0, Math.max(rd.clientHeight*(1-s), y))};
  $("#stage").style.transform = `translate(${Z.x}px,${Z.y}px) scale(${s})`;
}
const zoomAt = (s, cx, cy) => { s = Math.max(1, Math.min(MAX_ZOOM, s)); zoom(s, cx-(cx-Z.x)*s/Z.s, cy-(cy-Z.y)*s/Z.s); };
const spread = () => { const [a, b] = [...fingers.values()]; return {d:Math.hypot(a.x-b.x, a.y-b.y), x:(a.x+b.x)/2, y:(a.y+b.y)/2}; };
rd.addEventListener("pointerdown", e => {
  if (e.target.closest(".rb,#end,button")) return;
  rd.setPointerCapture(e.pointerId); fingers.set(e.pointerId, {x:e.clientX, y:e.clientY});
  if (fingers.size === 1) G = {x:e.clientX, y:e.clientY, t:Date.now(), zx:Z.x, zy:Z.y};
  if (fingers.size === 2) G = {pinch:spread(), s:Z.s};
});
rd.addEventListener("pointermove", e => {
  if (!fingers.has(e.pointerId) || !G) return;
  fingers.set(e.pointerId, {x:e.clientX, y:e.clientY});
  if (G.pinch && fingers.size === 2){ const n = spread(); zoomAt(G.s*n.d/G.pinch.d, n.x, n.y); }
  else if (!G.pinch && Z.s > 1) zoom(Z.s, G.zx+e.clientX-G.x, G.zy+e.clientY-G.y);
});
function lift(e){
  if (!fingers.delete(e.pointerId) || !G || !R) return;
  if (G.pinch){ if (!fingers.size) G = null; return; }
  const dx = e.clientX-G.x, dy = e.clientY-G.y, dt = Date.now()-G.t;
  G = null;
  if (e.type === "pointercancel") return;
  if (Math.hypot(dx, dy) < 12 && dt < 400) return tap(e.clientX, e.clientY);  // px, ms
  if (Z.s === 1 && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)*1.5) turn((dx < 0) !== R.rtl ? 1 : -1);
}
rd.addEventListener("pointerup", lift); rd.addEventListener("pointercancel", lift);
function tap(x, y){
  const side = x < rd.clientWidth*.28 ? -1 : x > rd.clientWidth*.72 ? 1 : 0;
  if (side && Z.s === 1) return turn(R.rtl ? -side : side);
  if (Date.now()-tapT < 280){ clearTimeout(tapTimer); tapT = 0; return zoomAt(Z.s > 1 ? 1 : 2.5, x, y); }
  tapT = Date.now(); tapTimer = setTimeout(() => rd.classList.toggle("ui"), 280);
}
rd.addEventListener("gesturestart", e => e.preventDefault());  // Safari zooms the whole page otherwise
addEventListener("resize", () => zoom(1, 0, 0));
const direction = () => { R.rtl = !R.rtl; drawDir(); on.direction(R.owner, R.file, R.rtl); };
const mode = () => { double = !double; localStorage.setItem("double", double ? "1" : ""); drawButtons(); go(R.p); };
const nightLight = () => { night = NIGHTS[(NIGHTS.indexOf(night)+1) % NIGHTS.length]; localStorage.setItem("night", night); drawButtons(); };
const KEYS = {ArrowRight:() => turn(R.rtl ? -1 : 1), ArrowLeft:() => turn(R.rtl ? 1 : -1), " ":() => turn(1), PageDown:() => turn(1), PageUp:() => turn(-1),
  Escape:() => on.close(), d:direction, m:mode, n:nightLight, b:bookmark};
addEventListener("keydown", e => {
  if (R && asking()){ if (e.key === "Escape") $("#ask").click(); return; }
  if (!R || e.ctrlKey || e.metaKey || e.altKey || e.target.id === "seek" && e.key !== "Escape" || e.key === " " && e.target.matches("button")) return;
  const act = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (act){ e.preventDefault(); act(); }
});
rd.addEventListener("wheel", e => { if (R && Z.s > 1 && !e.ctrlKey) zoom(Z.s, Z.x-e.deltaX, Z.y-e.deltaY); else if (R && e.ctrlKey) zoomAt(Z.s*Math.exp(-e.deltaY/200), e.clientX, e.clientY); e.preventDefault(); }, {passive:false});
$("#dir").onclick = direction; $("#mode").onclick = mode; $("#night").onclick = nightLight; $("#mark").onclick = bookmark; $("#done").onclick = finish;
$("#prev").onclick = () => on.open(on.neighbour(-1)); $("#next").onclick = () => on.open(on.neighbour(1));
$("#close").onclick = () => on.close();
$("#seek").oninput = e => $("#pos").textContent = `${+e.target.value+1}/${R.n}`;
$("#seek").onchange = e => go(+e.target.value);

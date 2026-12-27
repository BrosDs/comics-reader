// The page reader. It knows volumes and gestures; what happens around it is up to the callbacks of setup().
import * as books from "./books.js";
import {$} from "./ui.js";

const SAVE = 1200;  // ms on a page before it counts as reached
const MAX_ZOOM = 6;

let R = null, turnNo = 0, saveT, on = {};

/** Callbacks: close(), page(file, p, n), finished(file) -> buttons [label, action], direction(rtl), failed(error) -> [text, label, action]. */
export function setup(callbacks){ on = callbacks; }

export const reading = () => R;

export async function show(file, {page = 0, rtl = false}){
  hide();
  const mine = R = {file, n:0, p:0, rtl};
  $("#name").textContent = file.name; $("#pos").textContent = ""; $("#end").classList.remove("on");
  $("#reader").className = "on ui"; drawDir(); wait("Apro il volume…");
  try{
    const n = await books.openBook(file);
    if (R !== mine) return;
    if (!n) throw new Error("nessuna pagina");
    R.n = n; $("#seek").max = n-1;
    go(Math.min(page, n-1));
  }catch(e){ if (R === mine) trouble(e, () => show(file, {page, rtl})); }
}

/** Close, recording the page in view. */
export function hide(){
  if (!R) return;
  flush(); R = null; turnNo++;
  $("#img").removeAttribute("src"); $("#img").alt = ""; $("#reader").className = "";
}

/** Record the page in view now: the browser may be about to stop the app. */
export function flush(){
  clearTimeout(saveT);
  if (R?.dirty){ R.dirty = false; on.page(R.file, R.p, R.n); }
}

function wait(text, label, act){
  const w = $("#wait");
  w.textContent = text || ""; w.classList.toggle("on", !!text);
  if (label){ const b = document.createElement("button"); b.textContent = label; b.onclick = act; w.append(b); }
}
function trouble(e, retry){ const [text, label, act] = on.failed(e); wait(text, label || "Riprova", act || retry); }

async function go(p){
  if (!R?.n || p < 0) return;
  if (p >= R.n) return finish();
  const mine = ++turnNo;
  flush();
  R.p = p; R.failed = false; $("#seek").value = p; $("#pos").textContent = `${p+1}/${R.n}`;
  const slow = setTimeout(() => mine === turnNo && wait("Carico…"), 250);  // ms; no flicker on pages already here
  try{
    const {url} = await books.page(p);
    if (mine !== turnNo) return;
    $("#img").src = url; $("#img").alt = `Pagina ${p+1}`; zoom(1, 0, 0); wait("");
    R.dirty = true; clearTimeout(saveT); saveT = setTimeout(flush, SAVE);
  }catch(e){ if (mine === turnNo){ R.failed = true; trouble(e, () => go(p)); } }
  finally{ clearTimeout(slow); }
}
function turn(d){ if (R && !$("#end").classList.contains("on")) go(R.failed ? R.p : R.p+d); }

function finish(){
  clearTimeout(saveT); R.dirty = false;
  const box = $("#end").firstElementChild, title = document.createElement("b"), name = document.createElement("small");
  title.textContent = "Finito!"; name.textContent = R.file.name; box.replaceChildren(title, name);
  const buttons = [...on.finished(R.file), ["Torna all'ultima pagina", () => $("#end").classList.remove("on")], ["Chiudi", on.close]];
  buttons.forEach(([label, act], i) => { const b = document.createElement("button"); b.textContent = label; b.className = i ? "" : "pri"; b.onclick = act; box.append(b); });
  $("#end").classList.add("on");
}
function drawDir(){ $("#dir").textContent = R.rtl ? "← manga" : "comics →"; $("#seek").dir = R.rtl ? "rtl" : "ltr"; }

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
addEventListener("keydown", e => {
  if (!R || !["ArrowLeft", "ArrowRight"].includes(e.key) || e.target.id === "seek") return;
  turn((e.key === "ArrowRight") !== R.rtl ? 1 : -1);
});
$("#dir").onclick = () => { R.rtl = !R.rtl; drawDir(); on.direction(R.rtl); };
$("#close").onclick = () => on.close();
$("#seek").oninput = e => $("#pos").textContent = `${+e.target.value+1}/${R.n}`;
$("#seek").onchange = e => go(+e.target.value);

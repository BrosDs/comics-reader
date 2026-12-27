// Choice of the comics folder: a dialog over the current screen.
import * as drive from "./drive.js";
import {$, esc} from "./ui.js";

const PLACES = [{id:"root", name:"Il mio Drive"}, {id:"", name:"Condivisi con me"}];
let on = {}, trail = [], turn = 0;

/** Callbacks: use(folder), cancel() or null when a folder must be chosen, failed(error). */
export function open(callbacks){
  on = callbacks;
  $("#picker").innerHTML = `<div class="box"><h2>Scegli la cartella dei fumetti</h2><p class="hint">Aprila e premi «Usa questa cartella». Leggo i file CBZ che contiene, anche nelle sottocartelle.</p>
    <div class="seg">${PLACES.map((p, i) => `<button class="btn sm" data-place="${i}">${p.name}</button>`).join("")}</div><div class="crumbs"></div><div class="list"></div><div class="foot">${on.cancel ? "<button class=\"btn\" data-cancel>Annulla</button>" : ""}<button class="btn pri" data-use disabled>Usa questa cartella</button></div></div>`;
  $("#picker").classList.add("on");
  show([PLACES[0]]);
}
export const close = () => { turn++; $("#picker").classList.remove("on"); };
export const isOpen = () => $("#picker").classList.contains("on");

async function show(t){
  const mine = ++turn, list = $("#picker .list");
  trail = t;
  $("#picker .crumbs").innerHTML = t.map((f, i) => i < t.length-1 ? `<button data-up="${i}">${esc(f.name)}</button><span>›</span>` : `<b>${esc(f.name)}</b>`).join("");
  $("#picker").querySelectorAll("[data-place]").forEach(b => b.classList.toggle("on", PLACES[b.dataset.place] === t[0]));
  $("#picker [data-use]").disabled = t.length < 2;
  list.classList.add("busy");  // the old list stays, dimmed, until the new one is here
  try{
    const folders = await drive.subfolders(t.at(-1).id);
    if (mine !== turn) return;
    list.innerHTML = folders.map((f, i) => `<button class="folder" data-in="${i}"><svg viewBox="0 0 20 16" aria-hidden="true"><path d="M1 3a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2z"/></svg><span>${esc(f.name)}</span></button>`).join("") || `<p class="hint">${t.length > 1 ? "Nessuna sottocartella." : "Nessuna cartella."}</p>`;
    list.scrollTop = 0; list.folders = folders;
  }catch(e){
    if (mine !== turn) return;
    list.innerHTML = `<p class="hint">${esc(e.message === "login" ? "L'accesso a Google è scaduto." : e.message)}</p>`;
    on.failed(e);
  }finally{ if (mine === turn) list.classList.remove("busy"); }
}
$("#picker").addEventListener("click", e => {
  const b = e.target.closest("button");
  if (e.target === $("#picker") || b && "cancel" in b.dataset) return on.cancel?.();
  if (!b) return;
  if (b.dataset.place) show([PLACES[b.dataset.place]]);
  else if (b.dataset.in) show([...trail, $("#picker .list").folders[b.dataset.in]]);
  else if (b.dataset.up) show(trail.slice(0, +b.dataset.up+1));
  else if ("use" in b.dataset) on.use(trail.at(-1));
});

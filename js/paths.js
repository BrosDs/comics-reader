// Reading paths: a map with one column per lane and hubs across all of them, or a list.
import {cover} from "./covers.js";
import {esc} from "./ui.js";

export const NAMES = {"da-procurare":"da procurare", "da-leggere":"da leggere", "in-lettura":"in lettura", "in-pari":"in pari", "in-pausa":"in pausa", "letto":"letto", "abbandonato":"abbandonato", "non-in-libreria":"non in libreria"};
const wide = matchMedia("(min-width:700px)");
const COLUMN = () => wide.matches ? 210 : 100, GAP = () => wide.matches ? 44 : 20;  // px, the least width of a lane and the space between two
const stored = (k, d) => { try{ return JSON.parse(localStorage.getItem(k)) ?? d; }catch{ return d; } };
const keep = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const mode = () => stored("mapmode", "map");
const scrolls = new Map();
let paths = [], find;

export const pill = s => `<span class="pill st-${esc(s)}">${esc(NAMES[s] || s)}</span>`;
const laneOf = (p, s) => p.corsie.find(c => c.id === s.corsia) || {nome:s.corsia || "", tinta:215};
const readable = (p, s) => { const h = find(s.note_id); return h?.files.length && s.stato !== "letto" ? `<button class="btn sm pri" data-read="${esc(h.id)}">▶ Leggi</button>` : ""; };
const link = s => find(s.note_id) ? `data-series="${esc(s.note_id)}" role="button" tabindex="0"` : "";
function advice(p, s){  // recommended steps still unread
  const l = (s.meglio_dopo || []).map(id => p.passi.find(x => x.id === id)).filter(x => x && !["letto", "abbandonato"].includes(x.stato));
  return l.length ? `Meglio dopo: ${l.map(x => x.titolo).join(", ")}.` : "";
}

/** The page, from the result of cards.pathStates(); `finder` gives the series of a card. */
export function view(list, finder){
  paths = list; find = finder;
  return `<p class="muted">Ordine di lettura tra saghe e testate diverse. I passi evidenziati sono quelli che puoi iniziare adesso.</p>` + paths.map((p, k) =>
    `<div class="path"><div class="hd"><b>${esc(p.nome)}</b><span class="muted">${esc(p.editore)}</span><span class="muted">${p.done}/${p.tot} letti</span>
      ${p.corsie.length ? `<span class="seg">${[["map", "Mappa"], ["list", "Lista"]].map(([m, l]) => `<button data-mapmode="${m}" class="btn sm ${mode() === m ? "on" : ""}">${l}</button>`).join("")}</span>` : ""}</div>
      <div class="prog"><i data-w="${p.tot ? 100*p.done/p.tot : 0}"></i></div><div class="muted desc">${esc(p.descrizione)}</div>
      ${p.corsie.length && mode() === "map" ? mapHTML(p, k) : listHTML(p)}</div>`).join("");
}
export const setMode = m => keep("mapmode", m);

function listHTML(p){
  return `<ol class="steps">${p.passi.map((s, i) => {
    const c = laneOf(p, s), lane = p.corsie.length && (!i || p.passi[i-1].corsia !== s.corsia) ? `<li class="lane" data-h="${c.tinta}">${esc(c.nome)}</li>` : "", text = [s.nota, advice(p, s)].filter(Boolean).join(" "), here = find(s.note_id);
    return `${lane}<li class="${esc(s.stato)} ${p.nexts.includes(s.i) ? "next" : ""}" ${link(s)}><span class="knot"></span>${cover(here && (here.cover || here.files[0]), s.titolo)}<div class="sb"><span class="st">${esc(s.titolo)}</span>${s.facoltativo ? "<small>facoltativo</small>" : ""}${pill(s.stato)}${readable(p, s)}${text ? `<span class="nt">${esc(text)}</span>` : ""}</div></li>`; }).join("")}</ol>`;
}
function nodeHTML(p, s){
  const next = p.nexts.includes(s.i), here = find(s.note_id), soft = advice(p, s), label = next ? (here?.files.length ? "Puoi iniziare" : "Prossimo") : s.facoltativo ? "Facoltativo" : "", tip = [s.titolo, s.nota, advice(p, s)].filter(Boolean).join("\n");
  return `<div class="node ${esc(s.stato)} ${next ? "next" : ""} ${s.facoltativo ? "opt" : ""} ${s.snodo ? "hub" : ""}" data-h="${laneOf(p, s).tinta}" data-node="${esc(s.id)}" title="${esc(tip)}" ${link(s)}>
    ${cover(here && (here.cover || here.files[0]), s.titolo)}<div class="cap">${label ? `<span class="now">${label}</span>` : ""}<span class="st">${esc(s.titolo)}</span>${s.nota ? `<span class="nt">${esc(s.nota)}</span>` : ""}${soft ? `<span class="nt">${esc(soft)}</span>` : ""}<div class="nrow">${pill(s.stato)}${readable(p, s)}</div></div></div>`;
}
function mapHTML(p, k){
  const blocks = [[]];  // lanes between two hubs share a block; a hub is a block of its own
  for (const s of p.passi){
    if (s.snodo){ blocks.push(s, []); continue; }
    const b = blocks.at(-1);
    let l = b.find(x => x.id === s.corsia);
    if (!l) b.push(l = {id:s.corsia, c:laneOf(p, s), steps:[]});
    l.steps.push(s);
  }
  const cols = Math.max(1, ...blocks.filter(Array.isArray).map(b => b.length));
  return `<div class="mapwrap" data-scroll="${k}"><div class="map" data-map="${k}" data-mw="${cols*COLUMN()+(cols-1)*GAP()}"><svg aria-hidden="true"></svg>${blocks.map(b =>
    Array.isArray(b) ? `<div class="mblock">${b.map(l => `<div class="mlane"><div class="mhead" data-h="${l.c.tinta}">${esc(l.c.nome)}</div>${l.steps.map(s => nodeHTML(p, s)).join("")}</div>`).join("")}</div>`
      : `<div class="mhub">${nodeHTML(p, b)}</div>`).join("")}</div></div>
    <div class="legend"><span><i></i>viene dopo</span><span><i class="opt"></i>facoltativo</span><span><i class="soft"></i>meglio dopo, non necessario</span></div>`;
}
function draw(el){
  const p = paths[+el.dataset.map], o = el.getBoundingClientRect(), box = {}, svg = el.querySelector("svg");
  if (!p || !o.width) return;
  el.querySelectorAll("[data-node]").forEach(x => { const r = x.getBoundingClientRect();
    box[x.dataset.node] = {l:r.left-o.left, r:r.right-o.left, t:r.top-o.top, b:r.bottom-o.top, x:(r.left+r.right)/2-o.left, y:(r.top+r.bottom)/2-o.top, hub:x.classList.contains("hub")}; });
  svg.replaceChildren();
  const line = (d, kind, hue) => { const l = document.createElementNS("http://www.w3.org/2000/svg", "path"); l.setAttribute("d", d); l.setAttribute("class", kind); l.style.setProperty("--h", hue); svg.append(l); };
  for (const s of p.passi){
    const b = box[s.id]; if (!b) continue;
    for (const id of s.dopo){
      const a = box[id]; if (!a) continue;
      const x1 = a.hub ? b.x : a.x, x2 = b.hub ? a.x : b.x, my = (a.b+b.t)/2;  // links meet a hub straight, wherever the lane is
      line(`M${x1} ${a.b}${x1 === x2 ? "" : `V${my}H${x2}`}V${b.t}`, s.facoltativo ? "opt" : "", laneOf(p, s.snodo ? p.passi.find(x => x.id === id) : s).tinta);
    }
    for (const id of s.meglio_dopo || []){
      const a = box[id]; if (!a) continue;
      const right = a.x < b.x, gx = right ? b.l-GAP()/2 : b.r+GAP()/2;
      line(`M${right ? a.r : a.l} ${a.y}H${gx}V${b.y}H${right ? b.l : b.r}`, "soft", 0);
    }
  }
}
const resized = new ResizeObserver(l => l.forEach(e => draw(e.target)));

/** After the page is in the document: draw the links and follow the folding of the paths. */
export function bind(){
  resized.disconnect();
  document.querySelectorAll("[data-map]").forEach(el => resized.observe(el));
  document.querySelectorAll("[data-scroll]").forEach(el => { const k = el.dataset.scroll; el.scrollLeft = scrolls.get(k) || 0; el.onscroll = () => scrolls.set(k, el.scrollLeft); });
}

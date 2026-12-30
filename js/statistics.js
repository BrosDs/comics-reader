// The page of the statistics. With the Splash desktop app they are the same it shows; without, they come from the days
// and the finished volumes kept with the progress.
import * as outbox from "./outbox.js";
import {isDone, readInSplash, status} from "./progress.js";
import {S, boxes} from "./store.js";
import {esc} from "./ui.js";

const OWNER = "principale";  // id of the owner among the profiles of the desktop app
const {Logic, Views} = globalThis;

/** Base of Logic.tally() out of the progress alone. */
export function fromProgress(p){
  const giorni = {}, finiti = Object.entries(p.done).filter(([, e]) => e.read && e.n !== undefined).map(([item, e]) => ({t:e.t/1000, id:e.s, item, n:e.n})).sort((a, b) => b.t-a.t);
  for (const [k, e] of Object.entries(p.days || {})){
    const d = giorni[k.split(" ")[0]] ||= [0, 0, 0];
    d[0] += e.pages; d[1] += e.files; d[2] += e.sec/60;
  }
  const first = Object.keys(giorni).sort()[0];
  return {giorni, finiti, dal:first && new Date(first+"T12:00").getTime()/1000};
}

function numbers(stateOf){
  if (S.cards?.mine){
    // what was read here and has not left yet counts too: the exchange is tried on copies
    const [own, ...others] = boxes(), p = structuredClone(S.progress), b = structuredClone(own);
    outbox.collect(p, S.library, b, readInSplash, S.profile);
    return Logic.stats(S.cards.snap, b, others, S.profile || OWNER);
  }
  const d = Logic.tally(fromProgress(S.progress), []), cards = S.library.map(s => {
    const t = status(S.progress, s), known = s.files.map(f => S.progress.done[f.id]?.n).filter(Boolean);
    return {id:s.id, stato:stateOf(s), pagine:known.length ? known.reduce((x, y) => x+y, 0)/known.length : s.note?.pagine, marked:s.files.map(f => ({kind:"other", done:!t.next || isDone(S.progress, f.id)}))};
  });
  return {...d, estimates:Logic.estimates(cards, d.rate)};
}

let days = [];
/** HTML of the page; `find` gives the series with an id. */
export function view(find, stateOf){
  const d = numbers(stateOf);
  days = d.days;
  if (!d.since) return '<div class="empty">Ancora nessun dato. Le statistiche partono dalla prossima lettura.</div>';
  const date = (t, o = {day:"numeric", month:"short"}) => new Date(t*1000).toLocaleDateString("it-IT", o);
  const left = e => e.days === null ? "—" : e.days < 1 ? "meno di un giorno" : `~${Math.ceil(e.days)} ${Math.ceil(e.days) === 1 ? "giorno" : "giorni"}`;
  const file = e => find(e.id)?.files.find(f => f.id === e.item)?.name || String(e.item).split("/").pop().replace(/\.\w+$/, "");
  const cells = [[d.streak, d.streak === 1 ? "giorno di fila" : "giorni di fila"], [d.week_pages, "pagine in 7 giorni"], [Views.minutes(d.week_min), "di lettura in 7 giorni"], [d.month_files, "file finiti in 30 giorni"], [String(d.rate).replace(".", ","), "pagine al giorno"], [d.total_pages, "pagine in tutto"]];
  const series = (id, more = "") => { const s = find(id); return `<tr ${s ? `data-series="${esc(id)}"` : ""}><td><b>${esc(s?.name || "—")}</b></td>${more}</tr>`; };
  return `<div class="stats">${cells.map(([v, l]) => `<div class="stat"><div class="v">${v}</div><div class="l">${l}</div></div>`).join("")}</div>
    <h2>Pagine lette al giorno · ultimi 30 giorni</h2><div id="daily"></div>
    <p class="faint">Conta le pagine lette ${S.cards?.mine ? "su PC, telefono e sito" : "qui"} dal ${date(d.since, {day:"numeric", month:"long", year:"numeric"})}.</p>` +
    (d.estimates.length ? `<h2>Quanto manca, al ritmo attuale</h2><table class="wrap"><thead><tr><th class="w-t">Serie</th><th class="num">File</th><th class="num">Pagine</th><th>Tempo</th></tr></thead><tbody>${d.estimates.map(e => series(e.id, `<td class="num">${e.files}</td><td class="num">~${e.pages}</td><td>${left(e)}</td>`)).join("")}</tbody></table>` : "") +
    (d.history.length ? `<h2>Finiti di recente</h2><table class="wrap"><thead><tr><th class="w-t">Serie</th><th>File</th><th class="w-st">Quando</th></tr></thead><tbody>${d.history.map(e => series(e.id, `<td>${esc(file(e))}</td><td class="faint">${date(e.t)}</td>`)).join("")}</tbody></table>` : "");
}
/** Draw the chart, once the page is in place or its width changes. */
export function draw(){ const box = document.querySelector("#daily"); if (box) Views.daily(box, days); }

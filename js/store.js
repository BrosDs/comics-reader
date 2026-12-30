// Data kept in this browser, separately for each Google account, and the exchange of the progress with Drive.
import {canWrite} from "./auth.js";
import * as drive from "./drive.js";
import * as outbox from "./outbox.js";
import {empty, merge, readInSplash, same} from "./progress.js";

/* Every profile of the desktop app has its own progress; the owner's file is also that of who has no desktop app. */
const FILE = () => S.profile ? `progress-${S.profile}.json` : "progress.json";
const LOCAL = () => S.profile ? `progress-${S.profile}` : "progress";
const DELAY = 4000;  // ms between the last change and the upload

let db, timer, running = Promise.resolve();

/** Account in use, its library, the folder it was read from, the series by folder, the data of Splash, what the
    other devices read, the profile of Splash in use ("" for the owner) and the progress. */
export const S = {others:[], profile:"", account:null, library:null, scanned:null, folders:null, cards:null, progress:empty()};

const ask = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function table(mode){
  if (!db){
    const r = indexedDB.open("comics-reader", 2);
    r.onupgradeneeded = () => {  // everything in it can be read again from Drive
      if (r.result.objectStoreNames.contains("kv")) r.result.deleteObjectStore("kv");
      r.result.createObjectStore("kv");
    };
    db = await ask(r);
  }
  return db.transaction("kv", mode).objectStore("kv");
}
const key = k => `${S.account.id}/${k}`;
/** Value kept for this account, or undefined. */
export const get = async k => ask((await table("readonly")).get(key(k)));
export const put = async (k, v) => ask((await table("readwrite")).put(v, key(k)));
export const del = async k => ask((await table("readwrite")).delete(key(k)));

/** Load what this browser knows of the last account. */
export async function open(){
  try{ S.account = JSON.parse(localStorage.getItem("account")); }catch{ S.account = null; }
  if (S.account) await load();
}
async function load(){
  S.profile = localStorage.getItem(key("profile")) || "";
  try{ S.progress = {...empty(), ...JSON.parse(localStorage.getItem(key(LOCAL())))}; }catch{ S.progress = empty(); }
  const kept = await get("library").catch(() => null);
  S.folders = kept?.series || null; S.scanned = kept?.root || null;
  S.cards = await get("cards").catch(() => null) || null;
  S.others = await get("others").catch(() => null) || [];
}

/** After a sign-in: switch to that account. */
export async function useAccount(a){
  localStorage.setItem("account", JSON.stringify(a));
  S.account = a;
  await load();
}

/** Remove every trace of the reader from this browser. */
export async function forget(){
  clearTimeout(timer);
  localStorage.clear();
  db?.close(); db = null;
  await ask(indexedDB.deleteDatabase("comics-reader"));
}

const keep = () => localStorage.setItem(key(LOCAL()), JSON.stringify(S.progress));

/** Keep a change of the progress here at once, and on Drive shortly after. */
export function changed(){
  keep();
  clearTimeout(timer);
  timer = setTimeout(() => sync().catch(() => {}), DELAY);  // sent with the next change or at the next start
}

/* The queue is read and written at once, never kept in memory: another tab may be using it. */
const mail = () => { try{ return JSON.parse(localStorage.getItem(key("outbox"))) || outbox.box(); }catch{ return outbox.box(); } };
const keepMail = b => localStorage.setItem(key("outbox"), JSON.stringify(b));
function queue(){
  const b = mail();
  S.progress = structuredClone(S.progress);  // the copy before the exchange stays as it was
  if (outbox.collect(S.progress, S.library, b, readInSplash, S.profile)){ keepMail(b); keep(); }
}
/** Name of this browser among the devices of the account. */
export function device(){
  const b = mail();
  if (!localStorage.getItem(key("outbox"))) keepMail(b);
  return b.device;
}
/** Queues of all devices, this one with its latest events. */
export function boxes(){
  const own = mail();
  return [own, ...S.others.map(o => o.box).filter(b => b.device !== own.device)];
}
/** Change profile: what was read goes out first, then the page starts again. */
export async function setProfile(id){
  await sync().catch(() => {});
  const root = S.progress.root;
  if (id) localStorage.setItem(key("profile"), id); else localStorage.removeItem(key("profile"));
  S.profile = id;
  let p; try{ p = JSON.parse(localStorage.getItem(key(LOCAL()))); }catch{ p = null; }
  S.progress = {...empty(), ...p, root};  // the folder is the same for everybody
  keep(); location.reload();
}
/* Leave the queue in the folder of the desktop app; what fails is sent with the next exchange. */
const deliver = () => navigator.locks.request("outbox", async () => {
  const b = mail(), k = key("outbox"), name = `splash-telefono-${b.device}.json`;
  if (b.sent === b.last) return;
  outbox.prune(b, S.cards.snap.ricevuti || {});
  const data = {device:b.device, events:b.events}, refused = e => { if (![403, 404].includes(e.status)) throw e; };
  let id = b.file && await drive.save(name, b.file, data).catch(refused);
  id ||= await drive.save(name, null, data, S.cards.folder).catch(refused);
  id ||= await drive.save(name, null, data, "root");  // Splash looks there too
  const now = JSON.parse(localStorage.getItem(k));
  if (!now) return;  // signed out in the meantime
  localStorage.setItem(k, JSON.stringify({...now, file:id, sent:b.last, events:now.events.filter(e => e.i > b.last || b.events.some(x => x.i === e.i))}));
});

/** Merge with the copy on Drive, both ways; one exchange at a time. Resolves to true when news came from Drive. */
export function sync(){
  clearTimeout(timer);
  const next = running.catch(() => {}).then(async () => {
    const id = S.account.id, files = await drive.privateFiles(FILE()), good = files.filter(f => f.data?.v === 1);
    // two devices may both have created the file: read them all, write the oldest
    const remote = good.reduce((p, f) => merge(p, f.data), empty());
    if (S.account?.id !== id) return false;
    const before = S.progress;
    S.progress = merge(before, remote);
    const news = !same(before, S.progress), linked = S.cards?.mine && S.library && canWrite();
    if (linked) queue();
    keep();
    if (!same(S.progress, good[0]?.data || empty())) await drive.save(FILE(), (good[0] || files[0])?.id, S.progress);
    if (linked) await deliver();
    return news;
  });
  running = next;
  return next;
}

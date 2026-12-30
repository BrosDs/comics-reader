// Volumes kept in this browser, to read without network. Downloads go in pieces and resume where they stopped; they run
// only while the site is open.
import {LoginNeeded} from "./auth.js";
import * as drive from "./drive.js";
import {del, get, put} from "./store.js";

const PIECE = 2 << 20;  // bytes in one record of the database
const REQUEST = 4*PIECE;  // bytes asked to Drive at once

let index = {}, now = null, halted = false, on = {changed(){}, failed(){}};
const pieceKey = (id, k) => `vol/${id}/${k}`;
const keep = () => put("offline", index);

/** Callbacks: changed() after every piece, failed(error) when the downloads stop. */
export function setup(callbacks){ on = callbacks; }

/** Read the list of this account: {<file id>: {name, size, v, got, error?}}. */
export async function load(){ index = await get("offline").catch(() => null) || {}; }

export const list = () => index;
export const current = () => now;
/** Whether a volume can be read without network. */
export const saved = id => index[id]?.got === index[id]?.size && !!index[id];
export const pending = () => Object.keys(index).filter(id => !saved(id) && !index[id].error);

/** Queue some volumes and start. */
export async function add(files){
  for (const f of files){
    const old = index[f.id];
    if (old && old.v !== f.v) await remove(f.id);  // replaced on Drive
    index[f.id] = {got:0, ...index[f.id], name:f.name, size:f.size, v:f.v};
    delete index[f.id].error;
  }
  await keep(); on.changed();
  navigator.storage?.persist?.().catch(() => {});  // the browser may still refuse
  return run();
}

/** Delete a volume, or give up its download. */
export async function remove(id){
  const o = index[id];
  if (!o) return;
  delete index[id]; await keep();
  for (let k = 0; k*PIECE < o.size; k++) await del(pieceKey(id, k));
}

/** Try again what failed and go on with the rest. */
export function resume(){
  for (const o of Object.values(index)) delete o.error;
  return run();
}

/** Stop for good: the data are about to be deleted. */
export function halt(){ halted = true; }

/* One tab at a time downloads. */
const run = () => pending().length && navigator.onLine ? navigator.locks.request("offline", {ifAvailable:true}, l => l && work()) : null;
async function work(){
  const awake = await navigator.wakeLock?.request("screen").catch(() => null);  // iOS stops the page with the screen
  try{
    for (let id; !halted && (id = pending()[0]); ){
      now = id;
      try{ await fetchVolume(id); }
      catch(e){
        if (halted) return;
        if (e instanceof LoginNeeded || !navigator.onLine) return on.failed(e);
        const full = e.name === "QuotaExceededError";
        if (index[id]) index[id].error = full ? "Spazio finito in questo browser" : e.message;
        await keep().catch(() => {});
        if (full) return on.failed(new Error("Spazio finito: togli qualche volume scaricato."));
      }
    }
  }finally{ now = null; awake?.release().catch(() => {}); if (!halted) on.changed(); }
}
async function fetchVolume(id){
  for (let o; !halted && (o = index[id]) && o.got < o.size; ){
    const from = o.got, data = await drive.bytes(id, from, Math.min(REQUEST, o.size-from));
    for (let at = 0; at < data.length; at += PIECE) await put(pieceKey(id, (from+at)/PIECE), data.slice(at, at+PIECE));
    if (index[id] !== o){  // removed in the meantime
      for (let at = 0; at < data.length; at += PIECE) await del(pieceKey(id, (from+at)/PIECE));
      return;
    }
    o.got = from+data.length; await keep(); on.changed();
  }
}

/** Function reading [from, from+length) of a volume kept here, or null. */
export function reader(file){
  if (!saved(file.id) || navigator.onLine && index[file.id].v !== file.v) return null;
  const {size} = index[file.id];
  return async (from, length) => {
    const end = Math.min(size, from+length), out = new Uint8Array(end-from);
    for (let k = Math.floor(from/PIECE); k*PIECE < end; k++){
      const piece = await get(pieceKey(file.id, k));
      if (!piece) throw new Error("Il volume scaricato è incompleto: toglilo e scaricalo di nuovo.");
      const start = Math.max(from, k*PIECE);
      out.set(piece.subarray(start-k*PIECE, Math.min(end, (k+1)*PIECE)-k*PIECE), start-from);
    }
    return out;
  };
}

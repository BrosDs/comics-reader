// Client of the Google Drive v3 API: reads the user's files, writes the private folder of the app and the file for the desktop app.
import {API} from "./config.js";
import {LoginNeeded, invalidate, token} from "./auth.js";

const FOLDER = "application/vnd.google-apps.folder", SHORTCUT = "application/vnd.google-apps.shortcut";
const TRIES = 4;
const PARENTS = 30;  // folders listed by one request; the query has a length limit
const PARALLEL = 4;  // requests at a time

const nap = ms => new Promise(r => setTimeout(r, ms));

/** Request with retries on rate limits, server errors and network failures. */
async function call(path, options = {}){
  let last;
  for (let k = 0; k < TRIES; k++){
    if (k) await nap(300 * 2 ** k);
    if (!navigator.onLine) throw new Error("Senza rete: si aprono solo i volumi scaricati.");  // before the token: signing in would not work either
    let r;
    try{
      r = await fetch(API + path, {...options, cache:"no-store", headers:{...options.headers, Authorization:"Bearer " + token()}});
    }catch(e){
      if (e instanceof LoginNeeded) throw e;
      last = new Error("Non riesco a raggiungere Google Drive. Controlla la rete.");
      continue;
    }
    if (r.ok) return r;
    if (r.status === 401){ invalidate(); throw new LoginNeeded(); }
    const text = await r.text();
    last = Object.assign(new Error(`Google Drive: errore ${r.status}`), {status:r.status});
    if (r.status !== 429 && r.status < 500 && !/rateLimit/i.test(text)) break;
  }
  throw last;
}

async function list(params){
  const out = [];
  let page = "";
  do{
    const q = new URLSearchParams({pageSize:"1000", ...params});
    if (page) q.set("pageToken", page);
    const d = await (await call("/drive/v3/files?" + q)).json();
    out.push(...d.files);
    page = d.nextPageToken;
  }while (page);
  return out;
}

/** The signed-in user: {id, email}. */
export async function account(){
  const {user} = await (await call("/drive/v3/about?fields=user(permissionId,emailAddress)")).json();
  return {id:user.permissionId, email:user.emailAddress};
}

/** Folders and files inside some folders, with `parent` and `folder` set. */
async function children(ids){
  const files = await list({q:`trashed=false and (${ids.map(i => `'${i}' in parents`).join(" or ")})`,
    fields:"nextPageToken,files(id,name,mimeType,size,modifiedTime,parents,ownedByMe)"});
  return files.map(f => ({id:f.id, name:f.name, folder:f.mimeType === FOLDER, size:Number(f.size || 0), v:f.modifiedTime, parent:f.parents?.[0], mine:!!f.ownedByMe}));
}

/** Entries of one folder. */
export const entries = id => children([id]);

/** Entry with a given name in a folder, or undefined. */
export async function child(parent, name){
  const [f] = await list({q:`trashed=false and name='${name}' and '${parent}' in parents`, fields:"nextPageToken,files(id,name,size,modifiedTime)"});
  return f && {id:f.id, name:f.name, size:Number(f.size || 0), v:f.modifiedTime};
}

/** What the other phones and browsers of the user have read: [{id, v, box:{device, events}}]; `known` is the last answer. */
export async function boxes(known){
  const files = await list({q:"trashed=false and name contains 'splash-telefono-' and 'me' in owners", fields:"nextPageToken,files(id,name,modifiedTime)"});
  const all = await Promise.all(files.filter(f => /^splash-telefono-[0-9a-f]{8}\.json$/.test(f.name)).map(async f => {
    const old = known.find(k => k.id === f.id && k.v === f.modifiedTime);
    if (old) return old;
    const box = await (await call(`/drive/v3/files/${encodeURIComponent(f.id)}?alt=media`)).json().catch(e => { if (e instanceof SyntaxError) return null; throw e; });
    // a copy made by hand has the name of another device
    return Array.isArray(box?.events) && f.name === `splash-telefono-${box.device}.json` ? {id:f.id, v:f.modifiedTime, box} : null;
  }));
  return all.filter(Boolean);
}

/** Folders inside a folder, or shared with the user when there is no id; shortcuts to folders count as folders. */
export async function subfolders(id){
  const files = await list({q:`trashed=false and (mimeType='${FOLDER}' or mimeType='${SHORTCUT}') and ${id ? `'${id}' in parents` : "sharedWithMe=true"}`,
    fields:"nextPageToken,files(id,name,mimeType,shortcutDetails(targetId,targetMimeType))"});
  return files.filter(f => f.mimeType === FOLDER || f.shortcutDetails?.targetMimeType === FOLDER)
    .map(f => ({id:f.shortcutDetails?.targetId || f.id, name:f.name})).sort((a, b) => a.name.localeCompare(b.name, undefined, {numeric:true}));
}

/** Everything below a folder, level by level; `found(n)` reports the number of entries so far. */
export async function tree(root, found = () => {}){
  const out = [];
  let level = [root];
  while (level.length){
    const groups = [];
    for (let i = 0; i < level.length; i += PARENTS) groups.push(level.slice(i, i + PARENTS));
    level = [];
    const work = async () => {
      for (let g; (g = groups.shift()); ){
        const entries = (await children(g)).filter(e => !/^[._]/.test(e.name));
        out.push(...entries);
        level.push(...entries.filter(e => e.folder).map(e => e.id));
        found(out.length);
      }
    };
    await Promise.all(Array.from({length:PARALLEL}, work));
  }
  return out;
}

/** Bytes [from, from+length) of a file. */
export async function bytes(id, from, length){
  const r = await call(`/drive/v3/files/${encodeURIComponent(id)}?alt=media`, {headers:{Range:`bytes=${from}-${from+length-1}`}});
  // 200 would be the whole volume, possibly some GB
  if (r.status !== 206){ r.body?.cancel(); throw new Error("Google Drive non ha rispettato la richiesta parziale"); }
  return new Uint8Array(await r.arrayBuffer());
}

/** JSON documents called `name` in the private folder of the app: [{id, data}], oldest first. */
export async function privateFiles(name){
  const files = await list({spaces:"appDataFolder", q:`name='${name}'`, orderBy:"createdTime", fields:"nextPageToken,files(id)"});
  return Promise.all(files.map(async f => ({id:f.id, data:await (await call(`/drive/v3/files/${f.id}?alt=media`)).json().catch(() => null)})));
}

/** Create (no id) or replace a JSON document, by default in the private folder of the app; returns its id. */
export async function save(name, id, data, parent = "appDataFolder"){
  const json = JSON.stringify(data);
  if (id) return (await (await call(`/upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=media&fields=id`, {method:"PATCH", headers:{"Content-Type":"application/json"}, body:json})).json()).id;
  const part = "Content-Type: application/json; charset=UTF-8\r\n\r\n";
  return (await (await call("/upload/drive/v3/files?uploadType=multipart&fields=id", {method:"POST", headers:{"Content-Type":"multipart/related; boundary=comics"},
    body:`--comics\r\n${part}${JSON.stringify({name, parents:[parent]})}\r\n--comics\r\n${part}${json}\r\n--comics--`})).json()).id;
}

// Open volumes, pages fetched ahead and covers.
import {openCbz, readPage} from "./cbz.js";
import * as drive from "./drive.js";
import * as offline from "./offline.js";
import {get, put} from "./store.js";

const KEPT = 14;  // pages in memory
const AHEAD = 3;  // pages fetched before they are asked for
const COVER = 360;  // px, width
const THUMB = 160;  // px, width

const reader = file => offline.reader(file) || ((from, length) => drive.bytes(file.id, from, Math.min(length, file.size-from)));
const pages = new Map();  // "file/page" -> promise of {url, wide}; least recently used first
let index = {};

/** Open a volume; returns its number of pages. */
export async function openBook(file){
  const local = offline.saved(file.id);  // a volume downloaded or removed since is opened again
  if (index.id !== file.id || index.local !== local){ const read = reader(file); index = {id:file.id, local, read, pages:await openCbz(read, file.size)}; }
  return index.pages.length;
}

function fetchPage(book, n){
  const k = `${book.id}/${n}`;
  let p = pages.get(k);
  pages.delete(k);
  if (!p){
    p = (async () => {
      const blob = await readPage(book.read, book.pages[n]), im = new Image();
      im.src = URL.createObjectURL(blob);
      await im.decode();
      return {url:im.src, wide:im.naturalWidth > im.naturalHeight};
    })();
    p.catch(() => pages.delete(k));  // a failure is retried, not remembered
  }
  pages.set(k, p);
  for (const [old, q] of pages){
    if (pages.size <= KEPT) break;
    pages.delete(old);
    q.then(r => URL.revokeObjectURL(r.url), () => {});
  }
  return p;
}

/** A page of the open volume: {url, wide}. */
export async function page(n){
  const book = index, r = await fetchPage(book, n);
  if (book === index) for (let k = n+1; k <= n+AHEAD && k < book.pages.length; k++) fetchPage(book, k).catch(() => {});
  return r;
}

/** Address of the thumbnail of a page of the open volume; who asks revokes it. */
export async function thumb(n){
  const book = index, held = await pages.get(`${book.id}/${n}`)?.catch(() => null);  // a page already here is not fetched again
  const data = await shrink(held ? held.url : await readPage(book.read, book.pages[n]), THUMB);
  return URL.createObjectURL(new Blob([data], {type:"image/jpeg"}));
}

const queue = [], covers = new Map(), urls = new Map();
let busy = 0;
const coverKey = file => `cover/${file.id}/${file.v}`;
/** Address of a cover if it is ready. */
export const coverNow = file => urls.get(coverKey(file));
/** Address of the cover of a volume: its first page, reduced once and kept in this browser. An `image` is taken as it is. */
export function cover(file){
  const k = coverKey(file);
  if (!covers.has(k)) covers.set(k, new Promise((ok, no) => { queue.push([k, file, ok, no]); work(); }));
  return covers.get(k);
}
async function work(){
  if (busy >= 4 || !queue.length) return;  // a few at a time: the page being read comes first
  busy++;
  const [k, file, ok, no] = queue.pop();  // the last asked for is the one on the screen
  try{
    let data = await get(k);
    if (!data){ data = file.image ? (await drive.bytes(file.id, 0, file.size)).buffer : await reduce(file); await put(k, data); }
    urls.set(k, URL.createObjectURL(new Blob([data], {type:"image/jpeg"})));
    ok(urls.get(k));
  }catch(e){ covers.delete(k); no(e); }
  busy--;
  work();
}
async function reduce(file){
  const read = reader(file), [first] = await openCbz(read, file.size);
  if (!first) throw new Error("nessuna pagina");
  return shrink(await readPage(read, first), COVER);
}
/* Bytes of an image, given as a Blob or as an address, reduced to a width. */
async function shrink(image, width){
  const im = new Image(), own = image instanceof Blob;
  im.src = own ? URL.createObjectURL(image) : image;
  try{
    await im.decode();
    const c = document.createElement("canvas");
    c.width = Math.min(width, im.naturalWidth); c.height = Math.round(c.width*im.naturalHeight/im.naturalWidth);
    c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, "image/jpeg", .82));
    return await b.arrayBuffer();
  }finally{ if (own) URL.revokeObjectURL(im.src); }
}

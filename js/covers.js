// Covers on the screen: asked for when they come into view, shown at once when already known.
import * as books from "./books.js";
import {esc} from "./ui.js";

const files = new Map();

/** Cover of a volume (or nothing) over a typographic placeholder whose colour depends on the title. */
export function cover(file, title){
  let h = 0;
  for (const c of title) h = (h*31+c.charCodeAt(0)) % 360;
  const url = file && books.coverNow(file);
  if (file) files.set(file.id, file);
  return `<div class="cover"><div class="ph" data-h="${h}"><span>${esc(title)}</span></div>${url ? `<img src="${esc(url)}" alt="">` : file ? `<i data-cover="${esc(file.id)}"></i>` : ""}</div>`;
}
const eye = new IntersectionObserver(seen => {
  for (const {target, isIntersecting} of seen) if (isIntersecting){
    eye.unobserve(target);
    // a cover that cannot be made leaves its placeholder
    books.cover(files.get(target.dataset.cover)).then(url => { const i = new Image(); i.alt = ""; i.className = "new"; i.src = url; target.replaceWith(i); }, () => target.remove());
  }
}, {rootMargin:"200px"});
export const watch = box => box.querySelectorAll("[data-cover]").forEach(c => eye.observe(c));

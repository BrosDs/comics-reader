// Small helpers shared by the screens.
export const $ = s => document.querySelector(s);
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const size = b => b >= 1e9 ? (b/1e9).toFixed(1)+" GB" : Math.max(1, Math.round(b/1e6))+" MB";

export function toast(text){
  const e = $("#toast");
  e.textContent = text; e.classList.add("on");
  clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove("on"), 3000);  // ms
}

/** Question with buttons [label, value, primary]; resolves to null when dismissed. */
export function ask(text, choices){
  const box = $("#ask");
  box.firstElementChild.innerHTML = `<p>${esc(text)}</p>` + choices.map((c, i) => `<button data-c="${i}" class="${c[2] ? "pri" : ""}">${esc(c[0])}</button>`).join("");
  box.classList.add("on");
  return new Promise(res => { box.onclick = e => {
    const b = e.target.closest("[data-c]");
    if (!b && e.target !== box) return;
    box.classList.remove("on"); res(b ? choices[b.dataset.c][1] : null);
  }; });
}

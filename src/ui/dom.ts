import type { Anime } from "../lib/types"

export const site = "MyAniWrapped"
export const desktop = matchMedia("(min-width:900px) and (min-height:600px)")
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", ...children: (Node | string)[]) {
  const node = document.createElement(tag)
  node.className = cls
  node.append(...children)
  return node
}
export const box = (cls = "", ...children: (Node | string)[]) => el("div", cls, ...children)
export const p = (s: string, cls = "") => el("p", cls, s)
export const heading = (s: string) => el("h2", "", s)
export const push = () => box("push")
export function button(text: string, fn: () => void, cls = "btn") {
  const b = el("button", cls, text)
  b.type = "button"
  b.onclick = fn
  return b
}
export function popup(...content: Node[]) {
  const d = document.querySelector("dialog")!
  d.replaceChildren(
    ...content,
    button("Close", () => d.close()),
  )
  d.showModal()
}
/** `thumb` picks the smaller file, for covers up to about 110px wide. */
export function cover(a: Anime, thumb = false) {
  const image = el("img")
  image.alt = a.title
  image.crossOrigin = "anonymous"
  const b = button("", () => popup(p(a.title)), "cv")
  b.setAttribute("aria-label", a.title)
  b.title = a.title
  b.append(image)
  image.onerror = () => {
    b.replaceChildren(el("span", "title", a.title))
  }
  if (a.cover) image.src = thumb ? small(a.cover) : a.cover
  else b.replaceChildren(el("span", "title", a.title))
  return b
}
export const small = (url: string) => url.replace("/cover/large/", "/cover/medium/")
export const number = (n: number) => n.toLocaleString("en-US")
export const count = (n: number, word: string) => number(n) + " " + word + (n === 1 ? "" : "s")
export const title = (a: Anime) => {
  const name = el("b", "title", a.title)
  return a.label ? box("named", name, el("span", "label", a.label)) : name
}

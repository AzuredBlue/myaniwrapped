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
export function cover(a: Anime) {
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
  if (a.cover) image.src = a.cover
  else b.replaceChildren(el("span", "title", a.title))
  return b
}
export const small = (url: string) => url.replace("/cover/large/", "/cover/medium/")
export const count = (n: number, word: string) => n + " " + word + (n === 1 ? "" : "s")
export const title = (a: Anime) => el("b", "title", a.title)

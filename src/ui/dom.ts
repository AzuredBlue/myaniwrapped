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
  d.className = ""
  d.removeAttribute("style")
  d.replaceChildren(
    ...content,
    button("Close", () => d.close()),
  )
  d.showModal()
}
/** A scrolling area with its own handle instead of the browser's bar. */
export function scroller(content: HTMLElement) {
  const thumb = el("i", "thumb"),
    view = box("view", content),
    all = box("scroller", view, thumb)
  view.tabIndex = 0
  const update = () => {
    const { scrollHeight, clientHeight, scrollTop } = view
    const share = clientHeight / scrollHeight
    all.classList.toggle("fits", share > 0.99)
    all.classList.toggle("above", scrollTop > 4)
    all.classList.toggle("below", scrollHeight - clientHeight - scrollTop > 4)
    thumb.style.height = share * 100 + "%"
    thumb.style.transform = "translateY(" + scrollTop * share + "px)"
  }
  view.onscroll = update
  new ResizeObserver(update).observe(view)
  thumb.onpointerdown = (e) => {
    e.preventDefault()
    thumb.setPointerCapture(e.pointerId)
    const from = e.clientY,
      at = view.scrollTop
    thumb.onpointermove = (m) => {
      view.scrollTop = at + ((m.clientY - from) * view.scrollHeight) / view.clientHeight
    }
    thumb.onlostpointercapture = () => (thumb.onpointermove = null)
  }
  return all
}
/** Where AniList keeps this. Hidden titles have id 0 and no page. */
export const page = (kind: "anime" | "manga" | "character" | "staff", id: number) =>
  "https://anilist.co/" + kind + "/" + id
/** A link to AniList in a new tab. Without an id it is a plain element with the same look. */
export function link(kind: "anime" | "manga" | "character" | "staff", id: number, cls = "", ...children: (Node | string)[]) {
  if (!id) return box(cls, ...children)
  const a = el("a", cls, ...children)
  a.href = page(kind, id)
  a.target = "_blank"
  a.rel = "noopener"
  a.draggable = false
  return a
}
/** Shows the title's own color first, then the picture once it is decoded. */
export function paint(holder: HTMLElement, a: Pick<Anime, "title" | "cover" | "color">, thumb = false) {
  holder.title = a.title
  if (a.color) holder.style.setProperty("--own", a.color)
  const image = el("img")
  image.alt = ""
  image.crossOrigin = "anonymous"
  image.decoding = "async"
  image.draggable = false
  const named = () => holder.replaceChildren(el("span", "title", a.title))
  if (!a.cover) named()
  else {
    image.src = thumb ? small(a.cover) : a.cover
    holder.append(image)
    if (image.complete && image.naturalWidth) holder.classList.add("ready", "instant")
    else image.decode().then(() => holder.classList.add("ready"), named)
  }
  return holder
}
/** A cover that opens its AniList page. `thumb` picks the smaller file, for covers up to about 110px wide. */
export function cover(a: Anime, thumb = false) {
  const holder = link(a.kind, a.id, "cv")
  if (a.id) holder.setAttribute("aria-label", a.title + ", on AniList")
  else {
    holder.setAttribute("role", "img")
    holder.setAttribute("aria-label", a.title)
  }
  return paint(holder, a, thumb)
}
/** The same cover as a button, for picking one. */
export function coverButton(a: Anime, fn: () => void, thumb = false) {
  const b = button("", fn, "cv")
  b.setAttribute("aria-label", a.title)
  return paint(b, a, thumb)
}
export const small = (url: string) => url.replace("/cover/large/", "/cover/medium/")
export const number = (n: number) => n.toLocaleString("en-US")
export const count = (n: number, word: string) => number(n) + " " + word + (n === 1 ? "" : "s")
/** About how many em the longest word needs, so a name never breaks inside a word. */
export const longest = (name: string) =>
  Math.max(3, ...name.split(/\s+/).map((w) => [...w].reduce((sum, ch) => sum + (/[A-Z\u3000-\u9fff]/.test(ch) ? 0.82 : 0.6), 0))).toFixed(2)
export const title = (a: Anime) => {
  const name = el("b", "title", a.title)
  return a.label ? box("named", name, el("span", "label", a.label)) : name
}

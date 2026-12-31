import { box, el } from "./dom"
import type { Card } from "../lib/types"

const specs = { cookie: [9, 0.05], clover: [4, 0.14], sunny: [8, 0.1], burst: [14, 0.09], soft: [6, 0.055] }
export type Shape = keyof typeof specs
export function points(kind: Shape) {
  const [n, a] = specs[kind]
  return Array.from({ length: 180 }, (_, j) => {
    const t = (2 * Math.PI * j) / 180,
      r = ((1 + a * Math.cos(n * t)) / (1 + a)) * 0.5
    return [0.5 + r * Math.sin(t), 0.5 - r * Math.cos(t)]
  })
}
export function polygon(kind: Shape) {
  return (
    "polygon(" +
    points(kind)
      .map(([x, y]) => (x * 100).toFixed(2) + "% " + (y * 100).toFixed(2) + "%")
      .join(",") +
    ")"
  )
}
export function shape(kind: Shape) {
  const s = el("i", "shape " + kind)
  s.style.clipPath = polygon(kind)
  return s
}

export const still = matchMedia("(prefers-reduced-motion: reduce)")
const css = getComputedStyle(document.documentElement)
/** The overshooting spring from shell.css, for the Web Animations API. */
export const spring = (duration = 700) => ({ duration, easing: css.getPropertyValue("--spring").trim() || "ease-out" })

const length = 36
/** A wave that travels up to `step`, with a small cookie rolling at its tip. With `from` it springs there. */
export function wave(step: number, total: number, from = step) {
  let d = "M0 9"
  for (let x = 0; x < 1500; x += length) d += "q9 -9 18 0t18 0"
  const ns = "http://www.w3.org/2000/svg"
  const svg = document.createElementNS(ns, "svg")
  const line = document.createElementNS(ns, "path")
  line.setAttribute("d", d)
  svg.append(line)
  const ink = box("ink", svg),
    rail = el("i", "rail"),
    cookie = shape("cookie"),
    tip = box("tip", cookie),
    end = el("i", "end")
  const at = (n: number) => {
    const done = (n / total) * 100
    return [
      { clipPath: "inset(0 " + (100 - done) + "% 0 0)" },
      { clipPath: "inset(0 0 0 " + done + "%)" },
      { transform: "translateX(" + done + "%)" },
      { rotate: done * 9 + "deg" },
    ]
  }
  ;[ink, rail, tip, cookie].forEach((node, i) => {
    Object.assign(node.style, at(step)[i])
    if (from !== step && !still.matches) node.animate([at(from)[i], at(step)[i]], spring(900))
  })
  // Tied to the page clock, so the wave carries on from one card to the next.
  if (!still.matches) {
    const flow = { duration: 1400, iterations: Infinity }
    svg.animate([{ transform: "translateX(-" + length + "px)" }, { transform: "none" }], flow).startTime = 0
    // The round end rides the line where it is cut off. These curves are its exact parabolas.
    const away = "cubic-bezier(.333,.667,.667,1)", home = "cubic-bezier(.333,0,.667,.333)"
    end.animate(
      [0, 4.5, 0, -4.5, 0].map((y, i) => ({ transform: "translateY(" + y + "px)", easing: i % 2 ? home : away })),
      flow,
    ).startTime = 0
  }
  const bar = box("wave", rail, ink, end, tip)
  bar.setAttribute("aria-hidden", "true")
  return bar
}

// Linear sRGB to Oklab, then take the polar hue.
function hue(hex: string | null | undefined) {
  if (!hex || !/^#[\da-f]{6}$/i.test(hex)) return
  const [r, g, b] = hex
    .slice(1)
    .match(/../g)!
    .map((s) => {
      const x = parseInt(s, 16) / 255
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
    })
  const l = Math.cbrt(0.412221 * r + 0.536333 * g + 0.051446 * b)
  const m = Math.cbrt(0.211903 * r + 0.6807 * g + 0.107397 * b)
  const s = Math.cbrt(0.088302 * r + 0.281719 * g + 0.629979 * b)
  const a = 1.977998 * l - 2.428592 * m + 0.450594 * s
  const y = 0.025904 * l + 0.782772 * m - 0.808676 * s
  if (Math.hypot(a, y) > 0.025) return ((Math.atan2(y, a) * 180) / Math.PI + 360) % 360
}
const fallback = {
  opening: 52,
  studios: 230,
  haul: 130,
  faves: 330,
  voice: 275,
  manga: 15,
  damage: 145,
  seasons: 85,
  type: 300,
  digging: 235,
  binge: 350,
  gem: 190,
  fight: 20,
  dropped: 40,
  notes: 95,
  shelf: 265,
  close: 160,
  next: 205,
  later: 110,
  upcoming: 175,
  share: 52,
}
function featured(c: Card) {
  switch (c.id) {
    case "studios":
      return c.top[0].shows[0]
    case "haul":
      return c.anime
    case "voice":
      return c.top[0].roles[0]?.anime
    case "faves":
      return c.anime[0] ?? c.characters[0]?.from
    case "manga":
      return c.top[0]
    case "opening":
      return c.covers[0]
    case "seasons":
      return c.best ? c.seasons[c.best][0] : undefined
    case "digging":
      return c.shows[0] ?? c.waited?.anime
    case "binge":
    case "upcoming":
      return c.shows[0]?.anime
    case "gem":
      return c.anime
    case "fight":
      return c.above ?? c.below
    case "close":
    case "dropped":
    case "next":
    case "later":
      return c.shows[0]
    case "notes":
      return c.notes[0]?.anime
    case "shelf":
      return c.top[0]
    case "share":
      return c.summary.top[0]
  }
}
export function tones(cards: Card[]) {
  // Each card differs from the few before it, so a red-heavy year does not keep coming back to red.
  const used: number[] = []
  return cards.map((c) => {
    const own = hue(featured(c)?.color) ?? fallback[c.id]
    const near = (h: number, n: number) => used.slice(-n).some((u) => Math.min(Math.abs(h - u), 360 - Math.abs(h - u)) < 40)
    const options = [own, fallback[c.id], (own + 80) % 360, (own + 160) % 360, (own + 240) % 360]
    const h = [4, 3, 2, 1].map((n) => options.find((o) => !near(o, n))).find((o) => o !== undefined) ?? own
    used.push(h)
    return h
  })
}
const pixel = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!
export function primary(h: number) {
  for (let l = 50; l > 0; l--) {
    const color = "oklch(" + l + "% .16 " + h + ")"
    pixel.fillStyle = color
    pixel.fillRect(0, 0, 1, 1)
    const [r, g, b] = Array.from(pixel.getImageData(0, 0, 1, 1).data, (x) =>
      x <= 10 ? x / 3294.6 : ((x / 255 + 0.055) / 1.055) ** 2.4,
    )
    if (1.05 / (0.05 + 0.2126 * r + 0.7152 * g + 0.0722 * b) >= 4.5) return color
  }
  return "black"
}
export function theme(node: HTMLElement, h: number) {
  node.style.setProperty("--h", String(h))
  node.style.setProperty("--pr", primary(h))
}
/** Points of a shape around (x, y), in pixels. */
function around(kind: Shape, x: number, y: number, r: number, turn = 0) {
  const [sin, cos] = [Math.sin(turn), Math.cos(turn)]
  return (
    "polygon(" +
    points(kind)
      .map(([u, v]) => [(u - 0.5) * 2 * r, (v - 0.5) * 2 * r])
      .map(([u, v]) => (x + u * cos - v * sin).toFixed(1) + "px " + (y + u * sin + v * cos).toFixed(1) + "px")
      .join(",") +
    ")"
  )
}
/** Next: the new card grows out of `from` as a shape. Back: the old one shrinks into it again. */
export function transition(old: HTMLElement, page: HTMLElement, from: DOMRect, back = false) {
  if (still.matches || !old.isConnected) return
  old.getAnimations().forEach((a) => a.finish())
  old.inert = true
  const area = page.getBoundingClientRect()
  const x = from.x + from.width / 2 - area.x,
    y = from.y + from.height / 2 - area.y
  const reach = Math.hypot(Math.max(x, area.width - x), Math.max(y, area.height - y)) * 1.45
  const frames = [
    { clipPath: around("clover", x, y, Math.min(from.width, from.height) / 2) },
    { clipPath: around("cookie", x, y, reach * 0.55, 0.5) },
    { clipPath: around("cookie", x, y, reach, 0.9) },
  ]
  const top = back ? old : page
  if (back) old.style.zIndex = "2"
  top.animate(frames, {
    duration: back ? 480 : 640,
    direction: back ? "reverse" : "normal",
    easing: "cubic-bezier(.35, 0, .15, 1)",
    fill: back ? "forwards" : "none",
  }).onfinish = () => old.remove()
  const hero = page.querySelector<HTMLElement>(".body .shape"),
    previous = old.querySelector<HTMLElement>(".body .shape")
  if (hero && !back && page.matches(".fresh"))
    hero.animate(
      [{ clipPath: previous?.style.clipPath || polygon("soft") }, { clipPath: hero.style.clipPath }],
      { ...spring(900), delay: 150, fill: "backwards" },
    )
}
/** Where the elements marked with data-flip are now, to move them from there on the next screen. */
export const places = (page: Element) =>
  new Map(
    Array.from(page.querySelectorAll<HTMLElement>("[data-flip]"), (e) => [e.dataset.flip!, e.getBoundingClientRect()]),
  )
export function flip(before: Map<string, DOMRect>, page: Element, resize = true) {
  if (still.matches) return
  for (const e of page.querySelectorAll<HTMLElement>("[data-flip]")) {
    const was = before.get(e.dataset.flip!)
    if (!was) continue
    e.classList.remove("pop")
    const now = e.getBoundingClientRect()
    e.animate(
      [
        {
          translate: was.x - now.x + "px " + (was.y - now.y) + "px",
          scale: resize ? String(was.width / now.width) : "1",
          transformOrigin: "0 0",
          zIndex: 3,
        },
        { translate: "none", scale: "1", transformOrigin: "0 0", zIndex: 3 },
      ],
      // Long ways need less bounce, or things overshoot the screen.
      { duration: 550, easing: "linear(0, .66 29%, 1.035 65%, 1)" },
    )
  }
}
/** The genre that was right turns into its bar. The other bars grow after it, so nothing crosses. */
export function grow(before: Map<string, DOMRect>, page: Element) {
  const rows = [...page.querySelectorAll<HTMLElement>(".genre")]
  const name = rows[0]?.querySelector("b")
  const button = before.get(name?.textContent ?? ""), word = before.get(name?.textContent + "#")
  if (still.matches || !name || !button || !word) return
  const move = "linear(0, .66 29%, 1.035 65%, 1)"
  rows.forEach((row, i) => {
    row.classList.remove("pop")
    const pill = row.querySelector<HTMLElement>(".pill")!
    if (i) {
      const late: KeyframeAnimationOptions = { delay: 260 + i * 60, fill: "backwards" }
      pill.animate([{ width: "0" }, {}], { ...late, duration: 520, easing: "cubic-bezier(.2, 0, 0, 1)" })
      for (const text of row.querySelectorAll("b, span")) text.animate([{ opacity: 0 }, {}], { ...late, duration: 260 })
      return
    }
    row.style.zIndex = "1"
    const at = row.getBoundingClientRect(), now = name.getBoundingClientRect()
    pill.animate(
      [{ left: button.x - at.x + "px", top: button.y - at.y + "px", bottom: at.bottom - button.bottom + "px", width: button.width + "px" }, {}],
      { duration: 560, easing: move },
    )
    name.animate(
      [{ translate: word.x - now.x + "px " + (word.y - now.y) + "px", scale: String(word.width / now.width), transformOrigin: "0 0" }, { transformOrigin: "0 0" }],
      { duration: 560, easing: move },
    )
    row.querySelector(".sticker")?.animate([{ scale: "0" }, {}], { ...spring(700), delay: 380, fill: "backwards" })
  })
  for (const text of page.querySelectorAll(".body h2, .body .small")) text.animate([{ opacity: 0 }, {}], 300)
}

import { el } from "./dom"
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

export function wave(step: number, total: number) {
  const w = 300 / total
  let d = "M0 8"
  for (let i = 0; i < step * 2; i++)
    d += "Q" + ((i + 0.5) * w) / 2 + " " + (i % 2 ? 16 : 0) + " " + ((i + 1) * w) / 2 + " 8"
  const ns = "http://www.w3.org/2000/svg"
  const svg = document.createElementNS(ns, "svg")
  svg.setAttribute("viewBox", "-4 -1 308 18")
  svg.setAttribute("aria-hidden", "true")
  const line = document.createElementNS(ns, "path")
  line.setAttribute("d", d)
  svg.append(line)
  if (step < total) {
    const track = document.createElementNS(ns, "path")
    track.setAttribute("d", "M" + Math.min(300, step * w + 9) + " 8H300")
    track.classList.add("track")
    svg.append(track)
  }
  svg.classList.add("wave")
  return svg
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
  next: 205,
  share: 52,
}
function featured(c: Card) {
  switch (c.id) {
    case "studios":
      return c.most.shows[0]
    case "haul":
      return c.anime
    case "voice":
      return c.roles[0]?.anime
    case "faves":
      return c.anime[0] ?? c.characters[0]?.from
    case "manga":
      return c.best ?? c.covers[0]
    case "opening":
      return c.covers[0]
    case "seasons":
      return c.best ? c.seasons[c.best][0] : undefined
    case "digging":
      return c.oldest
    case "binge":
      return c.top.anime
    case "gem":
      return c.anime
    case "fight":
      return c.above ?? c.below
    case "dropped":
    case "next":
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
export function transition(old: HTMLElement, page: HTMLElement, direction: number) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return
  old.inert = true
  page.before(old)
  const timing = { duration: 450, easing: "linear(0, .66 29%, 1.035 65%, 1)" }
  old.animate(
    [{ transform: "translateX(0)" }, { transform: "translateX(" + -direction * 105 + "%)" }],
    timing,
  ).onfinish = () => old.remove()
  page.animate(
    [{ transform: "translateX(" + direction * 100 + "%)" }, { transform: "translateX(0)" }],
    timing,
  )
  const hero = page.querySelector<HTMLElement>(".shape")
  const previous = old.querySelector<HTMLElement>(".shape")
  if (hero)
    hero.animate(
      [{ clipPath: previous?.style.clipPath || polygon("soft") }, { clipPath: hero.style.clipPath }],
      timing,
    )
  page.querySelector(".total,.cv,canvas,.genre")?.animate([{ scale: ".72" }, { scale: "1" }], timing)
}

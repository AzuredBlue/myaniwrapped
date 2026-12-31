import type { Card, Summary, Note } from "../lib/types"
import { site, el, popup, p, desktop, count, number } from "./dom"

import { handwriting, japanese } from "./fonts"
import { points, primary, type Shape } from "./theme"
import type { Answers } from "./questions"
const display = '"Google Sans Flex Variable","Zen Kaku Gothic New"',
  hand = '"Klee One"'
const tone = (h: number, l = 0.9, c = 0.085) => "oklch(" + l + " " + c + " " + h + ")"
type Picture = { cover: string; title: string }
function load(src: string) {
  return new Promise<HTMLImageElement | null>((resolve) => {
    if (!src) return resolve(null)
    const img = new Image()
    const timer = setTimeout(() => resolve(null), 5000)
    img.crossOrigin = "anonymous"
    img.onload = () => {
      clearTimeout(timer)
      resolve(img)
    }
    img.onerror = () => {
      clearTimeout(timer)
      resolve(null)
    }
    img.src = src
  })
}

function frame(hue: number, back = tone(hue)) {
  const ink = tone(hue, 0.27, 0.08)
  const canvas = el("canvas")
  canvas.width = 1080
  canvas.height = 1350
  const ctx = canvas.getContext("2d")!
  function rect(x: number, y: number, w: number, h: number, c: string, r = 0) {
    ctx.fillStyle = c
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, r)
    ctx.fill()
  }
  rect(0, 0, 1080, 1350, back)
  /** Draws around the middle of a shape or cover, turned by some degrees. */
  function turned(x: number, y: number, angle: number, draw: () => void) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate((angle * Math.PI) / 180)
    ctx.translate(-x, -y)
    draw()
    ctx.restore()
  }
  function shape(kind: Shape, x: number, y: number, w: number, color: string) {
    ctx.fillStyle = color
    ctx.beginPath()
    for (const [u, v] of points(kind)) ctx.lineTo(x + u * w, y + v * w)
    ctx.closePath()
    ctx.fill()
  }
  const font = (kind: string, size: number) =>
    (kind === display ? "900" : kind === hand ? "600" : "700") + " " + size + "px " + kind
  const measure = (s: string, size: number, kind = display) => {
    ctx.font = font(kind, size)
    return ctx.measureText(s).width
  }
  /** The largest size, up to `most`, at which it fits. */
  const fit = (s: string, width: number, most: number, kind = display) =>
    Math.min(most, Math.floor((width / measure(s, 100, kind)) * 100))
  function text(
    s: string,
    x: number,
    y: number,
    size: number,
    {
      kind = display,
      width = 952,
      lines = 1,
      color = ink,
      align = "left",
    }: { kind?: string; width?: number; lines?: number; color?: string; align?: CanvasTextAlign } = {},
  ) {
    ctx.font = font(kind, size)
    ctx.fillStyle = color
    ctx.textAlign = align
    ctx.textBaseline = "middle"
    const rows = [""]
    // Breaks between words where there are any, and inside a word only when it is too long by itself.
    const parts = s.replace(/\s+/g, " ").match(/[^\s\u3000-\u9fff\uff00-\uffef]+\s?|[\s\S]/gu) ?? []
    const pieces = parts.flatMap((part) => (ctx.measureText(part).width > width ? Array.from(part) : [part]))
    for (const part of pieces) {
      const i = rows.length - 1
      if (ctx.measureText((rows[i] + part).trimEnd()).width > width) {
        if (rows.length === lines) {
          let cut = rows[i].trimEnd()
          while (ctx.measureText(cut + "…").width > width) cut = cut.slice(0, -1)
          rows[i] = cut.trimEnd() + "…"
          break
        }
        rows.push(part.trimStart())
      } else rows[i] += part
    }
    rows.forEach((row, i) => ctx.fillText(row.trimEnd(), x, y + (i - (rows.length - 1) / 2) * size * 1.14))
    return rows.length
  }
  /** Rounded labels side by side, in one size that fits the row. */
  function pills(items: { text: string; bg: string; fg: string }[], x: number, y: number, h: number, width = 952) {
    const gap = 12,
      total = items.map((i) => measure(i.text, 40)).reduce((a, b) => a + b, 0)
    const size = Math.min(h * 0.58, (40 * (width - gap * (items.length - 1) - items.length * h)) / total)
    for (const item of items) {
      const w = Math.min(width, measure(item.text, size) + h)
      rect(x, y, w, h, item.bg, h / 2)
      text(item.text, x + w / 2, y + h / 2 + 2, size, { color: item.fg, align: "center", width: w })
      x += w + gap
    }
  }
  function art(a: Picture, img: HTMLImageElement | null, x: number, y: number, w: number, h: number) {
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, 32)
    ctx.clip()
    if (img) ctx.drawImage(img, x, y, w, h)
    else {
      rect(x, y, w, h, tone(hue, 0.8, 0.13))
      text(a.title, x + w / 2, y + h / 2, 34, { align: "center", width: w - 28, lines: Math.floor(h / 46) })
    }
    ctx.restore()
  }
  return { canvas, ink, rect, text, art, shape, turned, pills, fit }
}

async function fonts(chars: string, note = "") {
  await japanese()

  await Promise.allSettled([
    ...(note ? [handwriting().then(() => document.fonts.load("600 48px " + hand, note))] : []),
    document.fonts.load("900 64px " + display, chars),
    document.fonts.load("700 56px " + display, chars),
  ])
}

const least = (partial?: boolean) => (partial ? "at least " : "")

export function summaryImage(s: Summary, hue: number, note?: Note) {
  const { canvas, ink, rect, text, art, shape, turned, pills, fit } = frame(hue, tone(hue, 0.82, 0.125))
  const main = primary(hue),
    quiet = tone(hue, 0.92, 0.075),
    surface = tone(hue, 0.97, 0.03)
  type Stat = { n: string; over: string; label: string }
  const stat = (n: number, label: string, over = ""): Stat => ({ n: number(n), label: count(n, label).split(" ")[1], over })
  const titles = (n: number, label: string): Stat => ({ n: number(n), label, over: "" })
  const own =
    s.kind === "manga"
      ? [titles(s.total, "manga"), ...(s.episodes ? [stat(s.episodes, "chapter", least(s.partial).trim())] : [])]
      : [titles(s.total, "anime"), ...(s.hours ? [stat(s.hours, "hour", "about")] : [])]
  const books = s.manga
    ? [titles(s.manga.total, "manga"), ...(s.manga.chapters ? [stat(s.manga.chapters, "chapter", least(s.manga.partial).trim())] : [])]
    : []
  // Whichever list is larger leads the image.
  const stats = s.manga && s.manga.total > s.total ? [...books, ...own] : [...own, ...books]
  const said = ({ over, n, label }: Stat) => (over ? over + " " : "") + n + " " + label
  const facts = [
    s.genre ? "Mostly " + s.genre.toLowerCase() : "",
    s.season ? "Best in " + s.season : "",
  ].filter(Boolean)
  const defend =
    !note && s.defend
      ? (s.defend.you > s.defend.everyone ? "Will defend " : "Gave " + s.defend.you + " to ") + s.defend.title
      : ""
  const label = s.name + "’s"
  canvas.setAttribute("role", "img")
  canvas.setAttribute(
    "aria-label",
    [label + " " + s.year, ...s.top.map((a) => a.title), stats.map(said).join(", "), ...facts, defend, note?.text]
      .filter(Boolean)
      .join(". "),
  )
  const ready = Promise.all([
    fonts([label, s.year, ...facts, defend, note?.anime.title, site, ...s.top.map((a) => a.title)].join(" "), note?.text),
    Promise.all(s.top.map((a) => load(a.cover))),
  ]).then(([, images]) => {
    // Name and year fill the width, and the covers stand in front of the year.
    const size = fit(String(s.year), 968, 430)
    text(String(s.year), 540, 292, size, { kind: display, color: quiet, align: "center", width: 1080 })
    text(label, 60, 74, fit(label, 952, 80), { kind: display })
    shape("cookie", 230, 266, 620, main)
    const w = 292,
      h = w * 1.5
    const middle = (s.top.length - 1) / 2
    const spots = [
      { y: 380, turn: -5 },
      { y: 354, turn: 2 },
      { y: 390, turn: 5 },
    ].slice(s.top.length === 1 ? 1 : 0)
    s.top.forEach((a, i) => {
      const x = 540 - w / 2 + (i - middle) * (w + 26)
      turned(x + w / 2, spots[i].y + h / 2, spots[i].turn, () => art(a, images[i], x, spots[i].y, w, h))
    })
    if (!s.top.length) text(stats[0].n, 540, 610, 250, { kind: display, color: "white", align: "center" })
    const tags = [
      ...(note ? stats.map((x) => ({ text: said(x), bg: main, fg: "white" })) : []),
      ...(note ? [] : facts.map((x) => ({ text: x, bg: quiet, fg: ink }))),
    ]
    if (note) {
      pills(tags, 64, 900, 58)
      rect(64, 976, 952, 266, surface, 56)
      rect(64, 976, 90, 90, surface, 12)
      const size = note.text.length > 130 ? 34 : note.text.length > 60 ? 42 : 54
      text(note.text, 104, 1082, size, { kind: hand, width: 872, lines: size > 50 ? 3 : 4 })
      text(note.anime.title, 104, 1204, 32, { width: 872 })
    } else {
      const forms: Shape[] = ["sunny", "clover", "cookie", "soft"]
      const colors = [
        [main, "white"],
        [surface, ink],
        [ink, "white"],
        [quiet, ink],
      ]
      const wide = stats.length > 2 ? 240 : 270
      const step = Math.min(wide + 24, (952 - wide) / Math.max(1, stats.length - 1))
      const start = 540 - (wide + step * (stats.length - 1)) / 2
      stats.forEach((x, i) => {
        const cx = start + i * step + wide / 2,
          cy = 974 + (i % 2 ? 10 : -8)
        const [bg, fg] = colors[i]
        turned(cx, cy, i % 2 ? 45 : 0, () => shape(forms[i], cx - wide / 2, cy - wide / 2, wide, bg))
        text(x.n, cx, cy - 8, fit(x.n, wide * 0.62, wide * 0.36), { kind: display, color: fg, align: "center" })
        if (x.over) text(x.over, cx, cy - wide * 0.27, 26, { color: fg, align: "center" })
        text(x.label, cx, cy + wide * 0.21, 34, { color: fg, align: "center" })
      })
      const rows = [facts.length ? tags : [], defend ? [{ text: defend, bg: ink, fg: "white" }] : []].filter((r) => r.length)
      rows.forEach((row, i) => pills(row, 64, 1262 - (rows.length - i) * 74, 62))
    }
    text("Make yours at " + site, 540, 1300, 40, { align: "center" })
    return png(canvas)
  })
  return { canvas, ready }
}

export function fightImage(
  card: Extract<Card, { id: "fight" }>,
  name: string,
  year: number,
  hue: number,
  stance: Answers["stance"],
) {
  const { canvas, ink, text, rect, art, shape, turned, pills, fit } = frame(hue)
  const shows = (["above", "below"] as const).flatMap((side) => (card[side] ? [{ a: card[side], side }] : []))
  return Promise.all([
    fonts(name + site + shows.map(({ a }) => a.title).join(" ")),
    Promise.all(shows.map(({ a }) => load(a.cover))),
  ]).then(([, imgs]) => {
    text("Fight me", 56, 104, 138, { kind: display })
    shape("burst", 850, 18, 172, primary(hue))
    text("!", 936, 106, 110, { kind: display, color: "white", align: "center" })
    shows.forEach(({ a, side }, i) => {
      const y = shows.length === 1 ? 420 : 208 + i * 524
      const gap = a.score! - a.meanScore!,
        h = gap > 0 ? 250 : 25,
        dark = tone(h, 0.27, 0.08),
        strong = primary(h),
        vote = stance[side]
      rect(40, y, 1000, 502, tone(h, 0.83, 0.1), 72)
      const lines = text(a.title, 84, y + 76, 42, { width: 912, lines: 2, color: dark })
      const top = y + (lines > 1 ? 136 : 118)
      turned(224, top + 166, i ? 12 : -8, () => shape(gap > 0 ? "cookie" : "burst", 54, top - 4, 340, strong))
      turned(224, top + 166, vote === false ? 9 : i ? 4 : -4, () => art(a, imgs[i], 118, top + 6, 212, 318))
      const you = String(a.score),
        all = String(a.meanScore)
      text(you, 440, top + 82, fit(you, 330, 224), { kind: display, color: strong })
      text("you", 446, top + 184, 36, { color: dark })
      text(all, 800, top + 104, fit(all, 170, 120), { kind: display, color: dark })
      text("everyone", 804, top + 184, 36, { color: dark, width: 200 })
      const said = Math.abs(gap) + (gap > 0 ? " above" : " below") + " average"
      if (vote === undefined) pills([{ text: said, bg: strong, fg: "white" }], 440, top + 236, 76, 560)
      else {
        text(said, 446, top + 238, 36, { color: dark })
        pills(
          [vote ? { text: "I stand by it", bg: strong, fg: "white" } : { text: "OK, maybe not", bg: tone(h, 0.96, 0.03), fg: dark }],
          440, top + 268, 76, 560,
        )
      }
    })
    text(name + "’s " + year, 64, 1302, 40, { width: 540, color: ink })
    text(site, 1016, 1302, 40, { align: "right", width: 380 })
    return png(canvas)
  })
}
function png(canvas: HTMLCanvasElement) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"))
}
export async function save(ready: Promise<Blob | null>, suffix: string) {
  const blob = await ready
  if (!blob) return popup(p("The image could not be saved. Try again."))
  const file = new File([blob], site + "-" + suffix + ".png", { type: "image/png" })
  if (!desktop.matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return
    }
  }
  const a = el("a")
  a.href = URL.createObjectURL(file)
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}

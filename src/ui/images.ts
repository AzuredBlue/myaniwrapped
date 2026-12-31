import type { Card, Summary, Note } from "../lib/types"
import { site, el, popup, p, desktop, count, number } from "./dom"

import { handwriting, japanese } from "./fonts"
import { points, primary, type Shape } from "./theme"
const display = '"Google Sans Flex Variable","Zen Kaku Gothic New"',
  read = display,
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

function frame(hue: number) {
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
  rect(0, 0, 1080, 1350, tone(hue))
  function shape(kind: Shape, x: number, y: number, w: number, color: string) {
    ctx.fillStyle = color
    ctx.beginPath()
    for (const [u, v] of points(kind)) ctx.lineTo(x + u * w, y + v * w)
    ctx.closePath()
    ctx.fill()
  }
  function text(
    s: string,
    y: number,
    size: number,
    font = read,
    x = 540,
    width = 980,
    lines = 1,
    color = ink,
  ) {
    ctx.font = (font === display ? "800" : font === hand ? "600" : "700") + " " + size + "px " + font
    ctx.fillStyle = color
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    const rows = [""]
    for (const part of Array.from(s.replace(/\s+/g, " "))) {
      const i = rows.length - 1
      if (ctx.measureText(rows[i] + part).width > width) {
        if (rows.length === lines) {
          rows[i] = rows[i].slice(0, -1) + "…"
          break
        }
        rows.push(part.trimStart())
      } else rows[i] += part
    }
    rows.forEach((row, i) => ctx.fillText(row, x, y + (i - (rows.length - 1) / 2) * size * 1.14, width))
  }
  function art(a: Picture, img: HTMLImageElement | null, x: number, y: number, w: number, h: number) {
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, 38)
    ctx.clip()
    if (img) ctx.drawImage(img, x, y, w, h)
    else {
      rect(x, y, w, h, tone(hue, 0.8, 0.13))
      text(a.title, y + h / 2, 36, read, x + w / 2, w - 24, Math.floor(h / 46))
    }
    ctx.restore()
  }
  return { canvas, rect, text, art, shape }
}

async function fonts(chars: string, note = "") {
  await japanese()

  await Promise.allSettled([
    ...(note ? [handwriting().then(() => document.fonts.load("600 48px " + hand, note))] : []),
    document.fonts.load("800 64px " + display, chars),
    document.fonts.load("700 56px " + read, chars),
  ])
}

const least = (partial?: boolean) => (partial ? "at least " : "")

export function summaryImage(s: Summary, hue: number, note?: Note) {
  const { canvas, text, art, shape } = frame(hue)
  const lines = [
    s.kind === "manga"
      ? number(s.total) + " manga, " + least(s.partial) + count(s.episodes, "chapter")
      : number(s.total) + " anime, about " + count(s.hours, "hour"),
  ]
  // Whichever list is larger leads the image.
  const reader = !!s.manga && s.manga.total > s.total
  if (s.manga)
    lines[reader ? "unshift" : "push"](number(s.manga.total) + " manga, " + least(s.manga.partial) + count(s.manga.chapters, "chapter"))
  if (s.genre || s.season)
    lines.push(
      [
        s.genre ? "Mostly " + s.genre.toLowerCase() : "",
        s.season ? (s.genre ? "best" : "Best") + " in " + s.season : "",
      ]
        .filter(Boolean)
        .join(", "),
    )
  if (!note && s.defend)
    lines.push(
      (s.defend.you > s.defend.everyone ? "Will defend " : "Gave " + s.defend.you + " to ") + s.defend.title,
    )
  const label = s.name + "’s " + s.year
  canvas.setAttribute("role", "img")
  canvas.setAttribute("aria-label", [label, ...s.top.map((a) => a.title), ...lines, note?.text].join(". "))
  const ready = Promise.all([
    fonts([label, ...lines, note?.anime.title, site, ...s.top.map((a) => a.title)].join(" "), note?.text),
    Promise.all(s.top.map((a) => load(a.cover))),
  ]).then(([, images]) => {
    shape("cookie", note ? 320 : 260, note ? 225 : 205, note ? 440 : 560, primary(hue))
    if (!s.top.length) text(String(reader ? s.manga!.total : s.total), note ? 445 : 485, 132, display, 540, 380, 1, "white")
    text(label, 142, label.length > 17 ? 60 : 76, display, 540, 990, 2)
    const w = note ? 240 : 304
    s.top.forEach((a, i) =>
      art(a, images[i], 540 - w / 2 + (i - (images.length - 1) / 2) * (w + 16), 292, w, w * 1.5),
    )
    lines.forEach((line, i) =>
      text(
        line,
        (note ? 703 : 835) + i * (note ? 80 : lines.length > 3 ? 92 : 117),
        i > (s.manga ? 1 : 0) ? 52 : line.length > 29 ? 49 : 62,
        read,
        540,
        985,
        i === lines.length - 1 && lines.length < 4 ? 2 : 1,
      ),
    )
    if (note) {
      text(note.text, 987, 48, hand, 540, 944, 5)
      text(note.anime.title, 1164, 43)
    }
    text("Make yours at " + site, 1260, 54, read)
    return png(canvas)
  })
  return { canvas, ready }
}

export function fightImage(
  card: Extract<Card, { id: "fight" }>,
  name: string,
  year: number,
  hue: number,
  stance?: boolean,
) {
  const { canvas, text, rect, art, shape } = frame(hue)
  const shows = [card.above, card.below].filter((a) => a !== null)
  return Promise.all([
    fonts(name + site + shows.map((a) => a.title).join(" ")),
    Promise.all(shows.map((a) => load(a.cover))),
  ]).then(([, imgs]) => {
    text("Fight me", 100, 104)
    shows.forEach((a, i) => {
      const y = shows.length === 1 ? 415 : 180 + i * 508
      const gap = a.score! - a.meanScore!,
        h = gap > 0 ? 250 : 25,
        ink = tone(h, 0.27, 0.08)
      rect(40, y, 1000, 490, tone(h, 0.83, 0.1), 80)
      text(a.title, y + 78, 44, read, 540, 900, 2, ink)
      shape(gap > 0 ? "cookie" : "burst", 59, y + 146, 318, primary(h))
      art(a, imgs[i], 119, y + 150, 204, 306)
      for (const [score, x, label] of [
        [a.score, 535, "you"],
        [a.meanScore, 835, "everyone"],
      ] as const) {
        text(String(score), y + 232, 124, display, x, 274, 1, ink)
        text(label, y + 318, 44, read, x, 270, 1, ink)
      }
      text(Math.abs(gap) + (gap > 0 ? " above" : " below") + " average", y + 409, 48, read, 680, 615, 1, ink)
    })
    const line = stance == null ? name : name + (stance ? " stands by it" : " is having second thoughts")
    text(line, 1247, 38, read, 540, 990, 2)
    text(site + ", " + year, 1311, 36)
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

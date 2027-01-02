import { importSelection } from "./ui/imports"
import { Answers } from "./ui/questions"
import "@fontsource-variable/google-sans-flex/wdth.css"
import { flip, grow, places, polygon, shape, spring, still, theme, tones, transition, wave, type Shape } from "./ui/theme"
import "./styles/main.css"
import "./styles/cards.css"
import "./styles/shell.css"
import type { Card, LoadOptions, Progress, Recap, Summary } from "./lib/types"
import { decodeSummary, encodeSummary, loadExport, loadRecap, readExports, RecapFailure, type Refusal, type SavedList, type Site } from "./lib/index"
import { box, button, cover, el, heading, p, popup, push, site, desktop, count, tips } from "./ui/dom"
import { renderCard } from "./ui/cards"
import { firstYear, yearField } from "./ui/years"
import { summaryImage, save } from "./ui/images"
import { handwriting, japanese } from "./ui/fonts"

let answers = new Answers()
const live = el("div", "sr")
live.setAttribute("aria-live", "polite")
document.body.append(live)
const stage = document.querySelector("main")!
const current = new Date().getFullYear()
// In January the year that just ended is the one worth a recap.
const usual = new Date().getMonth() ? current : current - 1
let name = "",
  year = usual,
  controller: AbortController | undefined,
  timer: number | undefined
/** A phone on its side is too low for the cards, so it gets the wide layout, scaled down to fit. */
const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')!
const upright = viewport.content
function turned() {
  const side = matchMedia("(pointer: coarse)").matches && Math.min(window.screen.width, window.screen.height) < 600 &&
    window.screen.orientation?.type.startsWith("landscape")
  // Already in place: measuring again would only round it back and forth.
  if (side && viewport.content !== upright && innerHeight >= 600) return
  viewport.content = side ? "width=" + Math.max(900, Math.ceil((612 * innerWidth) / innerHeight)) : upright
}
addEventListener("resize", turned)
turned()

// Where the list comes from: AniList itself, or a file exported from another site.
let includeNSFW = false
let origin: "anilist" | Site = "anilist"
const exported: Partial<Record<Site, SavedList>> = {}
const exporters: Record<Site, { name: string; file: string; page: string; help: string }> = {
  mal: { name: "MyAnimeList", file: "MyAnimeList export", page: "https://myanimelist.net/panel.php?go=export",
    help: "Export your anime there, and manga too if you read. Only titles with dates count. The files stay on your device." },
  anidb: { name: "AniDB", file: "AniDB xml-plain-new", page: "https://anidb.net/user/export",
    help: "Pick the template xml-plain-new there, then choose the .tgz file it makes. The file stays on your device." },
}
let recap: Recap | undefined,
  index = 0,
  asked = false
// Cards and questions that already made their entrance, and how far the wave has come.
const met = new Set<string>()
let reached = 0

function screen(hue: number, id = "", move?: { from: DOMRect; back?: boolean }) {
  const old = stage.lastElementChild as HTMLElement | null
  const body = box("body")
  const page = el("section", id, body)
  theme(page, hue)
  theme(document.body, hue)
  body.tabIndex = -1
  body.addEventListener("scroll", () => hint(page), true) // the notes inside it scroll too
  sizes.disconnect()
  sizes.observe(body)
  queueMicrotask(() => {
    if (!body.isConnected || body.querySelector(".k,.takes,.podium,.said,.arena")) return
    // Keep mobile reading order and put the illustration in the right column on desktop.
    const children = Array.from(body.children)
    const art = children.findIndex((node) => node.matches(".rows,.covered,.poster,.shapes,.spinner"))
    if (art < 0) return
    body.replaceChildren(
      box("copy", ...children.slice(0, art)),
      children[art],
      box("after", ...children.slice(art + 1)),
    )
  })
  // The old page stays where it is: moving it would restart its animations and lose its scroll.
  for (const other of Array.from(stage.children)) if (other !== old || !move || still.matches) other.remove()
  stage.append(page)
  // These screens already say all of it.
  if (!/start|opening|share/.test(id)) page.append(el("footer", "", site + (name ? ", " + name : "") + " " + year))
  if (old && move) queueMicrotask(() => transition(old, page, move.from, move.back))
  return { body, page }
}
// Shows that a card goes on below, without a scrollbar that pushes things around.
function hint(page: HTMLElement) {
  const body = page.querySelector<HTMLElement>(":scope > .body")!
  const below = body.scrollHeight - body.clientHeight - body.scrollTop
  body.classList.toggle("below", below > 12)
  const row = below <= 12 && beside(1), on = below > 12 || !!row
  let more = page.querySelector<HTMLButtonElement>(":scope > .down")
  if (on && !more) {
    more = button("", () => slide(1) || body.scrollBy({ top: body.clientHeight * 0.8, behavior: still.matches ? "auto" : "smooth" }), "down")
    more.tabIndex = -1
    more.setAttribute("aria-hidden", "true")
    more.append(shape("cookie"))
    body.after(more)
  }
  more?.classList.toggle("off", !on)
  if (on) more?.classList.toggle("right", !!row)
}
/** The notes, if there are more of them on that side: 1 is right, -1 is left. */
function beside(side: number) {
  const row = stage.lastElementChild?.querySelector<HTMLElement>(".said")
  const left = row && (side > 0 ? row.scrollWidth - row.clientWidth - row.scrollLeft : row.scrollLeft)
  return left && left > 12 ? row : undefined
}
let gliding: HTMLElement | undefined,
  goal = 0
/** Moves the notes there on a spring. A new goal on the way keeps the speed, so wheel steps and presses run together. */
function glide(row: HTMLElement, to: number) {
  goal = Math.max(0, Math.min(to, row.scrollWidth - row.clientWidth))
  if (still.matches) return void (row.scrollLeft = goal)
  if (gliding === row) return
  gliding = row
  // Snapping would pull at every frame.
  row.style.scrollSnapType = "none"
  let at = row.scrollLeft,
    speed = 0,
    last = performance.now()
  const step = (now: number) => {
    if (gliding !== row) return
    const t = Math.min(Math.max(now - last, 0), 50),
      off = at - goal,
      pull = (speed + 0.016 * off) * t,
      fade = Math.exp(-0.016 * t)
    // A finger or the trackpad took over.
    const taken = Math.abs(row.scrollLeft - at) > 2
    last = now
    at = goal + (off + pull) * fade
    speed = (speed - 0.016 * pull) * fade
    const done = Math.abs(at - goal) < 0.5 && Math.abs(speed) < 0.02
    if (!taken) row.scrollLeft = done ? goal : at
    if (row.isConnected && !taken && !done) return requestAnimationFrame(step)
    gliding = undefined
    row.style.scrollSnapType = ""
  }
  requestAnimationFrame(step)
}
/** Moves the notes one along, and tells if there was anything to move. */
function slide(side: number) {
  const row = beside(side)
  if (!row) return false
  const from = gliding === row ? goal : row.scrollLeft
  const notes = Array.from(row.querySelectorAll<HTMLElement>(".nt"), (n) => n.offsetLeft)
  const stops = notes.map((x) => Math.min(x - notes[0], row.scrollWidth - row.clientWidth))
  const to = side > 0 ? stops.find((x) => x > from + 12) : stops.reverse().find((x) => x < from - 12)
  if (to !== undefined) glide(row, to)
  return to !== undefined
}
const sizes = new ResizeObserver(() => {
  const page = stage.lastElementChild as HTMLElement | null
  if (page?.querySelector(":scope > .body")) hint(page)
})
const kinds: Shape[] = ["cookie", "clover", "sunny", "burst", "soft"]
/** The chosen year on a slowly turning shape. */
function shapes() {
  const main = shape("cookie"),
    number = el("strong", "", String(year))
  const art = box("shapes", box("turn", main), box("turn small one", shape("clover")), box("turn small two", shape("sunny")), number)
  art.setAttribute("aria-hidden", "true")
  let at = 0
  return {
    art,
    change() {
      const from = main.style.clipPath
      at = (at + 1) % kinds.length
      main.style.clipPath = polygon(kinds[at])
      number.textContent = String(year)
      if (still.matches) return
      main.animate([{ clipPath: from }, { clipPath: main.style.clipPath }], spring(900))
      number.animate([{ scale: "0.5", rotate: "-8deg" }, { scale: "1", rotate: "0deg" }], spring(800))
    },
  }
}
function focus(body: HTMLElement) {
  body.setAttribute("aria-label", body.querySelector("h1,h2")?.textContent || "Recap")
  body.focus({ preventScroll: true })
}
function reset() {
  controller?.abort()
  clearInterval(timer)
  recap = undefined
  live.textContent = ""
}
const refusals = (from: Site): Record<Refusal, string> => ({
  invalid: from === "anidb" ? "That isn’t a complete AniDB export. Export it again with xml-plain-new."
    : "That isn’t a complete MyAnimeList export. Choose the file just as you downloaded it.",
  template: "That AniDB file uses another template. Export it again with xml-plain-new.",
  large: "That file is far too big for a list. Choose the file just as you downloaded it.",
})
/** Takes exported files. Lies over its whole field, so files can be dropped on it too. */
function fileField(from: Site, reading: (done: Promise<SavedList | Refusal>) => void) {
  const shown = el("span", "value"),
    input = el("input"),
    list = exported[from]
  shown.textContent = list ? list.name + ", " + count(list.anime.length + list.manga.length, "title") : from === "mal" ? "Choose files" : "Choose file"
  input.required = !list
  input.type = "file"
  input.multiple = from === "mal"
  input.accept = ".xml,.gz,.tgz,.tar,text/xml,application/gzip"
  input.onchange = () => {
    if (!input.files?.length) return
    shown.textContent = "Reading…"
    reading(readExports(Array.from(input.files)))
  }
  return el("label", "field file", el("span", "name", exporters[from].file), shown, input)
}
function start(error = "", hue = 52, others: Recap["years"] = []) {
  reset()
  history.replaceState(null, "", location.pathname)
  const { body } = screen(hue, "start")
  const input = el("input")
  input.type = "search"
  input.value = name
  input.required = true
  input.maxLength = 20
  // Not a login, so password managers have nothing to do here.
  // Bitwarden skips search inputs outright; autocomplete=off and data-bwignore are not enough.
  input.autocomplete = "off"
  for (const key of ["1p-ignore", "bwignore", "lpignore"]) input.setAttribute("data-" + key, "true")
  input.setAttribute("data-form-type", "other")
  input.setAttribute("autocapitalize", "off")
  input.enterKeyHint = "go"
  input.placeholder = "yourname"
  input.spellcheck = false
  input.pattern = ".*\\S.*"
  const { art, change } = shapes()
  const yearPicker = () => yearField(firstYear(origin), current, year, (y) => {
    if (y === year) return
    year = y
    change()
  })
  const username = el("label", "field", el("span", "name", "AniList username"), input)
  const fields = box("fields"),
    help = p("", "small"),
    source = el("fieldset", "source")
  const sources = ["anilist", "mal", "anidb"] as const
  const hints = sources.map(id => el("span", "", id === "anilist" ? "Your list needs to be public." : exporters[id].help))
  help.append(...hints)
  const form = el("form", "", source, fields)
  const selection = importSelection((read, submitted) => {
    if (!form.isConnected) return
    // The other half of a list may come in a second go.
    const old = exported[read.site]
    const same = old?.name === read.name ? old : undefined
    exported[read.site] = { ...read, anime: read.anime.length ? read.anime : (same?.anime ?? []), manga: read.manga.length ? read.manga : (same?.manga ?? []) }
    origin = read.site
    if (submitted && year >= firstYear(origin)) void load(submit)
    else start()
  }, (reason) => {
    if (form.isConnected && origin !== "anilist") start(refusals(origin)[reason], 25)
  })
  const from = () => {
    selection.cancel()
    if (year < firstYear(origin)) {
      year = usual
      change()
    }
    const years = yearPicker()
    hints.forEach((hint, i) => hint.style.visibility = sources[i] === origin ? "visible" : "hidden")
    form.querySelector("a")?.remove()
    if (origin === "anilist") {
      fields.replaceChildren(username, years)
      return
    }
    const exporter = exporters[origin]
    fields.replaceChildren(fileField(origin, selection.read), years)
    // Done its job once the file is here.
    if (exported[origin]) return
    const page = el("a", "btn alt", "Open " + exporter.name + "’s export page")
    page.href = exporter.page
    page.target = "_blank"
    page.rel = "noopener"
    fields.before(page)
  }
  source.append(...sources.map((id) => {
    const radio = el("input")
    radio.type = "radio"
    radio.name = "source"
    radio.checked = origin === id
    radio.onchange = () => {
      origin = id
      form.querySelectorAll(".error,.others").forEach((e) => e.remove())
      from()
    }
    return el("label", "", radio, id === "anilist" ? "AniList" : exporters[id].name)
  }))
  source.setAttribute("aria-label", "Where your list is")
  from()
  const submit = el("button", "btn", error ? "Try again" : "Make my recap")
  if (error) {
    const message = p(error, "error")
    message.id = "error"
    message.setAttribute("role", "alert")
    form.append(message)
    input.setAttribute("aria-describedby", "error")
    input.setAttribute("aria-invalid", "true")
  }
  const adult = el("input")
  adult.type = "checkbox"
  adult.setAttribute("role", "switch")
  adult.autocomplete = "off"
  adult.checked = includeNSFW
  adult.onchange = () => { includeNSFW = adult.checked }
  form.append(el("label", "nsfw", "Include NSFW Titles", adult), submit)
  form.onsubmit = (e) => {
    e.preventDefault()
    if (origin === "anilist") name = input.value.trim()
    else if (selection.deferSubmit()) return
    void load(submit)
  }
  body.append(
    el("h1", "logo", site),
    art,
    p("Your year in anime and manga.", "lead"),
    push(),
    form,
    help,
  )
  if (others.length)
    form.append(
      box(
        "others",
        ...others.slice(0, 6).map((y) => {
          const b = button(
            y.year + ", " + count(y.count, "title"),
            () => {
              name = input.value.trim() || name
              year = y.year
              void load(b)
            },
            "btn alt",
          )
          return b
        }),
      ),
    )
  if (error) queueMicrotask(() => fields.querySelector("input")!.focus())
}
function loading(progress: Progress, from?: HTMLElement) {
  clearInterval(timer)
  const { body } = screen(
    progress.step === "waiting" ? 85 : 145,
    "loading",
    from && { from: from.getBoundingClientRect() },
  )
  const waiting = progress.step === "waiting"
  const label = p(origin === "anilist" ? "Reading your AniList entries." : "Looking up covers and details for your export.")
  label.setAttribute("role", "status")
  let point = 0
  if (progress.step === "history") {
    label.textContent = "Checking the dates of " + count(progress.entries, "title") + "."
    point = 4
  } else if (waiting) {
    const tick = () => {
      const seconds = Math.ceil((progress.until - Date.now()) / 1000)
      if (seconds <= 0) {
        loading({ step: "list" })
        return
      }
      label.textContent =
        "It allows a set number of requests per minute. We’ll carry on in " +
        count(seconds, "second") +
        ", from where we stopped."
    }
    timer = window.setInterval(tick, 1000)
    tick()
  }
  const spinner = shape("cookie")
  if (!still.matches) {
    // Each step springs into the next shape with a quarter turn. The page clock keeps it going
    // when this screen is drawn again.
    const steps: Shape[] = ["cookie", "clover", "burst", "soft", "sunny", "cookie"]
    spinner.animate(
      steps.map((kind, i) => ({ clipPath: polygon(kind), rotate: i * 72 + "deg", easing: spring().easing })),
      { duration: 4000, iterations: Infinity },
    ).startTime = 0
  }
  body.append(
    heading(waiting ? "AniList asked us to slow down" : "Drawing the in-betweens"),
    label,
    wave(point, 7),
    box("spinner", spinner),
    button("Back", () => start(), "plain"),
  )
}
async function load(from?: HTMLElement) {
  reset()
  const { signal } = (controller = new AbortController())
  loading({ step: "list" }, from)
  try {
    const options: LoadOptions = {
      includeNSFW,
      signal,
      onProgress: (progress) => {
        if (!signal.aborted && !recap) loading(progress)
      },
    }
    const result = await (origin === "anilist" ? loadRecap(name, year, options) : loadExport(exported[origin]!, year, options))
    if (!signal.aborted) begin(result)
  } catch (e) {
    if (signal.aborted) return
    clearInterval(timer)
    const error = e instanceof RecapFailure ? e.error : { kind: "offline" as const }
    if (error.kind === "not-found")
      return start(
        "No public AniList profile has this name. Check the spelling, or set your profile to public in AniList.",
        25,
      )
    if (error.kind === "empty-year")
      start(
        "Nothing watched or read in " +
          year +
          (origin === "anilist"
            ? ". There are no dates or logged activity for that year. Try another year."
            : ". No title in your export has a date in that year. Try another year."),
        235,
        error.years.filter((y) => y.year >= firstYear(origin) && y.year <= current),
      )
    else start("AniList is unreachable. Check your connection or try again in a moment.", 25)
  }
}
function begin(r: Recap) {
  answers = new Answers()
  clearInterval(timer)
  recap = r
  name = r.name
  year = r.year
  index = 0
  asked = false
  met.clear()
  reached = 0
  // The loading shape opens up into the first card.
  const spinner = stage.querySelector(".spinner .shape")
  show(spinner ? { from: spinner.getBoundingClientRect() } : undefined)
  void japanese()
}
// The rest costs several requests, so it waits until someone is actually reading.
function more() {
  const { signal } = controller ?? {}
  if (asked) return
  asked = true
  void recap?.more?.((r) => {
    if (signal?.aborted || !recap) return
    const old = recap.cards,
      { id } = old[index]
    recap = r
    const at = r.cards.findIndex((c) => c.id === id)
    index = at < 0 ? Math.min(index, r.cards.length - 1) : at
    // Themes arriving late are an addition, not a correction.
    const same = (id: Card["id"]) => {
      const [a, b] = [old, r.cards].map((cards) =>
        JSON.stringify(cards.find((c) => c.id === id), (key, value) => (key === "tropes" ? undefined : value)),
      )
      return a === b
    }
    for (const c of old) if (!same(c.id)) answers.forget(c.id)
    if (same(id)) controls(stage.lastElementChild as HTMLElement)
    else show()
    preload()
  })
}
function go(i: number) {
  if (!recap || i < 0 || i >= recap.cards.length || i === index) return
  const back = i < index
  more()
  const page = stage.lastElementChild!
  if (!back && page.matches(".question")) {
    answers.skip(recap.cards[index].id)
    return reveal(places(page))
  }
  index = i
  // Both ways it is the Next button that the card comes from.
  const button = page.querySelector("nav button:last-child")!
  show({ from: button.getBoundingClientRect(), back })
}
/** From a question to its answer: what stays on screen moves to its new place. */
function reveal(from: Map<string, DOMRect>) {
  const { id } = recap!.cards[index]
  const page = show()
  if (id === "type") grow(from, page)
  else flip(from, page)
  live.textContent = answers.results.get(id) ?? ""
}
function controls(page: HTMLElement) {
  const { length } = recap!.cards
  const bar = wave(index + 1, length, reached * length)
  reached = (index + 1) / length
  const count = index + 1 + " of " + length
  const existing = page.querySelector("nav span")
  if (existing) {
    existing.textContent = count
    page.querySelector(".strip")!.replaceChildren(bar)
    return
  }
  const back = button("Back", () => (index ? go(index - 1) : start()), "plain")
  const next = button("Next", () => go(index + 1), "plain")
  next.disabled = index === length - 1
  page.prepend(box("strip", bar))
  page.append(el("nav", "", back, el("span", "", count), next))
}
/** Only the first visit of a card or question makes an entrance. */
function first(page: HTMLElement, key: string) {
  if (met.has(key)) return
  met.add(key)
  page.classList.add("fresh")
}
function show(move?: { from: DOMRect; back?: boolean }) {
  const c = recap!.cards[index]
  const hue = tones(recap!.cards)[index]
  const { body, page } = screen(hue, "story " + c.id, move)
  controls(page)
  const say = (text: string) => (live.textContent = text)
  if (answers.ask(body, c, reveal, say)) {
    first(page, c.id + "?")
    focus(body)
    return page
  }
  first(page, c.id)
  if (c.id === "notes") void handwriting()
  if (c.id === "share") share(body, c.summary, hue)
  else draw(body, c, hue)
  const answer = answers.results.get(c.id)
  if (answer) body.querySelector("h1,h2")?.after(p(answer, "feedback pop"))
  focus(body)
  preload()
  return page
}
function draw(body: HTMLElement, c: Exclude<Card, { id: "share" }>, hue: number) {
  const uncover = () => {
    const from = places(body)
    answers.results.set("notes", "")
    const page = show()
    page.classList.add("fresh")
    flip(from, page)
  }
  renderCard(body, c, name, year, uncover, hue, recap!.kind === "manga", answers)
}
let warm: HTMLElement[] = []
/** Draws the next two cards out of sight, so their pictures load in exactly the sizes they need. */
function preload() {
  warm = recap!.cards.slice(index + 1, index + 3).map((c) => {
    const ahead = box()
    if (c.id === "share") ahead.append(...[...c.summary.top, ...(c.summary.most ?? [])].map((a) => picture(a.cover)))
    else draw(ahead, c, 0)
    if (c.id === "shelf") ahead.append(...c.duels.flat().map((a) => cover(a)))
    return ahead
  })
}
function picture(src: string) {
  const image = new Image()
  image.crossOrigin = "anonymous"
  if (src) image.src = src
  return image
}
function share(body: HTMLElement, s: Summary, hue: number, shared = false) {
  const image = summaryImage(s, hue)
  body.append(heading(shared ? s.name + "’s " + s.year : "Take it with you"))
  image.canvas.classList.add("pop")
  body.append(box("poster", shape("sunny"), image.canvas), push())
  if (shared) {
    body.append(
      button("Make yours", () => {
        name = ""
        year = usual
        start()
      }),
    )
    return
  }
  const copy = button(
    "Copy link",
    async () => {
      const url = location.origin + location.pathname + encodeSummary(s)
      try {
        await navigator.clipboard.writeText(url)
        copy.textContent = "Copied!"
      } catch {
        const input = el("textarea")
        input.readOnly = true
        input.value = url
        popup(p("Copy this link"), input)
        input.select()
      }
    },
    "btn alt",
  )
  body.append(
    button("Save image", () => save(image.ready, String(s.year))),
    copy,
    button(origin === "anilist" ? "Another year or username" : "Another year or list", () => start(), "quiet"),
  )
}
let touch: Touch | undefined,
  sides: number[] = []
stage.addEventListener(
  "touchstart",
  (e) => {
    touch =
      e.touches.length === 1 && !(e.target as Element).closest("input,button") ? e.touches[0] : undefined
    // Over the notes a swipe moves them, and only the end of the row goes on to the next card.
    sides = (e.target as Element).closest(".said") ? [1, -1].filter((side) => beside(side)) : []
  },
  { passive: true },
)
stage.addEventListener(
  "touchend",
  (e) => {
    if (!touch) return
    const dx = e.changedTouches[0].clientX - touch.clientX,
      dy = e.changedTouches[0].clientY - touch.clientY
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (!sides.includes(-Math.sign(dx))) {
        e.preventDefault()
        go(index - Math.sign(dx))
      }
    }
    touch = undefined
  },
  { passive: false },
)
stage.onclick = (e) => {
  if (
    desktop.matches ||
    !recap ||
    (e.target as Element).closest("input,button,a,nav,dialog,.guess") ||
    window.getSelection()?.toString()
  )
    return
  const r = stage.lastElementChild!.getBoundingClientRect(),
    x = (e.clientX - r.left) / r.width
  if (x < 0 || x > 1) return
  if (x < 1 / 3) go(index - 1)
  if (x > 2 / 3) go(index + 1)
}
stage.addEventListener(
  "wheel",
  (e) => {
    const row = (e.target as Element).closest<HTMLElement>(".said")
    const body = row?.parentElement
    // A plain mouse wheel only goes up and down.
    if (!row || !body || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || body.scrollHeight > body.clientHeight + 12) return
    if (!beside(Math.sign(e.deltaY))) return
    e.preventDefault()
    glide(row, (gliding === row ? goal : row.scrollLeft) + e.deltaY * (e.deltaMode ? 40 : 1))
  },
  { passive: false },
)
window.onkeydown = (e) => {
  if (
    (e.target as Element).closest("input") ||
    !recap ||
    document.querySelector("dialog[open]") ||
    e.altKey ||
    e.metaKey ||
    e.ctrlKey
  )
    return
  if (
    desktop.matches &&
    (e.key === " " || e.key === "Enter") &&
    !(e.target as Element).closest("a,button,input,textarea")
  ) {
    e.preventDefault()
    go(index + 1)
  }
  if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
    e.preventDefault()
    const side = e.key === "ArrowRight" ? 1 : -1
    if (!slide(side)) go(index + side)
  }
}
async function route() {
  reset()
  if (location.hash.startsWith("#s=")) {
    const s = decodeSummary(location.hash)
    if (s) {
      name = s.name
      year = s.year
      const h = tones([{ id: "share", summary: s }])[0]
      share(screen(h, "shared").body, s, h, true)
    } else {
      start()
      popup(p("This recap link is incomplete. Ask for the full link or make your own."))
    }
  } else if (new URLSearchParams(location.search).has("demo")) {
    const { demoRecap } = await import("./lib/demo")
    begin(demoRecap(new URLSearchParams(location.search).get("demo") === "manga" ? "manga" : "anime"))
  } else start()
}
window.onhashchange = route
tips()
void route()

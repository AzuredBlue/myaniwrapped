import { Answers } from "./ui/questions"
import "@fontsource-variable/google-sans-flex/wdth.css"
import { shape, theme, tones, wave, transition, polygon } from "./ui/theme"
import "./styles/main.css"
import type { Card, Note, Progress, Recap, Summary } from "./lib/types"
import { decodeSummary, encodeSummary, loadRecap, RecapFailure } from "./lib/index"
import { box, button, el, heading, p, popup, push, site, desktop, small, count } from "./ui/dom"
import { notesView, renderCard } from "./ui/cards"
import { summaryImage, save } from "./ui/images"
import { handwriting, japanese } from "./ui/fonts"

let answers = new Answers()
const live = el("div", "sr")
live.setAttribute("aria-live", "polite")
document.body.append(live)
const stage = document.querySelector("main")!
const current = new Date().getFullYear()
let name = "",
  year = current,
  controller: AbortController | undefined,
  timer: number | undefined
let recap: Recap | undefined,
  index = 0,
  note: Note | undefined,
  picking = false,
  asked = false
try {
  name = localStorage.getItem("last-name") || ""
} catch {}

function screen(hue: number, id = "", direction = 0) {
  const old = stage.lastElementChild as HTMLElement | null
  const body = box("body")
  const page = el("section", id, body)
  theme(page, hue)
  theme(document.body, hue)
  body.tabIndex = -1
  queueMicrotask(() => {
    if (!body.isConnected || body.querySelector(".take,.runners,.group") || id === "picker") return
    // Keep mobile reading order and put the illustration in the right column on desktop.
    const children = Array.from(body.children)
    const art = children.findIndex((node) =>
      node.matches(".art,.hero,.rows,.featured,.marathon,.covered,canvas,.shapes,.spinner"),
    )
    if (art < 0) return
    body.replaceChildren(
      box("copy", ...children.slice(0, art)),
      children[art],
      box("after", ...children.slice(art + 1)),
    )
  })
  stage.replaceChildren(page)
  // These screens already say all of it.
  if (!/start|opening|share/.test(id)) page.append(el("footer", "", site + (name ? ", " + name : "") + " " + year))
  if (old && direction) queueMicrotask(() => transition(old, page, Math.sign(direction)))
  return { body, page }
}
function shapes() {
  return box("shapes", shape("cookie"), shape("clover"), shape("sunny"))
}
function focus(body: HTMLElement) {
  body.setAttribute("aria-label", body.querySelector("h1,h2")?.textContent || "Recap")
  body.focus({ preventScroll: true })
}
function reset() {
  controller?.abort()
  clearInterval(timer)
  recap = undefined
  note = undefined
  picking = false
}
function start(error = "", hue = 52, years: Recap["years"] = []) {
  reset()
  history.replaceState(null, "", location.pathname)
  const { body } = screen(hue, "start")
  const input = el("input")
  input.value = name
  input.required = true
  input.maxLength = 20
  input.autocomplete = "username"
  input.placeholder = "yourname"
  input.spellcheck = false
  input.pattern = ".*\\S.*"
  const select = el("select")
  for (let y = current; y >= 1980; y--) select.add(new Option(String(y), String(y), false, y === year))
  select.onchange = () => {
    year = Number(select.value)
  }
  const form = el(
    "form",
    "",
    box("fields", el("label", "", "AniList username", input), el("label", "", "Year", select)),
  )
  const submit = el("button", "btn", error ? "Try again" : "Make my recap")
  if (error) {
    const message = p(error, "error")
    message.id = "error"
    message.setAttribute("role", "alert")
    form.append(message)
    input.setAttribute("aria-describedby", "error")
    input.setAttribute("aria-invalid", "true")
  }
  form.append(submit)
  form.onsubmit = (e) => {
    e.preventDefault()
    name = input.value.trim()
    try {
      localStorage.setItem("last-name", name)
    } catch {}
    void load()
  }
  body.append(
    el("h1", "logo", site),
    shapes(),
    p("Your year in anime and manga.", "lead"),
    push(),
    form,
    p("Free, no login. Your list needs to be public. This browser remembers your last username.", "small"),
  )
  for (const y of years)
    form.append(
      button(
        y.year + ", " + count(y.count, "title"),
        () => {
          year = y.year
          void load()
        },
        "btn alt",
      ),
    )
  if (error) queueMicrotask(() => input.focus())
}
function loading(progress: Progress) {
  clearInterval(timer)
  const { body } = screen(progress.step === "waiting" ? 85 : 52, "loading")
  const waiting = progress.step === "waiting"
  const label = p("Reading your AniList entries.")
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
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
    spinner.animate(
      [polygon("cookie"), polygon("clover"), polygon("sunny"), polygon("cookie")].map((clipPath) => ({
        clipPath,
      })),
      { duration: 3200, iterations: Infinity },
    )
  body.append(
    heading(waiting ? "AniList asked us to slow down" : "Drawing the in-betweens"),
    label,
    wave(point, 7),
    box("spinner", spinner),
    button("Back", () => start(), "plain"),
  )
}
async function load() {
  reset()
  const { signal } = (controller = new AbortController())
  loading({ step: "list" })
  try {
    const result = await loadRecap(name, year, {
      signal,
      onProgress: (progress) => {
        if (!signal.aborted && !recap) loading(progress)
      },
    })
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
          ". There are no dates or logged activity for that year. Try another year.",
        235,
        error.years,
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
  show()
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
    // A note that is no longer in the year must not stay in the image.
    const notes = r.cards.find((c) => c.id === "notes")?.notes ?? []
    note = note && notes.find((n) => n.anime.id === note!.anime.id && n.text === note!.text)
    if (picking && same("notes")) return
    if (same(id) && (id !== "share" || same("notes"))) controls(stage.lastElementChild as HTMLElement)
    else show()
  })
}
function go(i: number) {
  if (!recap || picking || i < 0 || i >= recap.cards.length || i === index) return
  const direction = i - index
  more()
  if (direction > 0 && stage.querySelector("section:last-child.question")) {
    answers.results.set(recap.cards[index].id, "")
    return show()
  }
  index = i
  show(direction)
}
function controls(page: HTMLElement) {
  const existing = page.querySelector("nav span")
  if (existing) {
    existing.textContent = index + 1 + " of " + recap!.cards.length
    page.querySelector(".strip")!.replaceChildren(wave(index + 1, recap!.cards.length))
    return
  }
  const cards = recap!.cards
  const strip = box("strip", wave(index + 1, cards.length))
  const back = button("Back", () => (index ? go(index - 1) : start()), "plain")
  const next = button("Next", () => go(index + 1), "plain")
  next.disabled = index === cards.length - 1
  page.prepend(strip)
  page.append(el("nav", "", back, el("span", "", index + 1 + " of " + cards.length), next))
}
function show(direction = 0) {
  picking = false
  const c = answers.apply(recap!.cards[index])
  const hue = tones(recap!.cards)[index]
  const { body, page } = screen(hue, "story " + c.id, direction)
  controls(page)
  if (
    answers.ask(body, c, () => {
      show()
      live.textContent = answers.results.get(c.id) ?? ""
      stage.lastElementChild!.classList.add("answered")
    })
  ) {
    focus(body)
    return
  }
  if (c.id === "notes") void handwriting()
  if (c.id === "share") share(body, c.summary, hue)
  else
    renderCard(
      body,
      c,
      name,
      year,
      () => {
        if (c.id === "notes") {
          body.replaceChildren(...notesView(c.notes))
          body.scrollTop = 0
          focus(body)
        }
      },
      hue,
      recap!.kind === "manga",
      answers,
    )
  const answer = answers.results.get(c.id)
  if (answer) body.querySelector("h1,h2")?.after(p(answer, "feedback"))
  const group = Array.from(body.querySelectorAll(":scope > :is(.genre,.take,.dr,.cour)"))
  if (group.length) {
    const rows = box("rows")
    group[0].before(rows)
    rows.append(...group)
  }
  focus(body)
  preload(recap!.cards[index + 1])
}
function preload(card?: Card) {
  if (!card || card.id === "voice") return
  const covers =
    card.id === "seasons"
      ? Object.values(card.seasons).flatMap((shows) => shows.slice(0, 4).map((a) => small(a.cover)))
      : card.id === "next" || card.id === "dropped"
        ? card.shows.map((a) => small(a.cover))
        : Array.from(JSON.stringify(card).matchAll(/"cover":"(https:[^"]+)"/g), (m) => m[1])
  for (const src of covers) {
    if (!src) continue
    const image = new Image()
    image.crossOrigin = "anonymous"
    image.src = src
  }
}
function choose(notes: Note[]) {
  picking = true
  const { body } = screen(95, "picker")
  let selected = notes.find((n) => n.text === note?.text) ?? notes[0]
  body.append(heading("Pick one note to add"))
  const choices = notes.map((n) => {
    const b = button(
      "",
      () => {
        selected = n
        mark()
      },
      "pick",
    )
    b.append(p(n.text, "hand long"), p(n.anime.title, "small"))
    return b
  })
  function mark() {
    choices.forEach((b, i) => b.setAttribute("aria-pressed", String(notes[i] === selected)))
  }
  mark()
  body.append(
    ...choices,
    push(),
    p("Anyone who sees the image can read it."),
    button("Add to image", () => {
      note = selected
      show()
    }),
    button(
      "Leave notes out",
      () => {
        note = undefined
        show()
      },
      "btn alt",
    ),
    button("Back", () => show(), "plain"),
  )
  focus(body)
}
function share(body: HTMLElement, s: Summary, hue: number, shared = false) {
  const image = summaryImage(s, hue, note)
  body.append(image.canvas, push())
  if (shared) {
    body.append(
      button("Make yours", () => {
        name = ""
        year = current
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
  const actions = box("actions", copy)
  const notes = recap!.cards.find((c) => c.id === "notes")?.notes
  if (notes?.length)
    actions.append(button(note ? "Change note" : "Add a note", () => choose(notes), "btn alt"))
  body.append(
    button("Save image", () => save(image.ready, String(s.year))),
    actions,
    button("See another year, or try a friend’s username.", () => start(), "plain small"),
  )
}
let touch: Touch | undefined
stage.addEventListener(
  "touchstart",
  (e) => {
    touch =
      e.touches.length === 1 && !(e.target as Element).closest("input,button") ? e.touches[0] : undefined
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
      e.preventDefault()
      go(index - Math.sign(dx))
    }
    touch = undefined
  },
  { passive: false },
)
stage.onclick = (e) => {
  if (
    desktop.matches ||
    !recap ||
    (e.target as Element).closest("input,button,nav,dialog,.guess") ||
    window.getSelection()?.toString()
  )
    return
  const r = stage.lastElementChild!.getBoundingClientRect(),
    x = (e.clientX - r.left) / r.width
  if (x < 0 || x > 1) return
  if (x < 1 / 3) go(index - 1)
  if (x > 2 / 3) go(index + 1)
}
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
  if (picking) {
    if (e.key === "Escape") show()
    return
  }
  if (
    desktop.matches &&
    (e.key === " " || e.key === "Enter") &&
    !(e.target as Element).closest("button,input,select,textarea")
  ) {
    e.preventDefault()
    go(index + 1)
  }
  if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
    e.preventDefault()
    go(index + (e.key === "ArrowRight" ? 1 : -1))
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
void route()

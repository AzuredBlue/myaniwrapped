import type { Card, Anime, Season, StudioPick, VoicePick } from "../lib/types"
import { box, el, cover, link, longest, p, heading, title, count, number, desktop } from "./dom"
import { badge } from "./questions"
import { shape, polygon, type Shape } from "./theme"

type Mine = Exclude<Card, { id: "notes" | "fight" | "shelf" | "share" }>
type Child = Node | string

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
const day = (s: string, opts: Intl.DateTimeFormatOptions) => new Date(s + "T12:00:00").toLocaleDateString("en-US", opts)
const months = ["Jan", "Feb", "March", "April", "May", "June", "July", "Aug", "Sept", "Oct", "Nov", "Dec"]
const whole = (month: number) => new Date(2000, month - 1, 1).toLocaleDateString("en-US", { month: "long" })
const plain = (a: Anime) => el("b", "title", a.title)

/** Every card is one element that fills the body, so its parts can be sized from the room there is. */
function card(body: HTMLElement, id: string, cls: string, ...children: Child[]) {
  body.append(box("k k-" + id + (cls && " " + cls), box("in", ...children)))
}
function vars<T extends HTMLElement>(node: T, values: Record<string, string | number>) {
  for (const name in values) node.style.setProperty("--" + name, String(values[name]))
  return node
}
/** Springs in as number `i` of its card. */
function pop<T extends HTMLElement>(node: T, i: number) {
  node.classList.add("pop")
  return vars(node, { i })
}
/** Text on a Material shape, with a ring in the card's color so it can lie over something else. */
function sticker(kind: Shape, cls: string, ...children: Child[]) {
  const ring = el("i", "ring")
  ring.style.clipPath = polygon(kind)
  return box("sticker " + cls, ring, shape(kind), box("on", ...children))
}
/** A number sized to its own length. */
const big = (text: string, cls = "") => vars(el("strong", "big " + cls, text), { len: text.length })

function face(kind: "character" | "staff", id: number, name: string, url: string, mask?: Shape) {
  const holder = link(kind, id, "face", name.slice(0, 1))
  if (!id) holder.setAttribute("role", "img")
  holder.setAttribute("aria-label", name + (id ? ", on AniList" : ""))
  if (mask) holder.style.clipPath = polygon(mask)
  if (url) {
    const img = el("img")
    img.alt = ""
    img.draggable = false
    img.onload = () => holder.replaceChildren(img)
    img.src = url
  }
  return holder
}

function opening(c: Extract<Mine, { id: "opening" }>, body: HTMLElement, verb: string) {
  const shows = c.covers.slice(0, 6)
  const cols = [1, 1, 2, 3, 2, 3, 3][shows.length]
  const wall = box("wall3")
  for (let j = 0; j < cols; j++)
    wall.append(box("", ...shows.filter((_, i) => i % cols === j).map((a, i) => pop(cover(a), i * cols + j))))
  const stage = box("stage", shape("cookie"), wall)
  vars(stage, { cols, lines: Math.max(1, Math.ceil(shows.length / cols)), lift: cols > 1 ? 0.5 : 0 })
  const h1 = el("h1", "", vars(el("span", "who", c.name + "’s"), { len: c.name.length + 2 }), " ", big(String(c.year)))
  card(body, c.id, "", h1, stage, p("Everything you " + (c.mixed ? "watched and read" : verb) + " in " + c.year + ", whenever it came out." +
    (c.bare ? " Some details were unavailable. Missing covers show titles instead." : ""), "small"))
}

function damage(c: Extract<Mine, { id: "damage" }>, body: HTMLElement, kind: string, verb: string) {
  const outs = box("outs")
  const most = Math.max(...Object.values(c.outcomes))
  const looks = { finished: "sunny", watching: "clover", paused: "soft", dropped: "soft" } as const
  let i = 1
  for (const key of ["finished", "watching", "paused", "dropped"] as const) {
    const n = c.outcomes[key]
    if (!n) continue
    const mark = sticker(looks[key], key, vars(el("b", "", number(n)), { len: Math.max(2, number(n).length * 0.82).toFixed(2) }), key === "watching" ? "still going" : key === "paused" && c.stopped ? "stopped" : key)
    outs.append(pop(vars(mark, { s: Math.max(0.84, Math.sqrt(n / most)).toFixed(2) }), i++))
  }
  const facts = box("facts")
  if (c.episodes) {
    const least = c.partial ? "At least " : ""
    facts.append(p(least + count(c.episodes, c.kind === "manga" ? "chapter" : "episode")))
    if (c.kind === "manga" ? c.volumes : c.hours)
      facts.append(p(c.kind === "manga" ? count(c.volumes!, "volume") : (least ? "about " : "About ") + count(c.hours, "hour")))
  }
  card(
    body, c.id, "",
    heading("You " + verb),
    box("total3", sticker("sunny", "sun", big(number(c.total)), kind), outs),
    facts,
    box("formats", ...c.formats.map((f) => {
      const part = box("", el("strong", "", String(f.count)), f.key)
      part.style.flexGrow = String(f.count)
      return part
    })),
    ...(c.undated ? [p(number(c.undated) + " more " + (c.undated === 1 ? "has" : "have") + " no dates on AniList, so they could not be placed in a year.", "small")] : []),
  )
}

function manga(c: Extract<Mine, { id: "manga" }>, body: HTMLElement) {
  // More chapters, bigger book, but the last one still has to be readable.
  const most = Math.max(1, c.top[0]?.episodesInYear ?? 1)
  const sizes = c.top.map((a) => Math.max(0.5, (a.episodesInYear / most) ** 0.4))
  const books = box("books", ...c.top.map((a, i) => pop(vars(box("book",
    cover(a),
    box("t",
      ...(a.episodesInYear ? [el("p", "ch", big(number(a.episodesInYear)), a.episodesInYear === 1 ? " chapter" : " chapters")] : []),
      plain(a),
    )), { w: sizes[i].toFixed(3) }), i)))
  vars(books, { sum: sizes.reduce((a, b) => a + b, 0).toFixed(3), n: c.top.length })
  const across = (c.chapters ? "across " : "") + number(c.total) + " manga"
  card(body, c.id, "n" + c.top.length,
    heading(c.first ? "You read" : "Meanwhile, on paper…"),
    c.chapters
      ? box("sum", ...(c.partial ? [el("span", "", "at least")] : []), big(number(c.chapters)), el("span", "", (c.chapters === 1 ? "chapter " : "chapters ") + across))
      : box("sum", big(number(c.total)), el("span", "", "manga")),
    books)
}

const signs: Record<Season, Shape> = { winter: "burst", spring: "clover", summer: "sunny", fall: "cookie" }
/** Seasons stacked: the most covers in the largest size that fits, and how many each season can show.
    `label` is the least height of a row. */
type Fit = { cols: number; lines: number; size: number; most: number; each?: number[] }
function pile(counts: number[], width: number, height: number, label: number, least: number): Fit {
  for (let most = Math.max(...counts, 1); ; most--) {
    let best = { cols: 1, lines: 1, size: 0, most }
    for (let cols = 1; cols <= 12; cols++) {
      const rows = counts.map((n) => Math.ceil(Math.min(n, most) / cols))
      let size = width / cols
      while (size > 1 && rows.reduce((sum, n) => sum + Math.max(label, n * size * 1.5), 0) > height) size--
      if (size > best.size) best = { cols, lines: height / size / 1.5, size, most }
    }
    if (best.size >= least || most === 1) return best
  }
}
/** Seasons side by side: covers of one size, and a season with more of them gets a wider column. */
function towers(counts: number[], width: number, height: number, label: number, largest: number, least: number): Fit {
  for (let most = Math.max(...counts, 1); ; most--)
    for (let size = Math.floor(largest); size >= least || most === 1; size--) {
      const lines = Math.max(1, Math.floor(height / size / 1.5))
      const each = counts.map((n) => Math.max(1, Math.ceil(Math.min(n, most) / lines)))
      if (size <= 20 || each.reduce((sum, n) => sum + Math.max(label, n * size), 0) <= width) return { cols: 0, lines, size, most, each }
    }
}
function seasons(c: Extract<Mine, { id: "seasons" }>, body: HTMLElement) {
  const all = Object.entries(c.seasons) as [Season, Anime[]][]
  // Hidden titles count, but an empty cover would only raise questions.
  const seen = all.map(([, shows]) => shows.filter((a) => a.id))
  const counts = seen.map((shows) => shows.length)
  const fit = () => {
    // A card drawn ahead has no size yet, so it takes that of the one on screen.
    const from = body.isConnected ? body : (document.querySelector("section:last-child > .body") ?? body)
    const { paddingLeft, paddingRight } = getComputedStyle(from)
    const w = from.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight), h = from.clientHeight
    const u = Math.max(1, w / 1240) // as --px in shell.css
    return desktop.matches
      ? towers(counts, w - 170 * u, h * 0.82 - 150 * u, 200 * u, 150 * u, 52)
      : pile(counts, w - 106, Math.max(260, h - 214), h < 600 ? 64 : 80, 34)
  }
  const draw = (best: ReturnType<typeof fit>) =>
    vars(box("cols", ...all.map(([season, shows], i) => {
      const more = counts[i] > best.most, most = more ? best.most - 1 : best.most
      const covers = box("pile", ...seen[i].slice(0, most).map((a) => cover(a, best.size <= 110)))
      if (more) covers.append(box("plus", "+" + (shows.length - most)))
      return vars(pop(box("col" + (c.best === season ? " best" : ""),
        box("which", sticker(signs[season], "", el("b", "", String(shows.length))), el("h3", "", cap(season))),
        covers), i), { each: best.each?.[i] ?? 0 })
    })), { cols: best.cols, lines: best.lines.toFixed(2), size: best.size + "px" })
  let now = fit(), cols = draw(now)
  const month = c.bestMonth && whole(c.bestMonth.month)
  card(body, c.id, "",
    heading(c.best ? cap(c.best) + " was your season" : "You kept a steady pace"),
    p("Every " + (c.kind === "manga" ? "manga" : "anime") + " you finished, by season." + (month ? " " + month + " alone: " + c.bestMonth!.count + "." : ""), "small"),
    cols)
  new ResizeObserver(() => {
    if (!cols.isConnected) return
    const next = fit()
    if (next.cols === now.cols && next.most === now.most && Math.abs(next.lines - now.lines) < 0.05 && (!next.each || next.size === now.size)) return
    now = next
    const fresh = draw(now)
    fresh.querySelectorAll(".pop").forEach((e) => e.classList.remove("pop"))
    cols.replaceWith(fresh)
    cols = fresh
    body.dispatchEvent(new Event("scroll")) // there may be less below now
  }).observe(body)
}

function type(c: Extract<Mine, { id: "type" }>, body: HTMLElement) {
  const top = c.genres[0].count
  const single = top !== c.genres[1]?.count
  card(body, c.id, "",
    heading("You had a type"),
    p("Out of " + number(c.total) + " " + c.kind + ".", "small"),
    box("list", ...c.genres.map((g, i) => {
      const high = single && !i
      return pop(vars(box("genre" + (high ? " highest" : ""),
        box("pill"),
        vars(el("b", "", g.name), { len: Math.max(6, g.name.length) }),
        high ? sticker("sunny", "", big(String(g.count))) : el("span", "", String(g.count)),
      ), { part: (g.count / top).toFixed(4) }), i)
    })),
    ...(c.tropes.length
      ? [box("themes", p("Common themes", "small"), ...c.tropes.map((t, i) => pop(el("span", "", t.name + " ", el("b", "", String(t.count))), i + 4)))]
      : []))
}

function studio(s: StudioPick, i: number, best: boolean) {
  const tags = box("tags")
  if (best) tags.append(el("span", "", "Highest scored"))
  if (s.favourite) tags.append(el("span", "", "One of your favourites"))
  return pop(box("st r" + (i + 1),
    el("strong", "pos", "#" + (i + 1)),
    box("who", vars(el("h3", "", s.name), { word: longest(s.name) }),
      el("p", "", s.count + " anime", ...(s.average != null ? [el("span", "avg", ", " + Number(s.average.toFixed(1)) + " average")] : [])),
      ...(tags.childElementCount ? [tags] : [])),
    vars(box("strip3", ...s.shows.slice(0, i ? 3 : 5).map((a) => cover(a, !desktop.matches))), { n: Math.min(i ? 3 : 5, s.shows.length) })), i)
}

function haul(c: Extract<Mine, { id: "haul" }>, body: HTMLElement) {
  const date = (s: string) => day(s, { month: "short", day: "numeric", year: "numeric" })
  const end = (kind: Shape, word: string, s: string) => box("", shape(kind), p(word), el("b", "", date(s)))
  card(body, c.id, "",
    heading("Finally."),
    el("p", "days", big(number(c.days)), el("span", "", "days")),
    box("path", end("soft", "Started", c.started), el("i", "line"), end("sunny", "Finished", c.finished)),
    pop(cover(c.anime), 1),
    box("what", title(c.anime), p("From the first episode to the last.")))
}

function digging(c: Extract<Mine, { id: "digging" }>, body: HTMLElement) {
  const n = c.shows.length
  const cols = [1, 1, 2, 3, 2, 3, 3, 4, 4][n]
  const parts: Node[] = [heading(
    !n ? "You got there in the end"
      : c.older > c.newer ? "Most of your " + c.year + " wasn’t from " + c.year
        : c.older === c.newer ? "Old and new in " + c.year : "You also went back in time")]
  if (n) {
    const ratio = box("ratio")
    for (const [amount, word] of [[c.older, "older"], [c.newer, "from " + c.year]] as const) {
      if (!amount) continue
      const part = box("", el("strong", "", String(amount)), " " + word)
      part.style.flexGrow = String(amount)
      ratio.append(part)
    }
    parts.push(ratio, p(n < c.older ? "The " + n + " oldest, by the year they came out." : n === 1 ? "The only one from before " + c.year + "." : "The ones from before " + c.year + ", by the year they came out.", "small when"), vars(box("aged", ...c.shows.map((a, i) =>
      pop(box("yr", el("strong", "", String(a.releaseYear)), cover(a)), i))), { cols, lines: Math.ceil(n / cols), n }))
  }
  if (c.waited)
    parts.push(pop(box("waited", cover(c.waited.anime),
      box("", p("Sat on your list for"), el("p", "", big(number(c.waited.days)), " days"), p("before you pressed play."), plain(c.waited.anime))), n))
  card(body, c.id, (n ? "" : "alone ") + (c.waited ? "both" : "only"), ...parts)
}

function binge(c: Extract<Mine, { id: "binge" }>, body: HTMLElement) {
  const hours = Math.round(c.minutes / 60)
  const rows = c.shows.map(({ anime, episodes }, i) => {
    const dots = box("marks")
    // One mark per episode, until there are too many to count at a glance.
    if (episodes <= 26) for (let j = 0; j < episodes; j++) dots.append(shape("sunny"))
    return pop(box("sat", cover(anime), box("", plain(anime), p(count(episodes, "episode")), dots)), i + 1)
  })
  card(body, c.id, "n" + c.shows.length,
    heading("One more episode"),
    sticker("burst", "boom", big(String(c.episodes)), c.episodes === 1 ? "episode" : "episodes"),
    p("Your biggest day: " + count(c.episodes, "episode") + (hours ? ", about " + count(hours, "hour") : "") + ", on " + day(c.date, { weekday: "long", month: "long", day: "numeric" }) + ".", "lead"),
    box("sats", ...rows))
}

function faves(c: Extract<Mine, { id: "faves" }>, body: HTMLElement, year: number) {
  const masks: Shape[] = ["cookie", "soft"] // deeper shapes cut faces off
  const people = c.characters.slice(0, 6), loved = c.anime.slice(0, 6)
  const parts: Node[] = [heading("Still a fave"), p("You spent time with them in " + year + ".", "small")]
  if (people.length)
    parts.push(box("cast c" + people.length, ...people.map((x, i) =>
      pop(box("one", face("character", x.id, x.name, x.image, masks[i % 2]), el("b", "", x.name), plain(x.from)), i))))
  if (loved.length)
    parts.push(vars(box("loves l" + loved.length, ...loved.map((a, i) => pop(cover(a), people.length + i))), { n: loved.length }))
  card(body, c.id, people.length ? (loved.length ? "" : "people-only") : "titles-only", ...parts)
}

function voice(c: Extract<Mine, { id: "voice" }>, body: HTMLElement) {
  const [first, ...rest] = c.top
  const role = (r: VoicePick["roles"][number], i: number) => pop(box("part",
    cover(r.anime, true), face("character", r.id, r.character, r.image), box("", el("b", "", r.character), plain(r.anime))), i + 1)
  const others = (v: VoicePick) => v.roles.slice(0, 4)
  const wave = (n: number) => vars(shape("cookie"), { ring: n })
  card(body, c.id, "n" + c.top.length,
    heading("You heard this voice everywhere"),
    box("speaker", wave(2), wave(1), face("staff", first.id, first.name, first.image, "cookie")),
    box("lead3", vars(el("h3", "", first.name), { len: first.name.length }), el("p", "", big(String(first.shows)), " anime")),
    box("parts", ...first.roles.slice(0, 4).map(role)),
    ...(rest.length ? [box("chorus", ...rest.map((v, i) => pop(box("singer o" + (i + 2),
      face("staff", v.id, v.name, v.image, "cookie"),
      box("", el("strong", "pos", "#" + (i + 2)), vars(el("h3", "", v.name), { word: longest(v.name) }), p(v.shows + " anime"), p("as " + others(v).map((r) => r.character).join(", "), "as")),
      box("heads", ...others(v).map((r) => box("", face("character", r.id, r.character, r.image), el("b", "", r.character))))), i + 5)))] : []))
}

function gem(c: Extract<Mine, { id: "gem" }>, body: HTMLElement) {
  const a = c.anime
  card(body, c.id, "",
    heading("Hardly anyone’s here"),
    box("find", shape("soft"), pop(cover(a), 0), pop(sticker("cookie", "gave", "You gave it", big(String(a.score))), 2)),
    box("few", title(a), el("p", "", "Only ", big(number(a.popularity!)), " people have it on their list.")))
}

function dropped(c: Extract<Mine, { id: "dropped" }>, body: HTMLElement, unit: string) {
  const shows = c.shows.slice(0, 3)
  const one = c.total === 1
  card(body, c.id, "n" + shows.length,
    el("h2", "", el("span", "", "It’s not you."), " ", el("span", "", "It’s " + (one ? unit + " " + shows[0].progress : "them") + ".")),
    p(one ? "The only one you dropped. No hard feelings." : "You dropped " + c.total + ". No hard feelings.", "small"),
    box("fallen", ...shows.map((a, i) => pop(box("fall f" + (i + 1), cover(a), box("", plain(a),
      ...(a.progress === null ? [] : [p("Stopped at " + (a.kind === "manga" ? "chapter " : "episode ") + number(a.progress) + (a.totalEpisodes ? " of " + number(a.totalEpisodes) : ""))]))), i))))
}

function next(c: Extract<Mine, { id: "next" }>, body: HTMLElement, year: number) {
  const more = c.total - c.shows.length
  const tiles = c.shows.map((a, i) => {
    const unit = a.kind === "manga" ? "Chapter " : "Episode "
    const airing = a.releasing && a.released
    const goal = airing ? a.released! : a.releasing && a.kind === "manga" ? null : a.totalEpisodes
    const text = a.progress === null ? "Still going when " + year + " ended"
      : unit + number(a.progress) + (goal
        ? " of " + number(Math.max(goal, a.progress)) + (airing ? " out so far" : "")
        : a.releasing ? a.kind === "manga" ? ", still being published" : ", still airing" : "")
    const part = a.progress !== null && goal ? Math.min(1, a.progress / goal) : null
    const tile = box("tile" + (part === null ? " open" : ""), cover(a), box("words", title(a), p(text), ...(part === null ? [] : [box("meter", el("i"))])))
    return pop(vars(tile, { part: part ?? 0 }), i)
  })
  card(body, c.id, "n" + c.shows.length,
    heading("To be continued…"),
    p((c.isCurrentYear ? "You’re still in the middle of these" : "You were still in the middle of these when " + c.year + " ended") + (more > 0 ? ", plus " + more + " more" : "") + ".", "small"),
    box("tiles", ...tiles))
}

function later(c: Extract<Mine, { id: "later" }>, body: HTMLElement) {
  const n = c.shows.length
  const past = c.year < new Date().getFullYear()
  // Leaning a little to each side, like something put down and left there.
  const lean = [-5, 3, -2, 6, -4, 2, 5, -3, 4, -6, 2, -3]
  const rows = (cols: number) => Math.ceil(n / cols)
  const [pc, wc] = n <= 3 ? [n, n] : n <= 6 ? [3, 3] : [4, 4]
  const heap = box("heap", ...c.shows.map((a, i) => pop(vars(cover(a), { lean: lean[i % 12] + "deg" }), i)))
  const play = sticker("cookie", "play", el("i", "triangle"))
  play.setAttribute("aria-hidden", "true")
  card(body, c.id, "",
    heading("“I’ll watch it later”"),
    box("unplayed", pop(play, n), p("You added " + (c.more ? "at least " : "") + number(c.total) + " anime in " + c.year + " and " + (past ? "still haven’t" : "never") + " pressed play.", "lead")),
    vars(box("heapbox", heap), { pcols: pc, plines: rows(pc), wcols: wc, wlines: rows(wc) }))
}

/** One crest of the wave. Turned over it is the dip that follows. */
function swell() {
  const ns = "http://www.w3.org/2000/svg"
  const svg = document.createElementNS(ns, "svg"), line = document.createElementNS(ns, "path")
  svg.setAttribute("viewBox", "0 0 100 100")
  svg.setAttribute("preserveAspectRatio", "none")
  line.setAttribute("d", "M0 50C34 0 66 0 100 50")
  svg.append(line)
  return svg
}
function close(c: Extract<Mine, { id: "close" }>, body: HTMLElement) {
  const n = c.shows.length
  // How many stand in each row. Each cover then takes its share of 60 columns.
  const spread = (rows: number) => Array.from({ length: rows }, (_, i) => Math.ceil((n - i) / rows)).flatMap((size) => Array.from({ length: size }, (_, i) => [size, i]))
  const rows = [n <= 3 ? 1 : n <= 7 ? 2 : 3, n <= 5 ? 1 : 2]
  const [phone, wide] = rows.map(spread)
  card(body, c.id, "",
    heading("These almost made it"),
    p("Numbers " + c.from + " to " + (c.from + n - 1) + ", by your score.", "small"),
    vars(box("ride", ...c.shows.map((a, i) => {
      const at = box("rider", swell(), box("up", pop(box("frame", cover(a), badge(a.score!, "soft")), i), title(a)))
      return vars(at, { pspan: 60 / phone[i][0], wspan: 60 / wide[i][0], pdip: phone[i][1] % 2 ? 1 : -1, wdip: wide[i][1] % 2 ? 1 : -1, i, lean: [-3, 2, -2, 3][i % 4] + "deg" })
    })), { plines: rows[0], wlines: rows[1], pmost: phone[0][0], wmost: wide[0][0] }))
}

function upcoming(c: Extract<Mine, { id: "upcoming" }>, body: HTMLElement) {
  const [first, ...rest] = c.shows
  const dated = rest.filter((s) => s.month), open = rest.filter((s) => !s.month)
  const some = "Sometime in " + c.year
  const small = (s: (typeof rest)[number], i: number) =>
    pop(box("due", ...(s.month ? [el("b", "", months[s.month - 1], ...(s.day ? [" ", el("span", "", String(s.day))] : []))] : []), cover(s.anime)), i)
  const fit = (width: number, height: number, most: number, tag: number) => {
    let best = { cols: 1, lines: 1, size: 0 }
    for (let cols = 1; cols <= most; cols++) {
      // Two short groups share a line.
      const lines = rest.length <= cols ? 1 : Math.ceil(dated.length / cols) + Math.ceil(open.length / cols)
      const size = Math.min(width / cols, (height / lines - tag) / 1.5)
      if (size >= best.size) best = { cols, lines, size }
    }
    return best
  }
  const phone = fit(340, rest.length > 5 ? 290 : 200, 7, 40), wide = fit(520, 640, 6, 50)
  const leaf = first.month
    ? box("leaf" + (first.day ? "" : " month"), el("b", "", whole(first.month)), ...(first.day ? [big(String(first.day))] : []))
    : box("leaf some", el("b", "", some))
  card(body, c.id, !rest.length ? "alone" : rest.length > 5 ? "busy" : "",
    el("h2", "", el("span", "", "See you in"), " ", big(String(c.year))),
    p(number(c.total) + " on your list " + (c.total === 1 ? "has" : "have") + " a date for " + c.year + ".", "lead"),
    box("soon", shape("sunny"), pop(cover(first.anime), 0), pop(leaf, 1), plain(first.anime)),
    ...(rest.length
      ? [vars(box("dues",
          ...(dated.length ? [box("grid", ...dated.map((s, i) => small(s, i + 2)))] : []),
          ...(open.length ? [vars(box("undated", ...(first.month ? [p(some)] : []), box("grid", ...open.map((s, i) => small(s, i + 2 + dated.length)))), { k: open.length })] : []),
        ), { pcols: phone.cols, plines: phone.lines, wcols: wide.cols, wlines: wide.lines })]
      : []))
}

export function extras(c: Mine, body: HTMLElement, year: number, reading: boolean) {
  const kind = reading ? "manga" : "anime", verb = reading ? "read" : "watched"
  switch (c.id) {
    case "opening": return opening(c, body, verb)
    case "damage": return damage(c, body, kind, verb)
    case "manga": return manga(c, body)
    case "seasons": return seasons(c, body)
    case "type": return type(c, body)
    case "studios":
      return card(body, c.id, "n" + c.top.length, heading("Studios that delivered"),
        ...c.top.map((s, i) => studio(s, i, s.name === c.best)))
    case "haul": return haul(c, body)
    case "digging": return digging(c, body)
    case "binge": return binge(c, body)
    case "faves": return faves(c, body, year)
    case "voice": return voice(c, body)
    case "gem": return gem(c, body)
    case "dropped": return dropped(c, body, reading ? "chapter" : "episode")
    case "close": return close(c, body)
    case "later": return later(c, body)
    case "upcoming": return upcoming(c, body)
    case "next": return next(c, body, year)
  }
}

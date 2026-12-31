import { genres } from "./kitsu"
import type { Entry } from "./stats"

export type Site = "mal" | "anidb"
export interface SavedEntry extends Pick<Entry, "status" | "progress" | "progressVolumes" | "score" | "notes" | "createdAt" | "startedAt" | "completedAt"> {
  id: number
  /** What the file itself says about the title, for when AniList cannot be reached. */
  media: Omit<Entry["media"], "id">
  /** When each episode was watched, in seconds. Only AniDB keeps this. */
  log?: { episode: number; at: number }[]
}
/** What someone's exported lists say. Titles still have the ids of their own site. */
export interface SavedList { site: Site; name: string; anime: SavedEntry[]; manga: SavedEntry[] }
/** Why a file was refused: not an export or a broken one, another AniDB template, or far too big. */
export type Refusal = "invalid" | "template" | "large"

// A file can come from anyone, so everything about it has a limit.
const mega = 2 ** 20
export const limits = { files: 6, packed: 100 * mega, unpacked: 512 * mega, token: mega, text: 5000, depth: 6, entries: 50000, records: 2000000 }

class Refused extends Error {
  constructor(public readonly reason: Refusal) { super(reason) }
}
const refuse = (reason: Refusal = "invalid"): never => { throw new Refused(reason) }

async function* unpacked(file: Blob) {
  if (file.size > limits.packed) refuse("large")
  const [a, b] = new Uint8Array(await file.slice(0, 2).arrayBuffer())
  const reader = (a === 0x1f && b === 0x8b
    ? file.stream().pipeThrough(new DecompressionStream("gzip") as ReadableWritablePair<Uint8Array, Uint8Array>) : file.stream()).getReader()
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      // A small file can unpack into an endless one.
      if ((total += value.length) > limits.unpacked) refuse("large")
      yield value
    }
  } finally {
    void reader.cancel().catch(() => {})
  }
}

const block = 512
const ascii = (bytes: Uint8Array) => String.fromCharCode(...bytes).replace(/\0[\s\S]*$/, "").trim()
/** The size and name in a tar header, or null if its checksum says it is none. */
function header(bytes: Uint8Array) {
  if (bytes.length < block) return null
  const sum = bytes.reduce((sum, b, i) => sum + (i >= 148 && i < 156 ? 32 : b), 0)
  const octal = (from: number, to: number) => {
    const text = ascii(bytes.subarray(from, to))
    return /^[0-7]+$/.test(text) ? parseInt(text, 8) : -1
  }
  if (octal(148, 156) !== sum) return null
  return { name: ascii(bytes.subarray(0, 100)), size: octal(124, 136), regular: bytes[156] === 0 || bytes[156] === 48 }
}
/** AniDB packs mylist.xml in a tar. Anything that is no tar passes through. */
async function* unwrapped(source: AsyncGenerator<Uint8Array>) {
  let held = new Uint8Array(0), started = false, skip = 0, left = -1
  for await (const chunk of source) {
    let bytes = chunk
    while (bytes.length) {
      if (skip) {
        const n = Math.min(skip, bytes.length)
        skip -= n
        bytes = bytes.subarray(n)
      } else if (left >= 0) {
        yield bytes.subarray(0, left)
        if (bytes.length >= left) return
        left -= bytes.length
        break
      } else {
        const need = block - held.length
        const next = new Uint8Array(held.length + Math.min(need, bytes.length))
        next.set(held)
        next.set(bytes.subarray(0, need), held.length)
        held = next
        bytes = bytes.subarray(need)
        if (held.length < block) break
        const file = header(held)
        if (!file) {
          if (started) refuse()
          yield held
          if (bytes.length) yield bytes
          for await (const rest of source) yield rest
          return
        }
        started = true
        held = new Uint8Array(0)
        if (file.size < 0) refuse()
        if (file.regular && /(^|\/)mylist\.xml$/i.test(file.name)) left = file.size
        else skip = Math.ceil(file.size / block) * block
      }
    }
  }
  if (started) refuse() // no mylist.xml, or cut off
  yield held
}

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }
const decode = (text: string) => text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|lt|gt|quot|apos));/gi, (all, dec, hex, name) => {
  if (name) return entities[name.toLowerCase()]
  const code = dec ? Number(dec) : parseInt(hex, 16)
  return code > 31 && code <= 0x10ffff ? String.fromCodePoint(code) : all === "&#10;" ? "\n" : ""
})

type Fields = Map<string, string>
/** Both exports are one root with flat records in it. Calls back with the wanted fields of each wanted record.
    This is no general XML parser on purpose: a document type, and with it any entity of its own, is refused. */
async function records(source: AsyncIterable<Uint8Array>, open: (root: string) => Record<string, string[]>, found: (record: string, fields: Fields) => void) {
  const decoder = new TextDecoder()
  const path: string[] = []
  let wanted: Record<string, string[]> = {}, fields: Fields | undefined, value: string | undefined
  let buffer = "", closed = false, count = 0
  const say = (text: string) => {
    if (value !== undefined && value.length < limits.text) value += text.slice(0, limits.text - value.length)
    else if (!path.length && /[^\s\ufeff]/.test(text)) refuse()
  }
  const enter = (name: string) => {
    if (closed || path.length >= limits.depth) refuse()
    if (!path.length) wanted = open(name)
    else if (path.length === 1) {
      if (++count > limits.records) refuse("large")
      fields = Object.hasOwn(wanted, name) ? new Map() : undefined
    } else if (path.length === 2 && fields && wanted[path[1]].includes(name)) value = ""
    path.push(name)
  }
  const leave = (name: string) => {
    if (path.pop() !== name) refuse()
    if (path.length === 2 && value !== undefined) {
      fields!.set(name, value.trim())
      value = undefined
    } else if (path.length === 1 && fields) {
      found(name, fields)
      fields = undefined
    } else if (!path.length) closed = true
  }
  const scan = (last: boolean) => {
    let at = 0
    for (;;) {
      const tag = buffer.indexOf("<", at)
      if (tag < 0) {
        if (last) say(decode(buffer.slice(at)))
        break
      }
      // Enough to tell what it is.
      if (!last && buffer.length - tag < 9) break
      const [start, end] = buffer.startsWith("<!--", tag) ? ["<!--", "-->"] : buffer.startsWith("<![CDATA[", tag) ? ["<![CDATA[", "]]>"]
        : buffer.startsWith("<?", tag) ? ["<?", "?>"] : ["<", ">"]
      const stop = buffer.indexOf(end, tag + start.length)
      if (stop < 0) {
        if (last) refuse()
        break
      }
      say(decode(buffer.slice(at, tag)))
      const inside = buffer.slice(tag + start.length, stop)
      at = stop + end.length
      if (start === "<![CDATA[") say(inside)
      else if (start === "<") {
        const match = /^(\/?)([a-z_][\w.-]{0,63})(?=[\s/]|$)/i.exec(inside) ?? refuse()
        if (match[1]) leave(match[2])
        else {
          enter(match[2])
          if (inside.endsWith("/")) leave(match[2])
        }
      }
    }
    buffer = buffer.slice(at)
    if (buffer.length > limits.token) refuse()
  }
  for await (const bytes of source) {
    buffer += decoder.decode(bytes, { stream: true })
    scan(false)
  }
  buffer += decoder.decode()
  scan(true)
  if (!closed) refuse()
}

/** A whole number within limits, or 0. */
const whole = (text = "", most = 100000) => /^\d{1,9}$/.test(text) ? Math.min(Number(text), most) : 0
const plain = (text = "") => text.replace(/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim()
const named = (text?: string) => [...plain(text)].slice(0, 20).join("").trim().slice(0, 20) || "You"

const statuses = new Map(Object.entries({
  watching: "CURRENT", reading: "CURRENT", completed: "COMPLETED", "on-hold": "PAUSED", dropped: "DROPPED",
  "plan to watch": "PLANNING", "plan to read": "PLANNING",
}))
const sensible = (year: number, month: number, day: number) => {
  const now = new Date().getFullYear()
  return year >= 1950 && year <= now + 1 && month <= 12 && day <= (month ? new Date(year, month, 0).getDate() : 0)
}

const kinds: Record<string, string> = { movie: "MOVIE", ova: "OVA", ona: "ONA", web: "ONA", special: "SPECIAL", "tv special": "SPECIAL",
  music: "MUSIC", "music video": "MUSIC", cm: "MUSIC", pv: "MUSIC" }
const about = (title: string | undefined, format: string, rest: Partial<Entry["media"]>): SavedEntry["media"] => ({
  title: { english: null, romaji: plain(title).slice(0, 300) }, format, isAdult: false, genres: [], meanScore: null,
  coverImage: { extraLarge: "", color: null }, ...rest })
const kind = (type = "") => Object.hasOwn(kinds, type.toLowerCase()) ? kinds[type.toLowerCase()] : "TV"

function mal() {
  const list: SavedList = { site: "mal", name: "You", anime: [], manga: [] }
  /** Unknown parts are zeros, as in 2026-04-00. */
  const date = (text = "") => {
    const [, y, m, d] = (/^(\d{4})-(\d\d)-(\d\d)$/.exec(text) ?? []).map(Number)
    return y && sensible(y, m, d) ? { year: y, month: m || null, day: d || null } : {}
  }
  const shared = ["my_start_date", "my_finish_date", "my_score", "my_status", "my_comments"]
  return {
    list,
    wanted: { user_info: [], myinfo: ["user_name"], anime: ["series_animedb_id", "series_title", "series_type", "series_episodes", "my_watched_episodes", ...shared],
      manga: ["manga_mangadb_id", "series_mangadb_id", "manga_title", "series_title", "manga_chapters", "manga_volumes", "my_read_chapters", "my_read_volumes", ...shared] },
    found(record: string, f: Fields) {
      if (record === "user_info") refuse("template") // AniDB's xml-plain has the same root
      if (record === "myinfo") return void (list.name = named(f.get("user_name")))
      const manga = record === "manga"
      const id = whole(manga ? f.get("manga_mangadb_id") ?? f.get("series_mangadb_id") : f.get("series_animedb_id"), 1e9)
      const status = statuses.get((f.get("my_status") ?? "").toLowerCase())
      if (!id || !status) return
      const progress = whole(f.get(manga ? "my_read_chapters" : "my_watched_episodes"))
      const completed = status === "COMPLETED" ? progress : 0
      list[manga ? "manga" : "anime"].push({
        id, status,
        progress,
        progressVolumes: manga ? whole(f.get("my_read_volumes")) : undefined,
        // Cards compare scores out of 100.
        score: whole(f.get("my_score"), 10) * 10 || null,
        notes: decode((f.get("my_comments") ?? "").replace(/<[^<>]{0,200}>/g, " ")).trim() || null,
        startedAt: date(f.get("my_start_date")),
        completedAt: date(f.get("my_finish_date")),
        media: manga ? about(f.get("manga_title") ?? f.get("series_title"), "MANGA",
          { chapters: whole(f.get("manga_chapters")) || completed || null, volumes: whole(f.get("manga_volumes")) || null })
          : about(f.get("series_title"), kind(f.get("series_type")), { episodes: whole(f.get("series_episodes")) || completed || null }),
      })
    },
    done: () => list,
  }
}

/** AniDB lists files, so what was watched when has to be put together from them. */
function anidb() {
  const list: SavedList = { site: "anidb", name: "You", anime: [], manga: [] }
  type Show = { score: number | null; total: number; added: number; episodes: Map<number, number>; lengths: number[]; media: SavedEntry["media"] }
  const shows = new Map<number, Show>()
  let made = Date.now() / 1000
  const episodes = new Map<number, { show: Show; number: number }>()
  /** As in 24.12.2026 21:30, in seconds. */
  const time = (text = "") => {
    const [, d, m, y, h = 0, min = 0] = (/^(\d\d)[.\/-](\d\d)[.\/-](\d{4})(?: (\d\d):(\d\d)(?::\d\d)?)?$/.exec(text) ?? []).map(n => Number(n) || 0)
    if (!y || !m || !d || h > 23 || min > 59 || !sensible(y, m, d)) return 0
    const at = new Date(y, m - 1, d, h, min).getTime()
    return at <= Date.now() + 86400000 ? at / 1000 : 0
  }
  /** Votes go up to 10 with decimals, or to 1000 without. */
  const vote = (text = "") => {
    const n = /^\d{1,4}(?:[.,]\d{1,3})?$/.test(text) ? Number(text.replace(",", ".")) : 0
    return n > (/[.,]/.test(text) ? 10 : 1000) ? null : Math.round(n > 10 ? n / 10 : n * 10) || null
  }
  return {
    list,
    wanted: { user_info: ["UserName", "ExportDate"], anime: ["AnimeID", "Name", "NameEnglish", "TypeName", "StartDate", "Rating", "Hentai", "Eps", "MyVote", "MyTempVote"], episode: ["AnimeID", "EpID", "EpNo", "EpLength", "MyEpWatched"],
      anime_category: ["AnimeID", "CategoryName"],
      company: ["AnimeID", "CompanyName", "CompanyTypeID", "CompanyApTypeName"],
      file: ["EpID", "ViewDate", "ListDate", "MyWatched"] },
    found(record: string, f: Fields) {
      if (record === "user_info") {
        list.name = named(f.get("UserName"))
        made = time(f.get("ExportDate")) || made
        return
      }
      if (record === "anime") {
        const id = whole(f.get("AnimeID"), 1e9), out = time(f.get("StartDate")), day = new Date(out * 1000)
        if (id && !shows.has(id)) shows.set(id, { score: vote(f.get("MyVote")) ?? vote(f.get("MyTempVote")), total: whole(f.get("Eps")), added: 0, episodes: new Map(), lengths: [],
          media: about(f.get("NameEnglish") || f.get("Name"), kind(f.get("TypeName")), { episodes: whole(f.get("Eps")) || null,
            isAdult: f.get("Hentai") === "1", meanScore: vote(f.get("Rating")),
            startDate: out ? { year: day.getFullYear(), month: day.getMonth() + 1, day: day.getDate() } : {} }) })
        if (shows.size > limits.entries) refuse("large")
        return
      }
      if (record === "anime_category" || record === "company") {
        const media = shows.get(whole(f.get("AnimeID"), 1e9))?.media
        if (!media) return
        if (record === "anime_category") {
          const category = f.get("CategoryName")
          const genre = category === "Daily Life" ? "Slice of Life" : category
          if (genre && genres.has(genre) && !media.genres.includes(genre)) media.genres.push(genre)
        } else if (f.get("CompanyTypeID") === "2" && f.get("CompanyApTypeName") === "Animation Work") {
          const name = plain(f.get("CompanyName"))
          if (!name || name.length > 120) return
          const { nodes } = media.studios ??= { nodes: [] }
          if (nodes.length < 20 && !nodes.some(s => s.name === name)) nodes.push({ name, isAnimationStudio: true })
        }
        return
      }
      if (record === "episode") {
        // Specials, openings and trailers have a letter in front.
        const show = shows.get(whole(f.get("AnimeID"), 1e9)), number = whole(f.get("EpNo"), 9999)
        if (!show || !number) return
        episodes.set(whole(f.get("EpID"), 1e9), { show, number })
        const minutes = whole(f.get("EpLength"), 600)
        if (minutes) show.lengths.push(minutes)
        if (f.get("MyEpWatched") === "1" && !show.episodes.has(number)) show.episodes.set(number, 0)
        return
      }
      const episode = episodes.get(whole(f.get("EpID"), 1e9))
      if (!episode) return
      const { show, number } = episode, at = time(f.get("ViewDate")), added = time(f.get("ListDate"))
      if (added && (!show.added || added < show.added)) show.added = added
      const known = show.episodes.get(number)
      // Several files of one episode are still one episode, watched the first time.
      if (at && (!known || at < known)) show.episodes.set(number, at)
      else if (known === undefined && f.get("MyWatched") === "1") show.episodes.set(number, 0)
    },
    done() {
      const day = (at: number) => new Date(at * 1000).toDateString()
      const busy = new Map<string, Set<Show>>()
      for (const show of shows.values()) for (const at of show.episodes.values()) if (at) {
        if (!busy.has(day(at))) busy.set(day(at), new Set())
        busy.get(day(at))!.add(show)
      }
      for (const [id, show] of shows) {
        // 20 anime on one day is a collection being filled in, as on AniList.
        const log = Array.from(show.episodes, ([episode, at]) => ({ episode, at: at && busy.get(day(at))!.size < 20 ? at : 0 }))
        const dated = log.filter(e => e.at).sort((a, b) => a.at - b.at)
        const complete = show.total > 0 && log.length >= show.total
        // AniDB does not record stopping or dropping, so three months without an episode is a pause.
        const paused = dated.length > 0 && made - dated.at(-1)!.at > 90 * 86400
        const date = (at: number) => {
          const d = new Date(at * 1000)
          return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() }
        }
        // Without every date there is no telling when it began or ended, but the log still counts.
        const whole = dated.length > 0 && dated.length === log.length
        const media = { ...show.media, duration: Math.round(show.lengths.reduce((a, b) => a + b, 0) / show.lengths.length) || null }
        list.anime.push({ id, media, status: complete ? "COMPLETED" : paused ? "PAUSED" : "CURRENT", progress: log.length, score: show.score, notes: null,
          createdAt: show.added || null, startedAt: whole ? date(dated[0].at) : {}, completedAt: whole && complete ? date(dated.at(-1)!.at) : {}, log: dated })
      }
      return list
    },
  }
}

async function readExport(file: Blob): Promise<SavedList> {
  let kind: ReturnType<typeof mal> | ReturnType<typeof anidb> | undefined
  await records(unwrapped(unpacked(file)), root => {
    kind = root === "myanimelist" ? mal() : root === "my_anime_list" ? anidb() : refuse(/^(mylist|animelist|animes?|anidb)$/i.test(root) ? "template" : "invalid")
    return kind.wanted
  }, (record, fields) => {
    kind!.found(record, fields)
    if (kind!.list.anime.length + kind!.list.manga.length > limits.entries) refuse("large")
  })
  return kind!.done()
}

/** The files as the site gives them, packed or not. MyAnimeList has one for anime and one for manga. */
export async function readExports(files: Iterable<Blob>): Promise<SavedList | Refusal> {
  const lists: SavedList[] = []
  try {
    for (const file of files) {
      if (lists.length >= limits.files) refuse("large")
      lists.push(await readExport(file))
    }
  } catch (error) {
    // Broken packing throws errors of its own.
    return error instanceof Refused ? error.reason : "invalid"
  }
  const [first] = lists
  if (!first || lists.some(l => l.site !== first.site)) return "invalid"
  const all = (kind: "anime" | "manga") => [...new Map(lists.flatMap(l => l[kind]).map(e => [e.id, e])).values()]
  return { site: first.site, name: first.name, anime: all("anime"), manga: all("manga") }
}

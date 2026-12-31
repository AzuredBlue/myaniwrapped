import { favouriteCard, haulCard, studioCard, tropes, voiceCard, type Cast, type Favourites } from "./extras"
import type { Anime, Card, Kind, FormatKey, Note, Recap, Season, Summary } from "./types"

interface PartialDate { year?: number | null; month?: number | null; day?: number | null }
export interface Entry {
  status: string
  progressVolumes?: number | null
  progress: number
  score: number | null
  notes: string | null
  updatedAt: number
  startedAt: PartialDate
  completedAt: PartialDate
  media: {
    id: number
    title: { english: string | null; romaji?: string }
    format: string
    isAdult: boolean
    episodes?: number | null
    chapters?: number | null
    volumes?: number | null
    staff?: { edges: {role:string;node:{name:{userPreferred:string}}}[] }
    duration?: number | null
    genres: string[]
    meanScore: number | null
    popularity?: number | null
    seasonYear?: number | null
    startDate?: PartialDate
    coverImage: { extraLarge: string; color: string | null }
    studios?: { nodes: { name: string; isAnimationStudio: boolean }[] }
  }
}
export interface Activity {
  media: { id: number }
  createdAt: number
  status: string
  progress: string | null
}
interface Options { now: number; timeZone: string; complete: boolean
  manga?: Entry[]; favourites?: Favourites; cast?: Cast[]; demo?: boolean
}
const formats: Record<string, FormatKey> = {
  MANGA: "Manga", NOVEL: "Light novels", ONE_SHOT: "One-shots",
  TV: "TV", TV_SHORT: "TV", MOVIE: "Movies", OVA: "OVAs", ONA: "ONAs", SPECIAL: "Specials",
}
const seasons: Season[] = ["winter", "spring", "summer", "fall"]

/** Changed during the year, or dated in it. */
export const touched = (e: Entry, year: number, start: number) =>
  e.startedAt.year === year || e.completedAt.year === year || e.updatedAt >= start

/** Whether only the activity log can say what was watched in the year. Dates settle most entries. */
export function needsHistory(e: Entry, year: number, start: number, end: number) {
  if (!touched(e, year, start)) return false
  if (e.status === "REPEATING") return true
  const from = e.startedAt.year, to = e.completedAt.year
  if (to === year) return !!from && from !== year && e.media.episodes !== 1
  return !(from === year && !to && e.updatedAt < end)
}

export function uniqueEntries(entries: Entry[]) {
  return [...new Map(entries.filter(e => e.media && e.status !== "PLANNING" && formats[e.media.format])
    .map(e => [e.media.id, e])).values()]
}

export function realNote(input: string) {
  const clean = input.normalize("NFKC")
    .replace(/\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?(?=\s+\d)/gi, "")
    .replace(/(?:https?:\/\/|www\.)\S+|#[\p{L}\p{M}\d_]+/giu, "")
    .replace(/\b(?:episodes?|eps?|e|s\d+e|vol|ch)\.?\s*\d+\b|第?\d+話|\d+[年月日]/gi, "")
    .replace(/[^\p{L}\p{M}]/gu, "").toLowerCase()
  // Dub markers such as "(J)" are not notes. Two Japanese characters can be.
  if (clean.length < (/^[a-z]*$/.test(clean) ? 3 : 1)) return false
  // A repeated pattern occurs at an interior offset in two copies of itself.
  return (clean + clean).indexOf(clean, 1) === clean.length
}

const completed = (a: Activity) => /^(completed|rewatched|repeated)$/i.test(a.status)
// AniList stamps today's date on titles marked completed, so 20 on one day is a list being filled in.
function withoutImportDates(entries: Entry[]) {
  const key = (d: Entry["completedAt"]) => d.year && d.month && d.day ? d.year + "-" + d.month + "-" + d.day : ""
  const finished = new Map<string, number>()
  for (const e of entries) finished.set(key(e.completedAt), (finished.get(key(e.completedAt)) ?? 0) + 1)
  const imported = (d: Entry["completedAt"]) => key(d) !== "" && (finished.get(key(d)) ?? 0) >= 20
  return entries.map(e => !imported(e.completedAt) ? e :
    { ...e, completedAt: {}, startedAt: imported(e.startedAt) ? {} : e.startedAt })
}
// Mark the union of all qualifying windows, including windows crossing midnight.
function withoutImports(log: Activity[]) {
  const ends = log.filter(completed).sort((a,b) => a.createdAt - b.createdAt)
  const counts = new Map<number, number>()
  const imports = new Set<Activity>()
  let start = 0, marked = 0
  ends.forEach((a, i) => {
    counts.set(a.media.id, (counts.get(a.media.id) ?? 0) + 1)
    while (a.createdAt - ends[start].createdAt > 3600) {
      const id = ends[start++].media.id
      const count = counts.get(id)! - 1
      if (count) counts.set(id, count)
      else counts.delete(id)
    }
    if (counts.size >= 20) {
      marked = Math.max(start, marked)
      while (marked <= i) imports.add(ends[marked++])
    }
  })
  return log.filter(a => !imports.has(a) && /^(?:watched|rewatched|completed|repeated)\b/i.test(a.status))
}

function ranking(names: string[]) {
  const counts = new Map<string, number>()
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1)
  return Array.from(counts, ([name,count]) => ({ name,count })).sort((a,b) => b.count - a.count)
}

function measure(entry: Entry, log: Activity[], date: Intl.DateTimeFormat,
  started: boolean, finished: boolean, latest: boolean) {
  const { media: m, startedAt, progress } = entry
  const watched = new Set<number>()
  const daily = new Map<string, Set<number>>()
  for (const a of log) {
    const day = date.format(a.createdAt * 1000)
    const seen = daily.get(day) ?? new Set<number>()
    daily.set(day, seen)
    const match = a.progress?.match(/^(\d+)(?:\s*-\s*(\d+))?$/)
    if (match) {
      const last = Math.min(Number(match[2] ?? match[1]), m.episodes ?? 100000)
      for (let i = Math.max(1, Number(match[1])); i <= last; i++) {
        seen.add(i)
        watched.add(i)
      }
    }
    if (completed(a) && m.episodes) {
      if (started || watched.has(m.episodes - 1) || m.episodes === 1) {
        // Only the final episode is dated. Earlier episodes inferred from list dates are annual only.
        if (started) for (let i = 1; i < m.episodes; i++) watched.add(i)
        watched.add(m.episodes)
        seen.add(m.episodes)
      }
    }
  }
  const result = (count: number, measured = true) => ({ count, measured, daily, last: Math.max(0, ...watched) })
  // Dates first: people often log "episode 2" and then "completed", which leaves most episodes out of the log.
  if (finished && (started || !startedAt.year || m.episodes === 1) && m.episodes) return result(m.episodes)
  if (watched.size) return result(watched.size)
  if (started && !finished && latest) return result(progress)
  return result(0, false)
}

const picture = ({ title, cover, color }: Anime) => ({ title, cover, color })
const defending = (a: Anime | null) => a && { title: a.title, you: a.score!, everyone: a.meanScore! }

function buildKind(name: string, year: number, kind: Kind, raw: Entry[], activities: Activity[],
  { now, timeZone, complete, favourites, cast }: Options) {
  const reading = kind === "manga"
  let volumes = 0, partial = false
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
  const localYear = (ms: number) => Number(date.format(ms).slice(0,4))
  const logs = new Map<number, Activity[]>()
  for (const a of withoutImports(activities.filter(a => a?.media))) {
    if (!logs.has(a.media.id)) logs.set(a.media.id, [])
    logs.get(a.media.id)!.push(a)
  }
  const years = new Map<number, number>()
  const days = new Map<string, Map<Anime, number>>()
  const shows: Anime[] = []
  const sources = new Map<Anime, Entry>()
  const months = Array<number>(13).fill(0)
  const bySeason: Record<Season, Anime[]> = { winter: [], spring: [], summer: [], fall: [] }
  let minutes = 0, episodes = 0, undated = 0
  for (const source of withoutImportDates(uniqueEntries(raw))) {
    const entry = reading ? {...source,media:{...source.media,episodes:source.media.chapters ?? null}} : source
    const { media: m, startedAt, completedAt, status, progress } = entry
    const all = logs.get(m.id) ?? []
    const dates = new Set([startedAt.year, completedAt.year, ...all.map(a => localYear(a.createdAt * 1000))])
    for (const y of dates) if (y) years.set(y, (years.get(y) ?? 0) + 1)
    if (!dates.has(year)) {
      if (!startedAt.year && !completedAt.year && localYear(entry.updatedAt * 1000) === year) undated++
      continue
    }
    const started = startedAt.year === year
    const log = all.filter(a => localYear(a.createdAt * 1000) === year).sort((a,b) => a.createdAt - b.createdAt)
    const finished = completedAt.year === year || log.some(completed)
    const finish = log.find(completed)
    const month = completedAt.year === year && completedAt.month ? completedAt.month :
      finish ? Number(date.format(finish.createdAt * 1000).slice(5,7)) : null
    const latest = ![...dates].some(y => y && y > year) && localYear(entry.updatedAt * 1000) <= year
    const { count, measured, daily, last } = measure(entry, log, date, started, finished, latest)
    episodes += count
    if (reading) {
      if (!measured) partial = true
      if (finished && (started || !startedAt.year)) volumes += m.volumes ?? 0
      else if (started && !finished && latest) volumes += entry.progressVolumes ?? 0
    } else {
      minutes += count * (m.duration ?? 0)
      if (!measured || count && !m.duration) partial = true
    }
    const anime: Anime & { measured: boolean } = {
      measured,
      id: m.id, title: m.isAdult ? "Hidden title" : m.title.english || m.title.romaji || "Untitled",
      cover: m.isAdult ? "" : m.coverImage.extraLarge || "",
      color: m.isAdult ? null : m.coverImage.color,
      format: formats[m.format], releaseYear: m.startDate?.year ?? m.seasonYear ?? null,
      totalEpisodes: m.episodes ?? null, progress: latest || status === "DROPPED" ? progress : last || (status === "COMPLETED" && !completedAt.year ? progress : null), episodesInYear: count,
      outcome: finished ? "finished" : status === "DROPPED" ? "dropped" : status === "PAUSED" ? "paused" : "watching",
      finishedMonth: month, score: entry.score || null, meanScore: m.meanScore, popularity: m.popularity ?? null,
    }
    if (reading && !m.isAdult) {
      const staff = m.staff?.edges ?? []
      anime.author = staff.find(s => /story|original creator|author/i.test(s.role))?.node.name.userPreferred ?? null
    }
    shows.push(anime)
    sources.set(anime, entry)
    if (month) {
      months[month]++
      bySeason[seasons[Math.floor((month - 1) / 3)]].push(anime)
    }
    for (const [day, seen] of daily) {
      if (!days.has(day)) days.set(day, new Map())
      days.get(day)!.set(anime, seen.size)
    }
  }
  const cards: Card[] = []
  const recap: Recap = { kind, name, year, cards, years: Array.from(years, ([year,count]) => ({ year,count })).sort((a,b) => b.year-a.year) }
  const total = shows.length, hours = Math.round(minutes / 60)
  const visible = shows.filter(a => !sources.get(a)!.media.isAdult)
  const empty = { ranked: [] as Anime[], above: null as Anime | null, below: null as Anime | null, notes: [] as Note[], next: [] as Anime[],
    scores: 0, finishOrder: (_: Anime) => 0 }
  if (!shows.length) return { recap, visible, partial, ...empty }
  const outcomes = { finished: 0, paused: 0, watching: 0, dropped: 0 }
  for (const a of shows) outcomes[a.outcome]++
  const byEpisodes = (a: Anime, b: Anime) => b.episodesInYear - a.episodesInYear
  const covers = [...visible].sort((a,b) => (b.score ?? 0) - (a.score ?? 0) || byEpisodes(a,b)).slice(0,9)
  cards.push({ id: "opening", name, year, covers, undated },
    { id: "damage", kind, partial, volumes:reading ? volumes : undefined, total, outcomes, episodes, hours,
      formats: ranking(shows.map(a => a.format)).map(f => ({ key: f.name as FormatKey, count: f.count })) })
  const peak = Math.max(...months)
  const seasonPeak = Math.max(...seasons.map(s => bySeason[s].length))
  const leaders = seasons.filter(s => bySeason[s].length === seasonPeak)
  const season = leaders.length === 1 ? leaders[0] : null
  if (months.reduce((a,b) => a+b) >= 4) cards.push({ id: "seasons", kind, best: season, seasons: bySeason,
    bestMonth: { month: months.indexOf(peak), count: peak } })
  const publicGenres = new Set(visible.flatMap(a => sources.get(a)!.media.genres))
  const genres = ranking(shows.flatMap(a => sources.get(a)!.media.genres.filter(g => publicGenres.has(g))))
  if (total >= 5 && genres.length)
    cards.push({ id: "type", kind, total, genres: genres.slice(0,5), tropes: tropes(visible, cast ?? []) })
  const studios = !reading && studioCard(visible,sources,favourites)
  if (studios) cards.push(studios)
  if (!reading && total >= 5) {
    const known = shows.filter(a => a.releaseYear).sort((a,b) => a.releaseYear! - b.releaseYear!)
    const older = known.filter(a => a.releaseYear! < year).length
    const oldest = known.find(a => visible.includes(a))
    if (oldest) cards.push({ id: "digging", year, older, newer: known.length - older, oldest })
  }
  let best = 5
  let binge: Extract<Card, {id:"binge"}> | undefined
  if (complete) for (const [date, counts] of days) {
    const n = [...counts.values()].reduce((a,b) => a+b, 0)
    const top = [...counts].filter(([a]) => visible.includes(a)).sort((a,b) => b[1]-a[1])[0]
    // More than 16 hours in a day is someone catching up on their list, not watching.
    const watched = [...counts].reduce((sum,[a,eps]) => sum + eps * (sources.get(a)!.media.duration ?? 0), 0)
    if (n <= best || !top || !reading && watched > 960) continue
    best = n
    const [anime, amount] = top
    binge = { id: "binge", date, episodes: n, top: { anime, episodes: amount } }
  }
  if (binge) cards.push(binge)
  const haul = !reading && haulCard(visible,sources,year)
  if (haul) cards.push(haul)
  const faves = favouriteCard(visible,kind,favourites)
  if (faves) cards.push(faves)
  const voice = !reading && cast && voiceCard(visible,cast)
  if (voice) cards.push(voice)
  const finishOrder = (a: Anime) => {
    const d = sources.get(a)!.completedAt
    return (d.year ?? 0)*10000 + (d.month ?? 0)*100 + (d.day ?? 0)
  }
  const scored = shows.filter(a => a.score).sort((a,b) => b.score! - a.score! || finishOrder(b) - finishOrder(a))
  const mid = (scored.length-1)/2
  const median = scored.length ? (scored[Math.floor(mid)].score! + scored[Math.ceil(mid)].score!)/2 : 0
  const ranked = scored.filter(a => !sources.get(a)!.media.isAdult)
  const gap = (a: Anime) => a.score! - a.meanScore!
  const sorted = ranked.filter(a => a.meanScore != null).sort((a,b) => gap(b) - gap(a))
  const above = sorted.find(a => gap(a) >= 10) ?? null
  const below = sorted.reverse().find(a => gap(a) <= -10) ?? null
  const enough = scored.length >= 5
  if (enough) {
    const popular = ranked.filter(a => a.popularity != null).sort((a,b) => a.popularity! - b.popularity!)
    const gem = popular.find(a => a.score! >= median && a.popularity! < 60000)
    if (!reading && gem) cards.push({ id: "gem", anime: gem })
    if (above || below) cards.push({ id: "fight", above, below })
  }
  const dropped = visible.filter(a => a.outcome === "dropped" && a.progress)
  if (!reading && dropped.length) cards.push({ id: "dropped", total: outcomes.dropped, shows: dropped.slice(0,3) })
  const notes: Note[] = []
  for (const anime of visible) {
    const text = sources.get(anime)!.notes?.trim()
    if (!text || !realNote(text)) continue
    const diff = anime.score ? anime.score - median : 0
    const side = diff >= 5 ? "better" : diff <= -5 ? "worse" : "rest"
    if (notes.filter(n => n.side === side).length < 2) notes.push({ anime, text, side })
  }
  if (notes.length) cards.push({ id: "notes", notes })
  if (ranked.length >= 3) cards.push({ id: "shelf", top: ranked.slice(0,3) })
  const next = visible.filter(a => a.outcome === "watching" && a.progress !== 0 && !(a.totalEpisodes && a.progress && a.progress >= a.totalEpisodes)).sort(byEpisodes)
  if (next.length) cards.push({ id: "next", year, isCurrentYear: year === localYear(now),
    shows: next.slice(0,3), total: outcomes.watching })
  const defend = enough ? above ?? below : null
  const summary: Summary = {
    kind, name, year, total, episodes, hours, ...(partial && { partial }), genre: genres[0]?.name ?? null, season,
    top: ranked.slice(0,3).map(picture), defend: defending(defend),
  }
  cards.push({ id: "share", summary })
  return { recap, visible, partial, ranked, above, below, notes, next, scores: scored.length, finishOrder }
}

export const order: Card["id"][] = ["opening","damage","manga","seasons","type","studios","digging","binge","haul",
  "faves","voice","gem","fight","dropped","notes","shelf","next","share"]

/** Adds a card in story order without moving the others. */
export function place(cards: Card[], card: Card) {
  const after = cards.findIndex(c => order.indexOf(c.id) > order.indexOf(card.id))
  return after < 0 ? [...cards, card] : [...cards.slice(0,after), card, ...cards.slice(after)]
}

type Built = ReturnType<typeof buildKind>
const labels: Partial<Record<FormatKey, string>> = { "Light novels": "Light novel", "One-shots": "One-shot" }
const mark = (a: Anime): Anime => ({ ...a, label: labels[a.format] ?? "Manga" })
// Up to n in total, and at least one from each side that has any.
const both = <T>(a: T[], b: T[], n: number) => {
  const first = a.slice(0, n - Math.min(b.length, Math.max(1, n - a.length)))
  return [...first, ...b.slice(0, n - first.length)]
}

/** Cards about single titles show anime and manga together. Totals stay apart: episodes and chapters do not add up. */
function mix(anime: Built, books: Built): Card[] {
  const find = <T extends Card["id"]>(from: Built, id: T) =>
    from.recap.cards.find(c => c.id === id) as Extract<Card,{id:T}> | undefined
  const read = find(books,"damage")!, watched = find(anime,"damage")!
  const first = read.total > watched.total
  const gap = (a: Anime | null) => a ? a.score! - a.meanScore! : 0
  const enough = anime.scores + books.scores >= 5
  const above = !enough ? null : gap(books.above) > gap(anime.above) ? mark(books.above!) : anime.above
  const below = !enough ? null : gap(books.below) < gap(anime.below) ? mark(books.below!) : anime.below
  const top = [
    ...anime.ranked.slice(0,3).map(a => ({ a, at: anime.finishOrder(a) })),
    ...books.ranked.slice(0,3).map(a => ({ a: mark(a), at: books.finishOrder(a) })),
  ].sort((x,y) => y.a.score! - x.a.score! || y.at - x.at).slice(0,3).map(x => x.a)
  const side = (from: Built, s: Note["side"]) => from.notes.filter(n => n.side === s)
  const notes = (["better","worse","rest"] as const).flatMap(s =>
    both(side(anime,s), side(books,s).map(n => ({ ...n, anime: mark(n.anime) })), 2))
  const next = both(anime.next, books.next.map(mark), 3)
  const likes = find(anime,"faves"), reads = find(books,"faves")
  const characters = [...new Map([...(likes?.characters ?? []), ...(reads?.characters.map(c => ({ ...c, from: mark(c.from) })) ?? [])]
    .reverse().map(c => [c.name,c])).values()].reverse().slice(0,3)
  const loved = both(likes?.anime ?? [], reads?.anime.map(mark) ?? [], 3)
  const best = books.visible.filter(a => a.outcome === "finished" && a.score).sort((a,b) => b.score! - a.score!)[0] ?? null
  // The best manga gets its own cover here unless the top three already shows it.
  const shown = best && top.length === 3 && top.some(a => a.id === best.id && a.label)
  const covers = find(books,"opening")!.covers
  const opening = find(anime,"opening")!, share = find(anime,"share")!
  const wall = both(opening.covers.slice(0,6), covers.map(mark).slice(0,1), 6)
  const larger = first ? books : anime
  const cards: (Card | false | undefined)[] = [
    { ...opening, covers: wall, mixed: true }, watched,
    { id:"manga", total:read.total, finished:read.outcomes.finished, chapters:read.episodes, partial:books.partial,
      best: shown ? null : best, covers: covers.filter(a => a !== best).slice(0,3), first },
    find(larger,"seasons") ?? find(anime,"seasons"), find(larger,"type") ?? find(anime,"type"),
    ...(["studios","digging","binge","haul","voice","gem","dropped"] as const).map(id => find(anime,id)),
    (characters.length > 0 || loved.length > 0) && { id:"faves", characters, anime: loved },
    (!!above || !!below) && { id:"fight", above, below },
    notes.length > 0 && { id:"notes", notes, mixed: books.notes.length > 0 },
    top.length === 3 && { id:"shelf", top },
    next.length > 0 && { ...(find(anime,"next") ?? find(books,"next")!), shows: next },
    { id:"share", summary: { ...share.summary, top: top.map(picture), defend: defending(above ?? below),
      genre: find(larger,"share")!.summary.genre, season: find(larger,"share")!.summary.season,
      manga: { total:read.total, chapters:read.episodes, partial:books.partial } } },
  ]
  const story = cards.filter(c => !!c).sort((a,b) => order.indexOf(a.id) - order.indexOf(b.id))
  if (first) story.splice(1, 2, story[2], story[1])
  return story
}

export function buildStory(name: string, year: number, raw: Entry[], activities: Activity[], options: Options) {
  const anime = buildKind(name,year,"anime",raw,activities,options)
  const books = buildKind(name,year,"manga",options.manga ?? [],[],options)
  const { recap } = anime
  const years = new Map(recap.years.map(y => [y.year,y.count]))
  for (const y of books.recap.years) years.set(y.year,(years.get(y.year) ?? 0)+y.count)
  const combined = Array.from(years,([year,count]) => ({year,count})).sort((a,b) => b.year-a.year)
  if (!recap.cards.length && books.recap.cards.length) {
    books.recap.years = combined
    return books
  }
  recap.years = combined
  if (books.recap.cards.length) recap.cards = mix(anime,books)
  const { cards } = recap
  if (!options.demo) for (const id of ["haul","dropped","gem","seasons","shelf"]) {
    if (cards.filter(c => c.id !== "binge" && c.id !== "voice").length <= 13) break
    const index = cards.findIndex(c => c.id === id)
    if (index >= 0) cards.splice(index,1)
  }
  return anime
}

export function buildRecap(name: string, year: number, raw: Entry[], activities: Activity[], options: Options) {
  return buildStory(name,year,raw,activities,options).recap
}

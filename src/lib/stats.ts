import { exactDate, favouriteCard, haulCard, studioCard, tropes, voiceCard, type Cast, type Favourites } from "./extras"
import type { Anime, Card, Kind, FormatKey, Note, Recap, Season, Summary } from "./types"

interface PartialDate { year?: number | null; month?: number | null; day?: number | null }
export interface Entry {
  status: string
  progressVolumes?: number | null
  progress: number
  score: number | null
  notes: string | null
  createdAt?: number | null
  updatedAt: number
  startedAt: PartialDate
  completedAt: PartialDate
  /** The day of a list edit that is not a real start and finish, as YYYY-MM-DD. */
  edited?: string
  media: {
    id: number
    status?: string
    nextAiringEpisode?: { episode:number } | null
    title: { english: string | null; romaji?: string }
    format: string
    isAdult: boolean
    episodes?: number | null
    chapters?: number | null
    volumes?: number | null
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
interface Options { includeNSFW?: boolean; now: number; timeZone: string; complete: boolean
  manga?: Entry[]; mangaLog?: Activity[]; incompleteManga?: Set<number>
  favourites?: Favourites; cast?: Cast[]; planning?: Entry[]; demo?: boolean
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

const completed = (a: Activity) => /^(completed|rewatched|repeated|reread)$/i.test(a.status)
// AniList stamps today's date on titles marked completed, so 20 on one day is a list being filled in.
export function withoutImportDates(entries: Entry[]) {
  const key = (d: Entry["completedAt"]) => d.year && d.month && d.day ? d.year + "-" + d.month + "-" + d.day : ""
  const finished = new Map<string, number>()
  for (const e of entries) finished.set(key(e.completedAt), (finished.get(key(e.completedAt)) ?? 0) + 1)
  const imported = (d: Entry["completedAt"]) => key(d) !== "" && (finished.get(key(d)) ?? 0) >= 20
  return entries.map(e => {
    const sameDay = key(e.startedAt) === key(e.completedAt) && key(e.startedAt)
    const long = ["MANGA","NOVEL","ONE_SHOT"].includes(e.media.format)
      ? Math.max(e.media.chapters ?? 0, e.progress) > 60
      : Math.max(e.media.episodes ?? 0, e.progress) * (e.media.duration ?? 0) > 960
    if (sameDay && long) return { ...e, completedAt:{}, startedAt:{},
      edited:sameDay.split("-").map(n => n.padStart(2,"0")).join("-") }
    return !imported(e.completedAt) ? e :
      { ...e, completedAt: {}, startedAt: imported(e.startedAt) ? {} : e.startedAt }
  })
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
  return log.filter(a => !imports.has(a) && /^(?:watched|rewatched|completed|repeated|read|reread)\b/i.test(a.status))
}

function ranking(names: string[]) {
  const counts = new Map<string, number>()
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1)
  return Array.from(counts, ([name,count]) => ({ name,count })).sort((a,b) => b.count - a.count)
}

const range = (a: Activity) => a.progress?.match(/^(\d+)(?:\s*-\s*(\d+))?$/)

function hasProgress(a: Activity) {
  const match = range(a)
  return completed(a) || Number(match?.[2] ?? match?.[1]) > 0
}

/** Being reread now, and already finished before the year. A later or same-year finish was the first read. */
export const repeating = (e: Entry, year: number) => e.status === "REPEATING" && !(e.completedAt.year! >= year)

function chapters(entry: Entry, year: number, log: Activity[], started: boolean, finished: boolean, latest: boolean, incomplete: boolean) {
  const { media, progress } = entry
  const ranges = log.flatMap(a => {
    const match = range(a)
    if (!match) return []
    const from = Math.max(1, Number(match[1])), to = Number(match[2] ?? match[1])
    return to >= from && to <= (media.chapters ?? 100000) ? [{from,to}] : []
  })
  const result = (count: number, last: number, measured = true) =>
    ({ count, last, measured, daily: new Map<string, Set<number>>() })
  const last = ranges.at(-1)?.to ?? 0
  const atYearEnd = latest ? progress : last
  const end = finished ? media.chapters ?? atYearEnd : atYearEnd
  const repeat = repeating(entry,year) || log.some(a => /^reread/i.test(a.status))
  const measured = latest || !incomplete || finished
  if (started && end && !repeat) return result(end, end, measured)
  // Read whole within the year, so a reread adds nothing new.
  if (started && finished && media.chapters) return result(end, end)
  if (!ranges.length) return result(0, end, false)
  const first = ranges[0].from
  // Never extend a reread to the lifetime total.
  if (repeat || end < first) {
    let count = 0, through = 0
    for (const {from,to} of ranges.sort((a,b) => a.from-b.from)) {
      count += Math.max(0, to - Math.max(through, from-1))
      through = Math.max(through,to)
    }
    return result(count, last, !incomplete)
  }
  return result(end - first + 1, end, measured)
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
    const match = range(a)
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

/** What came right after the shelf, as long as it scored no worse than usual. */
function close(ranked: Anime[]): Extract<Card,{id:"close"}> | false {
  const { top, tied } = shelf(ranked)
  const from = Math.max(top.length, tied.length)
  const usual = ranked.reduce((sum,a) => sum + a.score!,0) / ranked.length
  const shows = ranked.slice(from,from+10).filter(a => a.score! >= usual)
  return shows.length >= 3 && { id:"close", from:from+1, shows }
}

function shelf(ranked: Anime[]): Extract<Card,{id:"shelf"}> {
  const winners = ranked.slice(0,12).filter(a => a.score === ranked[0].score)
  const groups = new Map<number, Anime[]>()
  for (const a of ranked) {
    if (!groups.has(a.score!)) groups.set(a.score!, [])
    groups.get(a.score!)!.push(a)
  }
  for (const group of groups.values()) group.sort((a,b) => Number(b.outcome === "finished") - Number(a.outcome === "finished"))
  const scores = [...groups.keys()]
  const pairs = scores.flatMap((hi,i) => scores.slice(i+1).map(lo => ({hi,lo,gap:hi-lo}))).sort((a,b) => a.gap-b.gap)
  const enough = (three: typeof pairs) => scores.every(s => groups.get(s)!.length >= three.filter(p => p.hi === s || p.lo === s).length)
  // The three pairs whose widest gap is smallest. Pairs are sorted, so that is the first that works.
  const pick = () => {
    for (const c of pairs) for (const b of pairs) {
      if (b.gap > c.gap) break
      for (const a of pairs) {
        if (a.gap > b.gap) break
        if (enough([a,b,c])) return [a,b,c]
      }
    }
    return []
  }
  const duels = (ranked.length < 6 ? [] : pick()).map(({hi,lo},round): [Anime, Anime] => {
    const a = groups.get(hi)!.shift()!, b = groups.get(lo)!.shift()!
    return (ranked[0].id + round) % 2 ? [a,b] : [b,a]
  })
  return { id:"shelf", top:ranked.slice(0,5), tied:winners.length > 1 ? winners : [], duels }
}

function limitNotes(notes: Note[]) {
  const first = notes.filter((n,i) => notes.findIndex(x => x.side === n.side) === i)
  return [...first, ...notes.filter(n => !first.includes(n))].slice(0,6)
}

const picture = ({ title, cover, color }: Anime) => ({ title, cover, color })
/** The three covers on the image: the best scored, then the most watched if there are not enough scores. */
const fill = (top: Anime[], others: Anime[]) =>
  [...top, ...others].filter((a,i,all) => all.findIndex(b => b.id === a.id && b.kind === a.kind) === i).slice(0,3).map(picture)
/** One of each list with the most episodes or chapters, the better scored if they tie (by them, then by everyone), or two when there is only one list. Not the covers already on top. */
function most(lists: Anime[][], top: Summary["top"]) {
  const long = lists.map(shows => shows.filter(a => a.episodesInYear > 1 && !top.some(t => t.title === a.title && t.cover === a.cover))
    .sort((a,b) => b.episodesInYear - a.episodesInYear || (b.score ?? 0) - (a.score ?? 0) || (b.meanScore ?? 0) - (a.meanScore ?? 0))).filter(shows => shows.length)
  const picks = long.flatMap(shows => shows.slice(0, 3 - long.length))
  return picks.length > 0 && { most: picks.map(({ kind, title, cover, episodesInYear }) => ({ kind, title, cover, count: episodesInYear })) }
}
const defending = (a: Anime | null) => a && { title: a.title, you: a.score!, everyone: a.meanScore! }

function buildKind(name: string, year: number, kind: Kind, raw: Entry[], activities: Activity[],
  { now, timeZone, complete, favourites, cast, incompleteManga, includeNSFW }: Options) {
  const reading = kind === "manga"
  let volumes = 0, partial = false
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
  const localYear = (ms: number) => Number(date.format(ms).slice(0,4))
  const currentYear = localYear(now)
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
    // The bare "completed" that a list edit leaves behind says no more than its dates do.
    const all = (logs.get(m.id) ?? []).filter(a => a.progress || !entry.edited || !completed(a) || date.format(a.createdAt * 1000) !== entry.edited)
    if (!progress && status !== "COMPLETED" && !completedAt.year && !all.some(a => localYear(a.createdAt*1000) === year && hasProgress(a))) continue
    const dates = new Set([startedAt.year, completedAt.year, ...all.map(a => localYear(a.createdAt * 1000))])
    for (const y of dates) if (y) years.set(y, (years.get(y) ?? 0) + 1)
    if (!dates.has(year)) {
      if (incompleteManga?.has(m.id)) partial = true
      if (progress > 0 && !all.length && !startedAt.year && !completedAt.year && localYear(entry.updatedAt * 1000) === year) undated++
      continue
    }
    const started = startedAt.year === year
    const log = all.filter(a => localYear(a.createdAt * 1000) === year).sort((a,b) => a.createdAt - b.createdAt)
    const finished = completedAt.year === year || log.some(completed)
    const finish = log.find(completed)
    const month = completedAt.year === year && completedAt.month ? completedAt.month :
      finish ? Number(date.format(finish.createdAt * 1000).slice(5,7)) : null
    const latest = (!reading || started || year === currentYear) && ![...dates].some(y => y && y > year) &&
      localYear(entry.updatedAt * 1000) <= year
    const { count, measured, daily, last } = reading
      ? chapters(entry, year, log, started, finished, latest, incompleteManga?.has(m.id) ?? false)
      : measure(entry, log, date, started, finished, latest)
    episodes += count
    if (reading) {
      if (!measured) partial = true
      if (finished && started) volumes += m.volumes ?? 0
      else if (started && !finished && latest) volumes += entry.progressVolumes ?? 0
    } else {
      minutes += count * (m.duration ?? 0)
      if (!measured) partial = true
    }
    const useList = latest || !reading && status === "DROPPED"
    const fallback = !reading && status === "COMPLETED" && !completedAt.year ? progress : null
    const anime: Anime & { measured: boolean } = {
      measured,
      kind, id: m.isAdult && !includeNSFW ? 0 : m.id, releasing: m.status === "RELEASING",
      released: !reading && m.status === "RELEASING" && m.nextAiringEpisode ? m.nextAiringEpisode.episode - 1 : null,
      title: m.isAdult && !includeNSFW ? "Hidden title" : m.title.english || m.title.romaji || "Untitled",
      cover: m.isAdult && !includeNSFW ? "" : m.coverImage.extraLarge || "",
      color: m.isAdult && !includeNSFW ? null : m.coverImage.color,
      format: formats[m.format], releaseYear: m.startDate?.year ?? m.seasonYear ?? null,
      totalEpisodes: m.episodes ?? null, progress: useList ? progress || last : last || fallback, episodesInYear: count,
      outcome: finished ? "finished" : status === "DROPPED" ? "dropped" : status === "PAUSED" ? "paused" : "watching",
      finishedMonth: month, score: entry.score || null, meanScore: m.meanScore, popularity: m.popularity ?? null,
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
  const visible = shows.filter(a => includeNSFW || !sources.get(a)!.media.isAdult)
  const empty = { ranked: [] as Anime[], above: null as Anime | null, below: null as Anime | null, notes: [] as Note[], next: [] as Anime[],
    scores: 0, finishOrder: (_: Anime) => 0 }
  if (!shows.length) return { recap, visible, partial, ...empty }
  const outcomes = { finished: 0, paused: 0, watching: 0, dropped: 0 }
  for (const a of shows) outcomes[a.outcome]++
  const byEpisodes = (a: Anime, b: Anime) => b.episodesInYear - a.episodesInYear
  const covers = [...visible].sort((a,b) => (b.score ?? 0) - (a.score ?? 0) || byEpisodes(a,b)).slice(0,9)
  if (undated < 5) undated = 0
  cards.push({ id: "opening", name, year, covers, undated },
    { id: "damage", kind, undated, partial, volumes:reading ? volumes : undefined, total, outcomes, episodes, hours,
      formats: ranking(shows.map(a => a.format)).map(f => ({ key: f.name as FormatKey, count: f.count })) })
  const peak = Math.max(...months)
  const seasonPeak = Math.max(...seasons.map(s => bySeason[s].length))
  const leaders = seasons.filter(s => bySeason[s].length === seasonPeak)
  const season = leaders.length === 1 ? leaders[0] : null
  if (months.reduce((a,b) => a+b) >= 4) cards.push({ id: "seasons", kind, best: season, seasons: bySeason,
    bestMonth: { month: months.indexOf(peak), count: peak } })
  const publicGenres = new Set(visible.flatMap(a => sources.get(a)!.media.genres))
  // An export may know the genres of only a few titles, which says nothing about the year.
  const known = shows.filter(a => sources.get(a)!.media.genres.length).length
  const genres = known * 2 < total ? [] : ranking(shows.flatMap(a => sources.get(a)!.media.genres.filter(g => publicGenres.has(g))))
  if (total >= 5 && genres.length)
    cards.push({ id: "type", kind, total, genres: genres.slice(0,5), tropes: tropes(visible, cast ?? []) })
  const studios = !reading && studioCard(visible,sources,favourites)
  if (studios) cards.push(studios)
  if (!reading) {
    const known = visible.filter(a => a.releaseYear).sort((a,b) => a.releaseYear! - b.releaseYear!)
    const older = known.filter(a => a.releaseYear! < year)
    let waited: Extract<Card,{id:"digging"}>["waited"] = null
    for (const anime of visible) {
      const { createdAt, startedAt, media } = sources.get(anime)!
      const start = exactDate(startedAt)
      if (!createdAt || !start || startedAt.year !== year) continue
      const since = date.format(createdAt * 1000)
      // Waiting for a release is not leaving it on the list. A date without a month or day counts as its last one.
      const [month, day] = [media.startDate?.month ?? 12, media.startDate?.day ?? 31].map(n => String(n).padStart(2,"0"))
      if (!anime.releaseYear || `${anime.releaseYear}-${month}-${day}` > since) continue
      const days = (start.getTime() - Date.parse(since)) / 86400000
      if (days >= 30 && days > (waited?.days ?? 0)) waited = { anime, days, since }
    }
    if (older.length || waited) cards.push({ id:"digging", year, older:older.length,
      newer:known.length - older.length, shows:older.slice(0,8), waited })
  }
  let best = 5
  let binge: Extract<Card, {id:"binge"}> | undefined
  if (complete) for (const [date, counts] of days) {
    const n = [...counts.values()].reduce((a,b) => a+b, 0)
    const top = [...counts].filter(([a,n]) => n && visible.includes(a)).sort((a,b) => b[1]-a[1])
    // More than 16 hours in a day is someone catching up on their list, not watching.
    const watched = [...counts].reduce((sum,[a,eps]) => sum + eps * (sources.get(a)!.media.duration ?? 0), 0)
    if (n <= best || !top.length || !reading && watched > 960) continue
    best = n
    binge = { id: "binge", date, episodes: n, minutes: watched, shows: top.slice(0,6).map(([anime,episodes]) => ({anime,episodes})) }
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
  const ranked = scored.filter(a => includeNSFW || !sources.get(a)!.media.isAdult)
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
    const side = !anime.score ? "rest" : diff >= 5 || anime.score >= 75 && diff >= -5 ? "better" :
      anime.score <= 55 && diff < 0 ? "worse" : "mid"
    if (notes.filter(n => n.side === side).length < 2) notes.push({ anime, text, side })
  }
  if (notes.length) cards.push({ id: "notes", notes: limitNotes(notes) })
  if (ranked.length >= 3) cards.push(shelf(ranked))
  const near = close(ranked)
  if (near) cards.push(near)
  const next = visible.filter(a => a.outcome === "watching" && a.progress !== 0 && !(a.totalEpisodes && a.progress && a.progress >= a.totalEpisodes)).sort(byEpisodes)
  if (next.length) cards.push({ id: "next", year, isCurrentYear: year === currentYear,
    shows: next.slice(0,6), total: outcomes.watching })
  const defend = enough ? above ?? below : null
  const top = fill(ranked,covers)
  const summary: Summary = {
    kind, name, year, total, episodes, hours, ...(partial && { partial }), genre: genres[0]?.name ?? null, season,
    top, defend: defending(defend), ...most([visible],top),
  }
  cards.push({ id: "share", summary })
  return { recap, visible, partial, ranked, above, below, notes, next, scores: scored.length, finishOrder }
}

export const order: Card["id"][] = ["opening","damage","manga","seasons","type","studios","digging","binge","haul",
  "faves","voice","gem","fight","dropped","notes","shelf","close","later","next","upcoming","share"]

export function planningCards(entries: Entry[], activities: Activity[], year: number, now: number, timeZone: string, more: boolean, includeNSFW = false) {
  const logged = new Set(activities.filter(a => a?.media && hasProgress(a)).map(a => a.media.id))
  const date = new Intl.DateTimeFormat("en", { year:"numeric", timeZone })
  const current = Number(date.format(now)) === year
  const later: Anime[] = []
  const upcoming: Extract<Card,{id:"upcoming"}>["shows"] = []
  const unique = new Map(entries.filter(e => e.media).map(e => [e.media.id,e]))
  for (const {media:m,status,createdAt,progress,completedAt} of unique.values()) {
    if ((m.isAdult && !includeNSFW) || m.format === "MUSIC" || logged.has(m.id) || progress !== 0 ||
      status !== "CURRENT" && status !== "PLANNING" || Object.values(completedAt).some(Boolean)) continue
    // AniList can fill in a start date as soon as an entry moves to Watching.
    const future = m.status === "NOT_YET_RELEASED"
    if (future ? !current || m.startDate?.year !== year+1 : !createdAt || Number(date.format(createdAt*1000)) !== year) continue
    const anime: Anime = {
      id:m.id, kind:"anime", title:m.title.english || m.title.romaji || "Untitled", format:formats[m.format] ?? "TV",
      cover:m.coverImage.extraLarge || "", color:m.coverImage.color, popularity:m.popularity ?? null,
      progress:0, episodesInYear:0, totalEpisodes:m.episodes ?? null, outcome:"watching", releaseYear:m.startDate?.year ?? null,
      releasing:m.status === "RELEASING", released:m.status === "RELEASING" && m.nextAiringEpisode ? m.nextAiringEpisode.episode-1 : null,
      finishedMonth:null, score:null, meanScore:null,
    }
    if (future) upcoming.push({anime, month:m.startDate?.month ?? null, day:m.startDate?.day ?? null})
    else later.push(anime)
  }
  const cards: Card[] = []
  later.sort((a,b) => (b.popularity ?? 0)-(a.popularity ?? 0))
  upcoming.sort((a,b) => (a.month ?? 13)-(b.month ?? 13) || (a.day ?? 32)-(b.day ?? 32))
  if (later.length >= 3) cards.push({ id:"later", year, total:later.length, more, shows:later.slice(0,12) })
  if (upcoming.length) cards.push({ id:"upcoming", year:year+1, total:upcoming.length, shows:upcoming.slice(0,12) })
  return cards
}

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
    ...anime.ranked.map(a => ({ a, at: anime.finishOrder(a) })),
    ...books.ranked.map(a => ({ a: mark(a), at: books.finishOrder(a) })),
  ].sort((x,y) => y.a.score! - x.a.score! || y.at - x.at).map(x => x.a)
  const side = (from: Built, s: Note["side"]) => from.notes.filter(n => n.side === s)
  const notes = (["better","mid","worse","rest"] as const).flatMap(s =>
    both(side(anime,s), side(books,s).map(n => ({ ...n, anime: mark(n.anime) })), 2))
  const next = both(anime.next, books.next.map(mark), 6)
  const likes = find(anime,"faves"), reads = find(books,"faves")
  const characters = [...new Map([...(likes?.characters ?? []), ...(reads?.characters.map(c => ({ ...c, from: mark(c.from) })) ?? [])]
    .reverse().map(c => [c.id,c])).values()].reverse().slice(0,6)
  const loved = both(likes?.anime ?? [], reads?.anime.map(mark) ?? [], 6)
  const covers = find(books,"opening")!.covers
  const opening = find(anime,"opening")!, share = find(anime,"share")!
  const wall = both(opening.covers.slice(0,6), covers.map(mark).slice(0,1), 6)
  const larger = first ? books : anime
  const favourites = fill(top,[...wall,...opening.covers,...covers.map(mark)])
  const cards: (Card | false | undefined)[] = [
    { ...opening, covers: wall, mixed: true }, watched,
    { id:"manga", total:read.total, chapters:read.episodes, partial:books.partial,
      top: [...books.visible].sort((a,b) => b.episodesInYear-a.episodesInYear).slice(0,6), first },
    find(larger,"seasons") ?? find(anime,"seasons"), find(larger,"type") ?? find(anime,"type"),
    ...(["studios","digging","binge","haul","voice","gem","dropped"] as const).map(id => find(anime,id)),
    (characters.length > 0 || loved.length > 0) && { id:"faves", characters, anime: loved },
    (!!above || !!below) && { id:"fight", above, below },
    notes.length > 0 && { id:"notes", notes:limitNotes(notes), mixed: books.notes.length > 0 },
    top.length >= 3 && shelf(top),
    close(top),
    next.length > 0 && { ...(find(anime,"next") ?? find(books,"next")!), shows: next, total: anime.next.length + books.next.length },
    { id:"share", summary: { ...share.summary, top: favourites, defend: defending(above ?? below),
      most: undefined, ...most(first ? [books.visible,anime.visible] : [anime.visible,books.visible],favourites),
      genre: find(larger,"share")!.summary.genre, season: find(larger,"share")!.summary.season,
      manga: { total:read.total, chapters:read.episodes, partial:books.partial } } },
  ]
  const story = cards.filter(c => !!c).sort((a,b) => order.indexOf(a.id) - order.indexOf(b.id))
  if (first) story.splice(1, 2, story[2], story[1])
  return story
}

export function limitCards(cards: Card[], limit = 19) {
  for (const id of ["haul","dropped","gem","seasons","faves"]) {
    if (cards.length <= limit) break
    cards = cards.filter(c => c.id !== id)
  }
  return cards
}

export function buildStory(name: string, year: number, raw: Entry[], activities: Activity[], options: Options) {
  const anime = buildKind(name,year,"anime",raw,activities,options)
  const books = buildKind(name,year,"manga",options.manga ?? [],options.mangaLog ?? [],options)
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
  if (options.planning) {
    for (const card of planningCards([...raw,...options.planning],activities,year,options.now,options.timeZone,false,options.includeNSFW))
      recap.cards = place(recap.cards,card)
  }
  // The complete log can correct a story that is being read, so it only adds.
  if (!options.demo && !options.complete) {
    // Room for the cards that arrive later, so none has to go while someone is reading.
    const late = ["binge","voice","later","upcoming"].filter(id => !recap.cards.some(c => c.id === id)).length
    recap.cards = limitCards(recap.cards,19-late)
  }
  return anime
}

export function buildRecap(name: string, year: number, raw: Entry[], activities: Activity[], options: Options) {
  return buildStory(name,year,raw,activities,options).recap
}

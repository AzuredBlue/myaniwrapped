import { AniList, NotFound } from "./anilist"
import { planningQuery, titlesById, titlesByMal, malUpcomingQuery, listQuery, activityQuery, mangaActivityQuery, latestMangaQuery, castQuery } from "./queries"
import { limitCards, planningCards, buildStory, repeating, needsHistory, place, touched, uniqueEntries, withoutImportDates, type Entry, type Activity } from "./stats"
import { tropes, voiceCard, type Cast, type Favourites } from "./extras"
import { fromKitsu } from "./kitsu"
import type { SavedEntry, SavedList } from "./exports"
import type { Anime, Recap, RecapError, LoadOptions } from "./types"

export * from "./types"
export { encodeSummary, decodeSummary } from "./share"
export { readExports, type Refusal, type SavedList, type Site } from "./exports"

export class RecapFailure extends Error {
  constructor(public readonly error: RecapError) { super(error.kind) }
}

interface List {
  user: { id: number; name: string; favourites?: Favourites }
  hasNextChunk: boolean
  lists: { entries: Entry[] }[]
}
interface Page {
  pageInfo: { hasNextPage: boolean }
  activities: Activity[]
}
const client = new AniList()

const yearStart = (year: number) => new Date(year, 0, 1).getTime() / 1000

// Pages are read one at a time: AniList's page counts are placeholders, and a page asked for
// past the end still costs a request.
async function history(user: number, year: number, ids: number[], options: LoadOptions, background = false) {
  const log: Activity[] = []
  if (year < 1970 || !ids.length) return { log, truncated: false }
  const after = yearStart(year) - 1, before = yearStart(year + 1)
  const cap = background ? 8 : 3
  for (let page = 1; page <= cap; page++) {
    if (!background && !client.waiting) options.onProgress?.({ step: "history", entries: ids.length })
    const { Page: { activities, pageInfo } } = await client.request<{ Page: Page }>(activityQuery,
      { user, ids, after, before, page }, { ...options, background })
    log.push(...activities)
    if (!pageInfo.hasNextPage) return { log, truncated: false }
    if (page === 1 && background) {
      // Newest first, so page one shows how fast this visitor logs. Stop if the year cannot fit.
      const newest = activities[0].createdAt, oldest = activities[activities.length - 1].createdAt
      if ((newest - after) / Math.max(1, newest - oldest) > cap * 2) break
    }
  }
  return { log, truncated: true }
}

async function mangaHistory(user: number, year: number, entries: Entry[], options: LoadOptions) {
  const after = yearStart(year) - 1, before = yearStart(year + 1)
  const mangaLog: Activity[] = [], incompleteManga = new Set<number>()
  let pending = withoutImportDates(entries).filter(e => touched(e,year,after+1) &&
    (e.startedAt.year !== year || e.status === "REPEATING" || e.updatedAt >= before && e.completedAt.year !== year))
  const latest: Entry[] = []
  const rereading = (e: Entry) => repeating(e,year) || mangaLog.some(a => a?.media?.id === e.media.id && /^reread/i.test(a.status))
  const covered = new Map<number, number>()
  for (let request = 0; year >= 1970 && request < 3 && (pending.length || latest.length); request++) {
    // Changing the filter starts a new first page. For older years we may also need the other end.
    const oldest = pending.length > 0
    const batch = oldest ? pending : latest.splice(0)
    const ids = batch.map(e => e.media.id)
    if (!client.waiting) options.onProgress?.({ step:"history", entries:ids.length })
    const answer = await client.request<{ Page:Page }>(
      oldest ? mangaActivityQuery : latestMangaQuery, { user, ids, after, before, page:1 }, options).catch(() => null)
    options.signal?.throwIfAborted()
    if (!answer) break
    const { Page: { activities, pageInfo } } = answer
    // A reread counts what was logged, so its two ends must meet. Otherwise the last entry is enough.
    const edge = activities.at(-1)?.createdAt ?? 0
    const meets = (e: Entry) => !pageInfo.hasNextPage || edge <= (covered.get(e.media.id) ?? 0)
    if (oldest) for (const e of batch) covered.set(e.media.id, edge)
    mangaLog.push(...activities)
    pending = []
    const remaining = oldest ? pending : latest
    const seen = new Set(activities.filter(a => a?.media && (a.progress || a.status === "completed")).map(a => a.media.id))
    for (const e of batch) {
      if (!oldest && seen.has(e.media.id) && (meets(e) || !rereading(e))) incompleteManga.delete(e.media.id)
      if (!pageInfo.hasNextPage) continue
      if (!seen.has(e.media.id)) {
        remaining.push(e)
      } else if (oldest) {
        incompleteManga.add(e.media.id)
        if (before <= Date.now()/1000 && e.completedAt.year !== year) latest.push(e)
      }
    }
  }
  // Asked for but never answered: what was read is unknown.
  for (const e of pending) incompleteManga.add(e.media.id)
  return { mangaLog, incompleteManga }
}

async function readList(name: string, type: "ANIME" | "MANGA", start: number, options: LoadOptions) {
  const entries: Entry[] = []
  let user: List["user"] | undefined
  for (let chunk = 1; ; chunk++) {
    const reading = type === "MANGA"
    const variables = { name, type, chunk, reading, favourites: !reading && chunk === 1 }
    const { MediaListCollection: list } = await client.request<{MediaListCollection: List}>(listQuery, variables, options)
    if (!list?.user) throw new NotFound()
    user ??= list.user
    const batch = list.lists.flatMap(l => l.entries)
    entries.push(...batch)
    // Chunks are sorted by last update across all lists, so older ones cannot hold this year.
    if (!list.hasNextChunk || batch.some(e => e.updatedAt < start)) return { user, shows: uniqueEntries(entries) }
  }
}

async function castOf(all: Anime[], signal?: AbortSignal) {
  const shows = all.filter(a => a.id > 0)
  if (shows.length < 3 || shows.length > 200) return []
  const requests = []
  for (let i=0; i<shows.length; i+=50) {
    const ids = shows.slice(i,i+50).map(a => a.id)
    requests.push(client.request<{Page:{media:Cast[]}}>(castQuery,{ids},{signal,background:true}))
  }
  return (await Promise.all(requests)).flatMap(p => p.Page.media)
}

export async function loadRecap(input: string, year: number, options: LoadOptions = {}): Promise<Recap> {
  const name = input.trim().toLowerCase()
  const { signal } = options
  const start = yearStart(year)
  const settings = { includeNSFW: options.includeNSFW, now: Date.now(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, complete: false }
  try {
    options.onProgress?.({ step: "list" })
    const reading = readList(name,"MANGA",start,options).then(async ({user,shows}) => ({
      manga: shows, ...await mangaHistory(user.id,year,shows,options).catch(() => ({})),
    })).catch(() => null)
    const { user, shows } = await readList(name,"ANIME",start,options)
    const ids = withoutImportDates(shows).filter(e => needsHistory(e,year,start,yearStart(year + 1))).map(e => e.media.id)
    const [partly, books] = await Promise.all([history(user.id,year,ids,options), reading])
    signal?.throwIfAborted()
    const shared = { ...settings, ...books, favourites:user.favourites }
    const { recap, visible } = buildStory(user.name, year, shows, partly.log, shared)
    if (!recap.cards.length) {
      // Manga whose log could not be read may be all there is.
      if (!books || books.incompleteManga?.size) throw new RecapFailure({kind:"offline"})
      throw new RecapFailure({ kind: "empty-year", year, years: recap.years })
    }
    if (recap.kind === "anime") recap.more = async onUpdate => {
      let { cards } = recap, seen = visible
      const update = (next: Recap["cards"]) => {
        if (signal?.aborted) return
        cards = next
        onUpdate({ ...recap, cards })
      }
      const everything = shows.filter(e => touched(e,year,start)).map(e => e.media.id)
      let activity = partly.log
      const binge = history(user.id,year,everything,{ signal },true).then(({ log, truncated }) => {
        activity = [...activity,...log]
        if (truncated) return
        const full = buildStory(user.name,year,shows,log,{ ...shared, complete:true })
        const card = full.recap.cards.find(c => c.id === "binge")
        if (!partly.truncated) return card && update(place(cards,card))
        // The first pass was cut short, so take every number from the complete log. If that leaves
        // no anime at all, someone is already reading: keep what they have.
        if (full.recap.kind !== "anime" || !full.recap.cards.length) return
        seen = full.visible
        update(full.recap.cards)
      })
      // A corrected log can add titles and replaces every card, so the rest waits for it.
      const settled = partly.truncated ? binge.catch(() => {}) : Promise.resolve()
      const cast = settled.then(async () => {
        const media = await castOf(seen,signal)
        const themes = tropes(seen,media), voice = voiceCard(seen,media)
        let next = cards.map(c => c.id === "type" && c.kind === "anime" ? { ...c, tropes:themes } : c)
        if (voice) next = place(next,voice)
        if (voice || themes.length) update(next)
      })
      const planning = client.request<{MediaListCollection:List}>(planningQuery,{user:user.id},{signal,background:true})
      // Only the full log can say whether a title at episode 0 was watched and then reset.
      const unsure = shows.some(e => e.status === "CURRENT" && !e.progress)
      const later = Promise.all([planning,unsure ? binge.catch(() => {}) : settled]).then(([{MediaListCollection:list}]) => {
        const entries = list.lists.flatMap(l => l.entries)
        const extras = planningCards([...shows,...entries],activity,year,settings.now,settings.timeZone,list.hasNextChunk,settings.includeNSFW)
        if (extras.length) update(extras.reduce(place,cards))
      })
      await Promise.allSettled([cast,binge,later])
    }
    return recap
  } catch (error) {
    signal?.throwIfAborted()
    if (error instanceof RecapFailure) throw error
    throw new RecapFailure({ kind: error instanceof NotFound ? "not-found" : "offline" })
  }
}

/** AniDB ids with their AniList and Kitsu ones, from a public list on GitHub. It is fetched whole, so nobody learns which ones were needed. */
type Ids = Record<"anilist" | "kitsu", Map<number, number>>
let anidbIds: Promise<Ids> | undefined
const fromAnidb = () => anidbIds ??= fetch("https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-mini.json", { referrerPolicy: "no-referrer", signal: AbortSignal.timeout(8000) })
  .then(async response => {
    const rows: unknown = response.ok && await response.json()
    if (!Array.isArray(rows)) throw new Error("No AniDB ids")
    const id = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) > 0
    const to = (site: string) => new Map(rows.flatMap((r): [number, number][] => id(r?.anidb_id) && id(r?.[site]) ? [[r.anidb_id, r[site]]] : []))
    return { anilist: to("anilist_id"), kitsu: to("kitsu_id") }
  }).catch(error => {
    anidbIds = undefined
    throw error
  })

const offline = () => globalThis.navigator?.onLine === false
const yearsOf = (e: SavedEntry) => new Set([e.startedAt.year, e.completedAt.year, ...(e.log ?? []).map(l => new Date(l.at * 1000).getFullYear())])

/** The titles dated in the year, looked up on AniList. Nothing else in an export can be placed in one.
 *  While AniList cannot be reached, they come from the file and Kitsu instead, with an id below 0. Without `ids` (null) nothing asks AniList. */
async function lookUp(list: SavedEntry[], type: "ANIME" | "MANGA", year: number, options: LoadOptions, ids?: Ids | null) {
  const dated = list.flatMap(e => {
    const id = ids ? ids.anilist.get(e.id) ?? -e.id : e.id
    return id && e.status !== "PLANNING" && yearsOf(e).has(year) ? [{ ...e, id, own: e.id }] : []
  })
  const mapped = dated.filter(e => e.id > 0)
  const chunks = Array.from({ length: Math.ceil(mapped.length / 50) }, (_, i) => mapped.slice(i * 50, i * 50 + 50))
  const media = new Map<number, Entry["media"]>()
  // Bound the entire lookup, including queued requests and rate-limit waits.
  const controller = new AbortController()
  const signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal
  const timer = setTimeout(() => controller.abort(), 15000)
  let bare = (offline() || ids === null) && dated.length > 0
  try {
    if (!bare) await Promise.all(chunks.map(async chunk => {
      const { Page } = await client.request<{Page:{media:(Entry["media"] & {idMal:number})[]}}>(ids ? titlesById : titlesByMal,
        { ids: chunk.map(e => e.id), type, reading: type === "MANGA" }, { ...options, signal })
      for (const m of Page.media) media.set(ids ? m.id : m.idMal, m)
    }))
  } catch {
    options.signal?.throwIfAborted()
    bare = true
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
  const spare = bare && !offline() ? await fromKitsu(ids === undefined ? type === "ANIME" ? "myanimelist/anime" : "myanimelist/manga" : "anidb",
    dated.filter(e => !media.has(e.id)).map(e => e.own), ids?.kitsu, options.signal) : undefined
  const entries: Entry[] = [], log: Activity[] = []
  for (const { id, own, log: watched, media: saved, ...e } of dated) {
    const match = media.get(id)
    if (!match && !bare && !watched) continue
    const details = match ?? spare?.get(own)
    // AniDB episode numbers belong to the export, even when another catalog splits the season differently.
    const m: Entry["media"] = {
      ...saved, ...details, id: match?.id ?? -own,
      isAdult: saved.isAdult || !!details?.isAdult,
      genres: details?.genres?.length ? details.genres : saved.genres,
      studios: details?.studios?.nodes.some(s => s.isAnimationStudio) ? details.studios : saved.studios,
      ...(watched && { episodes: saved.episodes, duration: saved.duration ?? details?.duration }),
      // What was finished is as long as the file says, even where AniList splits it differently.
      ...(!watched && e.status === "COMPLETED" && e.progress && { [type === "MANGA" ? "chapters" : "episodes"]: e.progress }),
    }
    // MyAnimeList does not say when an entry changed, so only this year's progress is known to be this year's.
    entries.push({ ...e, media: m, updatedAt: watched?.at(-1)?.at ?? Date.now() / 1000 })
    for (const { episode, at } of watched ?? []) log.push({ media: { id: m.id }, createdAt: at, status: "watched episode", progress: String(episode) })
  }
  return { entries, log, bare }
}

/** The same recap from exported files. */
export async function loadExport(list: SavedList, year: number, options: LoadOptions = {}): Promise<Recap> {
  const { signal } = options
  // AniDB has a full log. The others only have dates.
  const complete = list.site === "anidb"
  const settings = { includeNSFW: options.includeNSFW, now: Date.now(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, complete }
  try {
    options.onProgress?.({ step: "list" })
    signal?.throwIfAborted()
    const ids = complete && !offline() ? await fromAnidb().catch(() => null) : undefined
    signal?.throwIfAborted()
    const mapping = complete && !ids?.anilist.size ? null : ids
    const [shows, manga] = await Promise.all([lookUp(list.anime,"ANIME",year,options,mapping), lookUp(list.manga,"MANGA",year,options)])
    signal?.throwIfAborted()
    const { recap, visible } = buildStory(list.name, year, shows.entries, shows.log, { ...settings, manga: manga.entries })
    if (complete) recap.cards = recap.cards.map(c => c.id === "damage" ? { ...c, stopped:true } : c)
    if (shows.bare || manga.bare) recap.cards = recap.cards.map(c => c.id === "opening" ? { ...c, bare:true } : c)
    // Leaves room for the voices, which come later.
    if (complete) recap.cards = limitCards(recap.cards,18)
    if (!recap.cards.length) {
      const years = new Map<number, number>()
      for (const e of [...list.anime,...list.manga]) if (e.status !== "PLANNING")
        for (const y of yearsOf(e)) if (y && y !== year) years.set(y,(years.get(y) ?? 0)+1)
      throw new RecapFailure({ kind:"empty-year", year,
        years:Array.from(years,([year,count]) => ({year,count})).sort((a,b) => b.year-a.year) })
    }
    if (recap.kind === "anime" && !shows.bare && !manga.bare) recap.more = async onUpdate => {
      let { cards } = recap
      const update = (next: Recap["cards"]) => {
        if (signal?.aborted) return
        cards = next
        onUpdate({ ...recap, cards })
      }
      const cast = castOf(visible,signal).then(media => {
        const listed = visible.filter(a => a.id > 0)
        const themes = tropes(listed,media), voice = voiceCard(listed,media)
        const next = cards.map(c => c.id === "type" && c.kind === "anime" ? { ...c, tropes:themes } : c)
        if (voice || themes.length) update(voice ? place(next,voice) : next)
      })
      const planned = list.anime.filter(e => e.status === "PLANNING").map(e => e.id)
      const later = planned.length > 0 && year === new Date(settings.now).getFullYear() &&
        client.request<{Page:{media:Entry["media"][]}}>(malUpcomingQuery,
          { ids: planned, after:(year+1)*10000, before:(year+2)*10000 }, { signal, background:true }).then(({Page}) => {
          const coming = Page.media.map((media): Entry => ({ media, status:"PLANNING", progress:0, score:null, notes:null,
            updatedAt:0, startedAt:{}, completedAt:{} }))
          const extras = planningCards(coming,[],year,settings.now,settings.timeZone,false,settings.includeNSFW)
          if (extras.length) update(extras.reduce(place,cards))
        })
      await Promise.allSettled([cast,later])
    }
    return recap
  } catch (error) {
    signal?.throwIfAborted()
    throw error instanceof RecapFailure ? error : new RecapFailure({ kind:"offline" })
  }
}

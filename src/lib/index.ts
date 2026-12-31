import { AniList, NotFound } from "./anilist"
import { planningQuery, malQuery, malUpcomingQuery, listQuery, activityQuery, mangaActivityQuery, latestMangaQuery, castQuery } from "./queries"
import { planningCards, buildStory, repeating, needsHistory, place, touched, uniqueEntries, withoutImportDates, type Entry, type Activity } from "./stats"
import { tropes, voiceCard, type Cast, type Favourites } from "./extras"
import type { MalEntry, MalList } from "./mal"
import type { Anime, Recap, RecapError, LoadOptions } from "./types"

export * from "./types"
export { encodeSummary, decodeSummary } from "./share"
export { readExports, type MalList } from "./mal"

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

async function castOf(shows: Anime[], signal?: AbortSignal) {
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
  const settings = { now: Date.now(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, complete: false }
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
        const extras = planningCards([...shows,...entries],activity,year,settings.now,settings.timeZone,list.hasNextChunk)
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

/** The titles dated in the year, looked up on AniList. Nothing else in an export can be placed in one. */
async function lookUp(list: MalEntry[], type: "ANIME" | "MANGA", year: number, options: LoadOptions): Promise<Entry[]> {
  const dated = list.filter(e => e.status !== "PLANNING" && (e.startedAt.year === year || e.completedAt.year === year))
  const chunks = Array.from({ length: Math.ceil(dated.length / 50) }, (_, i) => dated.slice(i * 50, i * 50 + 50))
  const pages = await Promise.all(chunks.map(chunk => client.request<{Page:{media:(Entry["media"] & {idMal:number})[]}}>(malQuery,
    { ids: chunk.map(e => e.id), type, reading: type === "MANGA" }, options)))
  const media = new Map(pages.flatMap(p => p.Page.media).map(m => [m.idMal, m]))
  // An export does not say when an entry changed, so only this year's progress is known to be this year's.
  const updatedAt = Date.now() / 1000
  return dated.flatMap(({ id, ...e }) => media.has(id) ? [{ ...e, media: media.get(id)!, updatedAt }] : [])
}

/** The same recap from exported MyAnimeList files. */
export async function loadMal(list: MalList, year: number, options: LoadOptions = {}): Promise<Recap> {
  const { signal } = options
  const settings = { now: Date.now(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, complete: false }
  try {
    options.onProgress?.({ step: "list" })
    const [shows, manga] = await Promise.all([lookUp(list.anime,"ANIME",year,options), lookUp(list.manga,"MANGA",year,options)])
    signal?.throwIfAborted()
    const { recap, visible } = buildStory(list.name, year, shows, [], { ...settings, manga })
    if (!recap.cards.length) {
      const years = new Map<number, number>()
      for (const e of [...list.anime,...list.manga]) if (e.status !== "PLANNING")
        for (const y of new Set([e.startedAt.year,e.completedAt.year])) if (y && y !== year) years.set(y,(years.get(y) ?? 0)+1)
      throw new RecapFailure({ kind:"empty-year", year,
        years:Array.from(years,([year,count]) => ({year,count})).sort((a,b) => b.year-a.year) })
    }
    if (recap.kind === "anime") recap.more = async onUpdate => {
      let { cards } = recap
      const update = (next: Recap["cards"]) => {
        if (signal?.aborted) return
        cards = next
        onUpdate({ ...recap, cards })
      }
      const cast = castOf(visible,signal).then(media => {
        const themes = tropes(visible,media), voice = voiceCard(visible,media)
        const next = cards.map(c => c.id === "type" && c.kind === "anime" ? { ...c, tropes:themes } : c)
        if (voice || themes.length) update(voice ? place(next,voice) : next)
      })
      const ids = list.anime.filter(e => e.status === "PLANNING").map(e => e.id)
      const later = ids.length > 0 && year === new Date(settings.now).getFullYear() &&
        client.request<{Page:{media:Entry["media"][]}}>(malUpcomingQuery,
          { ids, after:(year+1)*10000, before:(year+2)*10000 }, { signal, background:true }).then(({Page}) => {
          const planned = Page.media.map((media): Entry => ({ media, status:"PLANNING", progress:0, score:null, notes:null,
            updatedAt:0, startedAt:{}, completedAt:{} }))
          const extras = planningCards(planned,[],year,settings.now,settings.timeZone,false)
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

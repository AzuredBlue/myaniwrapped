import { AniList, NotFound } from "./anilist"
import { listQuery, activityQuery, castQuery } from "./queries"
import { buildStory, needsHistory, place, touched, uniqueEntries, type Entry, type Activity } from "./stats"
import { tropes, voiceCard, type Cast, type Favourites } from "./extras"
import type { Anime, Recap, RecapError, LoadOptions } from "./types"

export * from "./types"
export { encodeSummary, decodeSummary } from "./share"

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
    const reading = readList(name,"MANGA",start,options).catch(() => null)
    const { user, shows } = await readList(name,"ANIME",start,options)
    const ids = shows.filter(e => needsHistory(e,year,start,yearStart(year + 1))).map(e => e.media.id)
    const [partly, books] = await Promise.all([history(user.id,year,ids,options), reading])
    signal?.throwIfAborted()
    const shared = { ...settings, manga:books?.shows, favourites:user.favourites }
    const { recap, visible } = buildStory(user.name, year, shows, partly.log, shared)
    if (!recap.cards.length) {
      if (!books) throw new RecapFailure({kind:"offline"})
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
      const binge = history(user.id,year,everything,{ signal },true).then(({ log, truncated }) => {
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
      // A corrected log can add titles, so the cast waits for it.
      const cast = (partly.truncated ? binge.catch(() => {}) : Promise.resolve()).then(async () => {
        const media = await castOf(seen,signal)
        const themes = tropes(seen,media), voice = voiceCard(seen,media)
        let next = cards.map(c => c.id === "type" && c.kind === "anime" ? { ...c, tropes:themes } : c)
        if (voice) next = place(next,voice)
        if (voice || themes.length) update(next)
      })
      await Promise.allSettled([cast,binge])
    }
    return recap
  } catch (error) {
    signal?.throwIfAborted()
    if (error instanceof RecapFailure) throw error
    throw new RecapFailure({ kind: error instanceof NotFound ? "not-found" : "offline" })
  }
}

import { AniList, NotFound } from "./anilist"
import { listQuery, activityQuery, voiceQuery } from "./queries"
import { buildStory, order, uniqueEntries, type Entry, type Activity } from "./stats"
import { voiceCard, type Cast, type Favourites } from "./extras"
import type { Anime, Card, Recap, RecapError, LoadOptions } from "./types"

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

async function history(user: number, year: number, ids: number[] | null, options: LoadOptions) {
  const log: Activity[] = []
  if (year < 1970) return { log, truncated: false }
  const after = new Date(year, 0, 1).getTime() / 1000 - 1
  const before = new Date(year + 1, 0, 1).getTime() / 1000
  const cap = ids ? 3 : 12
  const report = (done: number, more: boolean) => {
    if (ids && !client.waiting) options.onProgress?.({
      step: "history", entries: ids.length, done, total: more ? done + 1 : done,
    })
  }
  report(0, true)
  let done = 0
  while (done < cap) {
    // AniList's page counts are placeholders. Only hasNextPage is reliable.
    const size = done === 0 ? 1 : Math.min(3, cap - done)
    const wave = new AbortController()
    const signal = options.signal ? AbortSignal.any([options.signal, wave.signal]) : wave.signal
    const requests = Array.from({ length: size }, (_, i) =>
      client.request<{ Page: Page }>(activityQuery,
        // AniList answers 500 to an explicit null filter, so leave it out.
        { user, ...(ids && { ids }), after, before, page: done + i + 1 },
        { ...options, signal, background: !ids }).catch(error => ({ error })))
    try {
      // Consume in order so an early end cancels any speculative pages still queued.
      for (const request of requests) {
        const result = await request
        if ("error" in result) throw result.error
        const { activities, pageInfo } = result.Page
        log.push(...activities)
        report(++done, pageInfo.hasNextPage)
        if (!pageInfo.hasNextPage) return { log, truncated: false }
      }
    } finally {
      wave.abort()
    }
  }
  return { log, truncated: true }
}

async function readList(name: string, type: "ANIME" | "MANGA", start: number, options: LoadOptions) {
  const entries: Entry[] = []
  for (let chunk = 1; ; chunk++) {
    const variables = { name, type, chunk, reading:type === "MANGA" }
    const { MediaListCollection: list } = await client.request<{MediaListCollection: List}>(listQuery, variables, options)
    if (!list?.user) throw new NotFound()
    const batch = list.lists.flatMap(l => l.entries)
    entries.push(...batch)
    if (!list.hasNextChunk || batch.some(e => e.updatedAt < start)) {
      return { user:list.user, shows:uniqueEntries(entries) }
    }
  }
}

async function voices(shows: Anime[], signal?: AbortSignal) {
  if (shows.length < 3 || shows.length > 300) return
  const requests = []
  for (let i=0; i<shows.length; i+=50) {
    const ids = shows.slice(i,i+50).map(a => a.id)
    requests.push(client.request<{Page:{media:Cast[]}}>(voiceQuery,{ids},{signal,background:true}))
  }
  const pages = await Promise.all(requests)
  return voiceCard(shows,pages.flatMap(p => p.Page.media))
}

export async function loadRecap(input: string, year: number, options: LoadOptions = {}): Promise<Recap> {
  const name = input.trim().toLowerCase()
  const start = new Date(year, 0, 1).getTime() / 1000
  const settings = { now: Date.now(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, complete: false }
  try {
    options.onProgress?.({ step: "list" })
    const [{ user, shows }, books] = await Promise.all([
      readList(name,"ANIME",start,options),
      readList(name,"MANGA",start,options).catch(() => null),
    ])
    options.signal?.throwIfAborted()
    const ids = shows.filter(e => {
      const from = e.startedAt.year, to = e.completedAt.year
      if (to === year && from === year) return false
      return from === year || to === year || e.updatedAt >= start
    }).map(e => e.media.id)
    const historyResult = ids.length ? await history(user.id, year, ids, options) : null
    options.signal?.throwIfAborted()
    const {recap,visible} = buildStory(user.name, year, shows, historyResult?.log ?? [], {
      ...settings, manga:books?.shows, favourites:user.favourites ?? books?.user.favourites,
      truncated:historyResult?.truncated,
    })
    if (!recap.cards.length) {
      if (!books) throw new RecapFailure({kind:"offline"})
      throw new RecapFailure({ kind: "empty-year", year, years: recap.years })
    }
    const {onUpdate,signal} = options
    if (onUpdate && recap.kind === "anime") setTimeout(async () => {
      let cards = recap.cards
      const add = (card?: Card) => {
        if (!card || signal?.aborted) return
        cards = [...cards,card].sort((a,b) => order.indexOf(a.id)-order.indexOf(b.id))
        onUpdate({ ...recap, cards })
      }
      try {
        const full = await history(user.id, year, null, { signal })
        if (!full.truncated && !signal?.aborted) {
          const result = buildStory(user.name, year, shows, full.log, { ...settings, complete:true })
          add(result.recap.cards.find(c => c.id === "binge"))
        }
      } catch { /* Missing activity history does not affect the cast. */ }
      if (!signal?.aborted) {
        try { add(await voices(visible,signal)) } catch { /* Cast is optional. */ }
      }
    }, 0)
    return recap
  } catch (error) {
    options.signal?.throwIfAborted()
    if (error instanceof RecapFailure) throw error
    throw new RecapFailure({ kind: error instanceof NotFound ? "not-found" : "offline" })
  }
}

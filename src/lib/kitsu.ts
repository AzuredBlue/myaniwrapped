import type { Entry } from "./stats"

// Covers and genres for exported lists while AniList cannot be reached. Kitsu knows the ids of both other sites.
type Media = Omit<Entry["media"], "id">
type Item = { id: string; attributes: Record<string, any>; relationships?: Record<string, { data?: { id: string } | { id: string }[] | null }> }
type Answer = { data: Item[]; included?: Item[] }

export const genres = new Set(["Action", "Adventure", "Comedy", "Drama", "Ecchi", "Fantasy", "Horror", "Magical Girl", "Mecha", "Music", "Mystery",
  "Psychological", "Romance", "Sci-Fi", "Slice of Life", "Sports", "Supernatural", "Thriller"])
/** Its pictures can be shown, but it does not let a page draw them into an image. */
export const kitsuPicture = /^https:\/\/media\.kitsu\.app\/[a-zA-Z0-9._/-]{1,512}$/

async function request(signal: AbortSignal, path: string, query: Record<string, string>): Promise<Answer> {
  const response = await fetch(`https://kitsu.app/api/edge/${path}?${new URLSearchParams({ ...query, "page[limit]": "20" })}`,
    { referrerPolicy: "no-referrer", signal })
  const answer: Answer = await response.json()
  if (!response.ok || !Array.isArray(answer.data)) throw new Error("Kitsu request failed")
  return answer
}
/** Twenty at a time, the most it gives. What fails is left out. */
async function each<T, R>(all: T[], signal: AbortSignal, work: (some: T[]) => Promise<R[]>) {
  const results: R[] = []
  let next = 0
  async function worker() {
    while (next < all.length && !signal.aborted) {
      const start = next
      next += 20
      try { results.push(...await work(all.slice(start, next))) }
      catch { break }
    }
  }
  await Promise.all([worker(), worker(), worker()])
  return results
}

function media({ attributes: a, relationships }: Item, names: Map<string, string>): Partial<Media> {
  const cover = a.posterImage?.large, average = Math.round(Number(a.averageRating)), [year, month, day] = String(a.startDate ?? "").split("-").map(Number)
  const categories = relationships?.categories?.data
  return {
    isAdult: a.nsfw === true || a.ageRating === "R18",
    genres: (Array.isArray(categories) ? categories : []).map(c => names.get(c.id)?.replace("Science Fiction", "Sci-Fi") ?? "").filter(g => genres.has(g)),
    ...(typeof cover === "string" && kitsuPicture.test(cover) && { coverImage: { extraLarge: cover, color: null } }),
    ...(average > 0 && average <= 100 && { meanScore: average }),
    ...(Number.isInteger(a.episodeLength) && a.episodeLength > 0 && a.episodeLength <= 600 && { duration: Number(a.episodeLength) }),
    ...(year > 1900 && { startDate: { year, month, day } }),
  }
}

/** By the id each title was asked for with. `known` has the Kitsu ids that need no looking up. */
export async function fromKitsu(site: "myanimelist/anime" | "myanimelist/manga" | "anidb", ids: number[], known?: Map<number, number>, parent?: AbortSignal) {
  const timeout = AbortSignal.timeout(8000)
  const signal = parent ? AbortSignal.any([parent, timeout]) : timeout
  const ask = request.bind(null, signal)
  const type = site === "myanimelist/manga" ? "manga" : "anime"
  const pairs = ids.flatMap((id): [number, number][] => known?.has(id) ? [[id, known.get(id)!]] : [])
  const found = await each(ids.filter(id => !known?.has(id)), signal, async some => (await ask("mappings", {
    "filter[externalSite]": site, "filter[externalId]": some.join(), include: "item",
    "fields[mappings]": "externalId,item", [`fields[${type}]`]: "slug" })).data.flatMap(({ attributes, relationships }): [number, number][] => {
      const item = relationships?.item?.data
      return item && !Array.isArray(item) ? [[Number(attributes.externalId), Number(item.id)]] : []
    }))
  // A few ids are on two titles. The older one is the main series.
  pairs.push(...found.sort((a, b) => b[1] - a[1]))
  const byId = new Map(pairs)
  const items = await each([...new Set(byId.values())], signal, async some => {
    const { data, included } = await ask(type, { "filter[id]": some.join(), include: "categories", "fields[categories]": "title",
      [`fields[${type}]`]: "posterImage,ageRating,averageRating,startDate,categories" + (type === "anime" ? ",nsfw,episodeLength" : "") })
    const names = new Map((included ?? []).map(c => [c.id, String(c.attributes.title)]))
    return data.map((item): [number, Partial<Media>] => [Number(item.id), media(item, names)])
  })
  const details = new Map(items)
  return new Map([...byId].flatMap(([id, kitsu]): [number, Partial<Media>][] => details.has(kitsu) ? [[id, details.get(kitsu)!]] : []))
}

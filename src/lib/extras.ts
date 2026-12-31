import type { Anime, Card, Kind, StudioPick } from "./types"
import type { Entry } from "./stats"

type Nodes<T> = { nodes: T[] }
type Person = { name: { userPreferred: string }; image: { large: string } }
type Tag = { name: string; rank: number; isAdult: boolean; isMediaSpoiler: boolean; isGeneralSpoiler: boolean }
export interface Favourites {
  anime?: Nodes<{ id: number }>
  manga?: Nodes<{ id: number }>
  studios?: Nodes<{ name: string }>
  characters?: Nodes<Person & { id: number; media: Nodes<{ id: number }> }>
}
export interface Cast {
  id: number
  tags?: Tag[]
  characters: { edges: { role: string; node: Person & { id: number }; voiceActors: (Person & { id: number })[] }[] }
}

export function favouriteCard(shows: Anime[], kind: Kind, favourites?: Favourites): Card | undefined {
  if (!favourites) return
  const byId = new Map(shows.map(a => [a.id,a]))
  const characters = (favourites.characters?.nodes ?? []).flatMap(c => {
    const from = c.media.nodes.map(m => byId.get(m.id)).find(a => a)
    return from ? [{ id:c.id, name:c.name.userPreferred, image:c.image.large, from }] : []
  }).slice(0,6)
  // A title already named under its character is not shown again.
  const anime = (favourites[kind]?.nodes ?? []).flatMap(m => byId.get(m.id) ?? [])
    .filter(a => !characters.some(c => c.from === a)).slice(0,6)
  if (anime.length || characters.length) return { id:"faves", anime, characters }
}

export function studioCard(shows: Anime[], sources: Map<Anime,Entry>, favourites?: Favourites): Card | undefined {
  const groups = new Map<string, Anime[]>()
  for (const a of shows) {
    // AniList often lists the same studio twice on one title.
    const studios = sources.get(a)!.media.studios?.nodes.filter(s => s.isAnimationStudio) ?? []
    for (const name of new Set(studios.map(s => s.name))) {
      if (!groups.has(name)) groups.set(name, [])
      groups.get(name)!.push(a)
    }
  }
  const picks = Array.from(groups, ([name,shows]) => {
    const scored = shows.filter(a => a.score)
    const average = scored.length ? scored.reduce((sum,a) => sum + a.score!,0) / scored.length : null
    const favourite = favourites?.studios?.nodes.some(s => s.name === name) ?? false
    const pick: StudioPick = { name, count:shows.length, favourite, average,
      shows:[...new Map(shows.map(a => [a.title,a])).values()].slice(0,6) }
    return { pick, scores: scored.length }
  }).filter(s => s.pick.count >= 2).sort(({pick:a},{pick:b}) => b.count-a.count || (b.average ?? 0)-(a.average ?? 0))
  if (!picks.length || picks[0].pick.count < 3) return
  const best = picks.filter(s => s.scores >= 3).map(s => s.pick).sort((a,b) => b.average! - a.average!)[0]
  return { id:"studios", top:picks.slice(0,3).map(s => s.pick), best:best?.name ?? null }
}

export function exactDate(d: Entry["startedAt"]) {
  if (!d.year || !d.month || !d.day) return
  const date = new Date(Date.UTC(d.year,d.month-1,d.day))
  if (date.getUTCMonth() === d.month-1 && date.getUTCDate() === d.day) return date
}

export function haulCard(shows: Anime[], sources: Map<Anime,Entry>, year: number): Card | undefined {
  let haul: Extract<Card,{id:"haul"}> | undefined
  for (const anime of shows) {
    const e = sources.get(anime)!
    if (anime.format === "Movies" || (anime.totalEpisodes ?? 0) <= 1 || e.completedAt.year !== year) continue
    const start = exactDate(e.startedAt), end = exactDate(e.completedAt)
    if (!start || !end) continue
    const days = (end.getTime() - start.getTime()) / 86400000
    if (days >= 180 && days > (haul?.days ?? 0)) {
      haul = {id:"haul", anime, days, started:start.toISOString().slice(0,10), finished:end.toISOString().slice(0,10)}
    }
  }
  return haul
}

// These describe most anime, so they say nothing about someone's taste.
const castTags = /protagonist$|^primarily .* cast$|^heterosexual$|^ensemble cast$/i
export function tropes(shows: Anime[], cast: Cast[]) {
  const ids = new Set(shows.map(a => a.id)), counts = new Map<string, number>()
  for (const { id, tags } of cast) {
    if (!ids.has(id)) continue
    for (const t of tags ?? []) {
      if (t.rank < 60 || t.isAdult || t.isMediaSpoiler || t.isGeneralSpoiler || castTags.test(t.name)) continue
      counts.set(t.name,(counts.get(t.name) ?? 0) + 1)
    }
  }
  return Array.from(counts,([name,count]) => ({name,count})).filter(t => t.count >= 3)
    .sort((a,b) => b.count-a.count).slice(0,3)
}

export function voiceCard(shows: Anime[], cast: Cast[]): Card | undefined {
  if (shows.length < 3) return
  const byId = new Map(cast.map(c => [c.id,c]))
  const actors = new Map<number, {person:Person; roles: Map<number,{id:number;character:string;image:string;anime:Anime}>}>()
  for (const anime of shows) {
    const media = byId.get(anime.id)
    if (!media) return
    for (const {role,node,voiceActors} of media.characters.edges) {
      if (role !== "MAIN") continue
      for (const person of voiceActors) {
        if (!actors.has(person.id)) actors.set(person.id,{person,roles:new Map()})
        const {roles} = actors.get(person.id)!
        if (!roles.has(anime.id)) roles.set(anime.id,{id:node.id,character:node.name.userPreferred,image:node.image.large,anime})
      }
    }
  }
  const top = [...actors].filter(([,a]) => a.roles.size >= 3)
    .sort(([,a],[,b]) => b.roles.size-a.roles.size).slice(0,3)
    .map(([id,{person,roles}]) => ({
      id, name:person.name.userPreferred, image:person.image.large, shows:roles.size,
      roles:[...roles.values()].filter((r,i,all) => all.findIndex(x => x.character === r.character) === i).slice(0,4),
    }))
  if (top.length) return { id:"voice", top }
}

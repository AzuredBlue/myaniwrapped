import type { Anime, Card, Kind, StudioPick } from "./types"
import type { Entry } from "./stats"

type Nodes<T> = { nodes: T[] }
type Person = { id: number; name: { userPreferred: string }; image: { large: string } }
export interface Favourites {
  anime?: Nodes<{ id: number }>
  manga?: Nodes<{ id: number }>
  studios?: Nodes<{ name: string }>
  characters?: Nodes<Person & { media: Nodes<{ id: number }> }>
}
export interface Cast {
  id: number
  characters: { edges: { role: string; node: Person; voiceActors: Person[] }[] }
}

export function favouriteCard(shows: Anime[], kind: Kind, favourites?: Favourites): Card | undefined {
  if (!favourites) return
  const byId = new Map(shows.map(a => [a.id,a]))
  const anime = (favourites[kind]?.nodes ?? []).flatMap(m => byId.get(m.id) ?? []).slice(0,3)
  const characters = (favourites.characters?.nodes ?? []).flatMap(c => {
    const from = c.media.nodes.map(m => byId.get(m.id)).find(a => a)
    return from ? [{ name:c.name.userPreferred, image:c.image.large, from }] : []
  }).slice(0,3)
  if (anime.length || characters.length) return { id:"faves", anime, characters }
}

export function studioCard(shows: Anime[], sources: Map<Anime,Entry>, favourites?: Favourites): Card | undefined {
  const groups = new Map<string, Anime[]>()
  for (const a of shows) {
    for (const studio of sources.get(a)!.media.studios.nodes) {
      if (!studio.isAnimationStudio) continue
      if (!groups.has(studio.name)) groups.set(studio.name, [])
      groups.get(studio.name)!.push(a)
    }
  }
  const picks = Array.from(groups, ([name,shows]) => {
    const scored = shows.filter(a => a.score)
    const average = scored.length >= 3 ? scored.reduce((sum,a) => sum + a.score!,0) / scored.length : null
    const favourite = favourites?.studios?.nodes.some(s => s.name === name) ?? false
    const pick: StudioPick = { name, count:shows.length, favourite, average, shows:shows.slice(0,3) }
    return pick
  }).sort((a,b) => b.count-a.count)
  const most = picks[0]
  if (!most || most.count < 3) return
  const best = picks.filter(s => s.average !== null).sort((a,b) => b.average! - a.average!)[0]
  return { id:"studios", most, best:best && best !== most ? best : null }
}

function exactDate(d: Entry["startedAt"]) {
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

export function voiceCard(shows: Anime[], cast: Cast[]): Card | undefined {
  if (shows.length < 3 || shows.length > 300) return
  const byId = new Map(cast.map(c => [c.id,c]))
  const actors = new Map<number, {person:Person; roles: Map<number,{character:string;image:string;anime:Anime}>}>()
  for (const anime of shows) {
    const media = byId.get(anime.id)
    if (!media) return
    for (const {role,node,voiceActors} of media.characters.edges) {
      if (role !== "MAIN") continue
      for (const person of voiceActors) {
        if (!actors.has(person.id)) actors.set(person.id,{person,roles:new Map()})
        const {roles} = actors.get(person.id)!
        if (!roles.has(anime.id)) roles.set(anime.id,{character:node.name.userPreferred,image:node.image.large,anime})
      }
    }
  }
  const [first,...rest] = [...actors.values()].sort((a,b) => b.roles.size-a.roles.size)
  if (!first || first.roles.size < 3) return
  const tied = rest.filter(a => a.roles.size === first.roles.size).map(a => a.person.name.userPreferred)
  return {id:"voice",name:first.person.name.userPreferred,image:first.person.image.large,
    shows:first.roles.size,tied,roles:[...first.roles.values()].filter((r,i,all) => all.findIndex(x => x.character === r.character) === i).slice(0,4)}
}

import media from "./demo-media.json"
import books from "./demo-manga.json"
import { buildRecap, type Entry } from "./stats"
import type { Kind, Recap } from "./types"

export function demoRecap(kind: Kind = "anime"): Recap {
  const year = 2026
  const score = new Map([[0, 100], [9, 97], [15, 99], [18, 41], [23, 96], [12, 52]])
  const notes = new Map([
    [0, "I still think about that last train ride."],
    [9, "How can something so strange feel so familiar?"],
    [18, "I kept waiting for them to talk to each other."],
    [12, "Lost me after the first few episodes."],
    [21, "Watched this one with my sister."],
  ])
  const entries = media.map((m, i): Entry => {
    const status = [1, 26, 33].includes(i) ? "CURRENT" : [12, 18, 24].includes(i)
      ? "DROPPED" : i === 11 ? "PAUSED" : "COMPLETED"
    const month = i % 4 === 0 ? 10 : i % 12 + 1
    return {
      media: { ...m, isAdult: false }, status, updatedAt: Date.UTC(year, month - 1, 20) / 1000,
      progress: status === "COMPLETED" ? m.episodes! : i % 7 + 3,
      startedAt: { year, month }, completedAt: status === "COMPLETED" ? { year, month, day: 20 } : {},
      score: score.get(i) ?? 70 + i % 24, notes: notes.get(i) ?? null,
    }
  })
  entries[0].startedAt = {year:2025,month:7,day:9}
  const person = (id:number, name:string) => ({
    id, name:{userPreferred:name}, image:{large:media[id].coverImage.extraLarge},
  })
  const actor = person(9,"Aoi Minami")
  const characters = ["Mio", "Shin", "Hana", "Rei"].map((name,i) => ({
    ...person(i,name), media:{nodes:[{id:media[i].id}]},
  }))
  const cast = entries.map(({media:m},i) => ({
    id:m.id, tags:["Found Family","Coming of Age","Iyashikei"].slice(0,i%4).map(name => ({
      name,rank:80,isAdult:false,isGeneralSpoiler:false,isMediaSpoiler:false,
    })), characters:{edges:i < 4 ? [{role:"MAIN",node:characters[i],voiceActors:[actor]}] : []},
  }))
  const favourites = {anime:{nodes:[{id:media[9].id},{id:media[15].id}]},manga:{nodes:[{id:books[8].id}]},characters:{nodes:characters},studios:{nodes:[{name:"Sunrise"}]}}
  const manga = books.map((m, i): Entry => {
    const reading = m.chapters === null || i === 9, month = i % 5 === 0 ? 7 : i % 12 + 1
    return {
      media: { ...m, isAdult: false, format: i === 1 ? "NOVEL" : m.format }, status: reading ? "CURRENT" : "COMPLETED",
      updatedAt: Date.UTC(year, month - 1, 20) / 1000, progress: reading ? 41 + i * 6 : m.chapters!,
      startedAt: { year, month: 1 }, completedAt: reading ? {} : { year, month, day: 20 },
      score: [82, 58, 76, 0, 0, 91, 74, 80, 98, 0][i] ?? 75,
      notes: i === 8 ? "Had to put it down for a week. Then finished it in one night." : null,
    }
  })
  return buildRecap("Mika", year, kind === "anime" ? entries : [], [{
    media: { id: media[15].id }, createdAt: Date.UTC(year, 3, 19, 17) / 1000,
    status: "watched episode", progress: "1 - 11",
  }, {
    media: { id: media[0].id }, createdAt: Date.UTC(year, 9, 18, 17) / 1000,
    status: "watched episode", progress: "20 - 26",
  }], { now: Date.UTC(year, 11, 31), timeZone: "UTC", complete: true, manga, cast, favourites, demo:true })
}

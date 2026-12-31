import media from "./demo-media.json"
import books from "./demo-manga.json"
import { buildRecap, type Entry } from "./stats"
import type { Kind, Recap } from "./types"

export function demoRecap(kind: Kind = "anime"): Recap {
  const year = 2026
  const score = new Map([[0, 100], [9, 100], [15, 100], [32, 100], [21, 0], [17, 70], [18, 41], [23, 100], [12, 52]])
  const notes = new Map([
    [0, "I still think about that last train ride."],
    [9, "How can something so strange feel so familiar?"],
    [18, "I kept waiting for them to talk to each other."],
    [12, "Lost me after the first few episodes."],
    [17, "The scenery stayed with me longer than the story."],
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
  entries[33].media.status = "RELEASING"
  entries[33].media.nextAiringEpisode = { episode: 11 }
  entries[17].createdAt = Date.UTC(2025, 1, 1) / 1000
  entries[17].startedAt.day = 1
  const person = (id:number, name:string) => ({
    id:id+1, name:{userPreferred:name}, image:{large:media[id].coverImage.extraLarge},
  })
  const actors = [person(9,"Aoi Minami"),person(10,"Jun Ito"),person(11,"Rin Sato")]
  const characters = ["Mio", "Shin", "Hana", "Rei", "Yuki", "Ren"].map((name,i) => ({
    ...person(i,name), media:{nodes:[{id:media[i].id}]},
  }))
  const cast = entries.map(({media:m},i) => ({
    id:m.id, tags:["Found Family","Coming of Age","Iyashikei"].slice(0,i%4).map(name => ({
      name,rank:80,isAdult:false,isGeneralSpoiler:false,isMediaSpoiler:false,
    })), characters:{edges:i < 12 ? [{role:"MAIN",node:characters[i%6],voiceActors:[actors[i%3]]}] : []},
  }))
  const favourites = {anime:{nodes:[9,15,17,23,32].map(i => ({id:media[i].id}))},manga:{nodes:[{id:books[8].id}]},characters:{nodes:characters},studios:{nodes:[{name:"Sunrise"}]}}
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
  manga.filter(e => e.status === "CURRENT").forEach(e => e.media.status = "RELEASING")
  const planned = [14,16,19,22,25,28,30,31,34,35,36]
  const planning = planned.map((i,n) => ({
    ...entries[i], status:"PLANNING", progress:0, createdAt:Date.UTC(year,1,1)/1000, startedAt:{}, completedAt:{},
    media:{...entries[i].media,status:n < 5 ? "NOT_YET_RELEASED" : "FINISHED",
      startDate:n < 5 ? {year:year+1,month:[1,2,4,8][n],day:[9,17][n]} : entries[i].media.startDate},
  }))
  const undated = entries.slice(0,6).map((e,i) => ({
    ...e, media:{...e.media,id:900000+i}, startedAt:{}, completedAt:{},
  }))
  const watched = entries.filter((_,i) => !planned.includes(i)).concat(undated)
  return buildRecap("Mika", year, kind === "anime" ? watched : [], [{
    media: { id: media[15].id }, createdAt: Date.UTC(year, 3, 19, 17) / 1000,
    status: "watched episode", progress: "1 - 11",
  }, {
    media: { id: media[0].id }, createdAt: Date.UTC(year, 3, 19, 20) / 1000,
    status: "watched episode", progress: "20 - 26",
  }], { now: Date.UTC(year, 11, 31), timeZone: "UTC", complete: true, planning, manga, cast, favourites, demo:true })
}

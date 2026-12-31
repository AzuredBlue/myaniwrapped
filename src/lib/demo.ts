import media from "./demo-media.json"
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
    id:m.id, characters:{edges:i < 4 ? [{role:"MAIN",node:characters[i],voiceActors:[actor]}] : []},
  }))
  const titles = {nodes:media.slice(0,3).map(m => ({id:m.id}))}
  const favourites = {anime:titles,manga:titles,characters:{nodes:characters},studios:{nodes:[{name:"Sunrise"}]}}
  for (const [i,e] of entries.entries()) {
    e.media.tags = ["Found Family","Coming of Age","Ensemble Cast"].slice(0,i%4).map(name => ({
      name,rank:80,isAdult:false,isGeneralSpoiler:false,isMediaSpoiler:false,
    }))
  }
  const manga = entries.slice(0,16).map((e,i) => ({
    ...e, progressVolumes:2, media:{...e.media,format:i === 4 ? "NOVEL" : i === 6 ? "ONE_SHOT" : "MANGA",
      chapters:i === 6 ? 1 : 15+i, volumes:i === 6 ? 1 : 3,
      staff:{edges:[{role:"Story & Art",node:person(5,"Sora Hayashi")}]},
    },
  }))
  return buildRecap("Mika", year, kind === "anime" ? entries : [], [{
    media: { id: media[15].id }, createdAt: Date.UTC(year, 3, 19, 17) / 1000,
    status: "watched episode", progress: "1 - 11",
  }], { now: Date.UTC(year, 11, 31), timeZone: "UTC", complete: true, manga, cast, favourites, demo:true })
}

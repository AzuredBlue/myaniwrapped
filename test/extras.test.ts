import { expect, test } from "vitest"
import media from "../src/lib/demo-media.json"
import { buildRecap, type Entry } from "../src/lib/stats"
import { voiceCard, type Cast } from "../src/lib/extras"
import { decodeSummary, encodeSummary } from "../src/lib/share"
import { demoRecap } from "../src/lib/demo"

const year = 2026
const now = Date.UTC(year,11,30)
const options = {now,timeZone:"UTC",complete:false}
const person = (id:number) => ({id,name:{userPreferred:"Person "+id},image:{large:"image"}})
const character = (id:number) => ({...person(id),media:{nodes:[{id}]}})
const tag = {name:"Safe",rank:60,isAdult:false,isGeneralSpoiler:false,isMediaSpoiler:false}
function entry(id:number): Entry {
  return {media:{...media[0],id,isAdult:false},progress:26,score:80,updatedAt:now/1000,
    startedAt:{year,month:1,day:1},completedAt:{year,month:7,day:1},status:"COMPLETED",notes:null}
}
function book(id:number) {
  const b = entry(id)
  Object.assign(b.media,{format:"MANGA",chapters:120,volumes:12,staff:{edges:[{role:"Story & Art",node:person(5)}]}})
  return b
}
function cast(id:number): Cast {
  const edge = {role:"MAIN",node:person(id),voiceActors:[person(8),person(9)]}
  return {id,characters:{edges:[edge,{...edge,node:person(20),voiceActors:[person(8)]},
    {...edge,role:"SUPPORTING",voiceActors:[person(10)]}]}}
}

test("tags are ranked by different titles, with spoilers, adult tags and low ranks excluded", () => {
  const entries = [1,2,3,4,5].map(entry)
  for (const e of entries) e.media.tags = [tag,{...tag,name:"Adult",isAdult:true},
    {...tag,name:"Spoiler",isMediaSpoiler:true},{...tag,name:"General",isGeneralSpoiler:true},
    {...tag,name:"Weak",rank:59}]
  const rare = {...tag,name:"Rare"}
  entries[0].media.tags?.push(rare,rare,rare)
  entries[4].media.isAdult = true
  const {cards} = buildRecap("Demo",year,entries,[],options)
  expect(cards.find(c=>c.id==="type")?.tropes).toEqual([{name:"Safe",count:4}])
})

test("studios use at least three scores, mark favourites and collapse a shared winner", () => {
  const entries = [1,2,3,4,5,6,7].map(entry)
  for (const e of entries.slice(4)) {
    e.media.studios = {nodes:[{name:"Other",isAnimationStudio:true}]}
    e.score = 90
  }
  const get = () => buildRecap("Demo",year,entries,[],{...options,favourites:{studios:{nodes:[{name:"Other"}]}}})
    .cards.find(c=>c.id==="studios")
  expect(get()).toMatchObject({most:{name:"Sunrise",count:4},best:{name:"Other",average:90,favourite:true}})
  entries[4].score = 0
  expect(get()?.best).toBeNull()
})

test("haul uses exact calendar days and filters partial dates, movies and single episodes", () => {
  const entries = [1,2,3,4].map(entry)
  entries[1].startedAt = {year:2024}
  entries[2].media.format = "MOVIE"
  entries[3].media.episodes = 1
  const get = () => buildRecap("Demo",year,entries,[],options).cards.find(c=>c.id==="haul")
  expect(get()).toMatchObject({days:181,started:"2026-01-01",finished:"2026-07-01",anime:{id:1}})
  entries[0].startedAt.day = 3
  expect(get()).toBeUndefined()
})

test("favourites must match visible titles watched in the year", () => {
  const entries = [1,2,3].map(entry)
  entries[1].media.isAdult = true
  entries[2].startedAt = entries[2].completedAt = {year:2025}
  const favourites = {characters:{nodes:[2,3,1].map(character)},anime:{nodes:[{id:2},{id:1}]}}
  const card = buildRecap("Demo",year,entries,[],{...options,favourites}).cards.find(c=>c.id==="faves")
  expect(card?.characters.map(c=>c.name)).toEqual(["Person 1"])
  expect(card?.anime.map(a=>a.id)).toEqual([1])
  expect(buildRecap("Demo",year,entries,[],options).cards.some(c=>c.id==="faves")).toBe(false)
})

test("voice counts one main role per title, names ties, and requires complete coverage", () => {
  const shows = buildRecap("Demo",year,[1,2,3].map(entry),[],options).cards.find(c=>c.id==="opening")!.covers
  const actors = [1,2,3].map(cast)
  const card = voiceCard(shows,actors)
  expect(card).toMatchObject({name:"Person 8",shows:3,tied:["Person 9"]})
  if (card?.id==="voice") expect(card.roles).toHaveLength(3)
  for (const c of actors) for (const e of c.characters.edges) e.node = person(77)
  const same = voiceCard(shows,actors)
  if (same?.id==="voice") expect(same.roles).toHaveLength(1)
  expect(voiceCard(shows,actors.slice(1))).toBeUndefined()
  expect(voiceCard(Array(301).fill(shows[0]),actors)).toBeUndefined()
})

test("manga credits only attributable chapters and volumes, with author and partial flag", () => {
  const manga = [1,2,3].map(book)
  manga[1].startedAt = {year:2024}
  manga[2].completedAt = {}
  manga[2].status = "CURRENT"
  manga[2].progressVolumes = 3
  const settings = {...options,manga}
  const mixed = buildRecap("Demo",year,[entry(10)],[],settings)
  expect(mixed.cards.find(c=>c.id==="manga")).toMatchObject({
    total:3,finished:2,chapters:146,partial:true,best:{author:"Person 5"},
  })
  const books = buildRecap("Demo",year,[],[],settings)
  expect(books.kind).toBe("manga")
  expect(books.cards[1]).toMatchObject({hours:0,episodes:146,volumes:15})
})

test("share accepts both kinds and rejects missing or invalid kinds and manga hours", () => {
  for (const kind of ["anime","manga"] as const) {
    const summary = demoRecap(kind).cards.find(c=>c.id==="share")!.summary
    expect(decodeSummary(encodeSummary(summary))).toEqual(summary)
    for (const fields of [{kind:undefined},{kind:"unknown"},{kind:"manga",hours:1}]) {
      const hash = "#s="+Buffer.from(JSON.stringify({...summary,...fields})).toString("base64url")
      expect(decodeSummary(hash)).toBeNull()
    }
  }
})

test("reserves two slots by dropping haul, dropped and gem in order", () => {
  const entries = [1,2,3,4,5,6,7].map(entry)
  entries[0].media.popularity = 100
  entries[0].score = 100
  entries[0].notes = "Loved it."
  entries[1].status = "DROPPED"
  entries[2].status = "CURRENT"
  entries[2].progress = 1
  entries[1].completedAt = entries[2].completedAt = {}
  const settings = {...options,manga:[book(10)],favourites:{anime:{nodes:[{id:1}]}}}
  const get = () => buildRecap("Demo",year,entries,[],settings).cards.map(c=>c.id)
  expect(get()).toHaveLength(13)
  expect(get()).toEqual(["opening","damage","seasons","type","studios","digging","faves","fight","notes","manga","shelf","next","share"])
  entries[0].notes = null
  expect(get()).toContain("gem")
  settings.manga = []
  expect(get()).toContain("dropped")
  expect(get()).not.toContain("haul")
})

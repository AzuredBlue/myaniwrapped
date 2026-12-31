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
  const cast: Cast[] = entries.map(e => ({id:e.media.id,characters:{edges:[]},tags:[tag,{...tag,name:"Adult",isAdult:true},
    {...tag,name:"Spoiler",isMediaSpoiler:true},{...tag,name:"General",isGeneralSpoiler:true},
    {...tag,name:"Weak",rank:59},{...tag,name:"Male Protagonist"},{...tag,name:"Heterosexual"}]}))
  const rare = {...tag,name:"Rare"}
  cast[0].tags?.push(rare,rare)
  entries[4].media.isAdult = true
  const {cards} = buildRecap("Demo",year,entries,[],{...options,cast})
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

test("favourites must match visible titles watched in the year and name each title once", () => {
  const entries = [1,2,3,4].map(entry)
  entries[1].media.isAdult = true
  entries[2].startedAt = entries[2].completedAt = {year:2025}
  const favourites = {characters:{nodes:[2,3,1].map(character)},anime:{nodes:[{id:2},{id:1},{id:4}]}}
  const card = buildRecap("Demo",year,entries,[],{...options,favourites}).cards.find(c=>c.id==="faves")
  expect(card?.characters.map(c=>c.name)).toEqual(["Person 1"])
  expect(card?.anime.map(a=>a.id)).toEqual([4])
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
    total:3,finished:2,chapters:146,partial:true,first:true,best:null,
  })
  // The best manga is already in the top three, so this card shows other covers.
  expect(mixed.cards.find(c=>c.id==="shelf")?.top.some(a=>a.label==="Manga")).toBe(true)
  expect(mixed.cards.slice(0,3).map(c=>c.id)).toEqual(["opening","manga","damage"])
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
  expect(get()).toEqual(["opening","damage","manga","seasons","type","studios","digging","faves","fight","notes","shelf","next","share"])
  entries[0].notes = null
  expect(get()).toContain("gem")
  settings.manga = []
  expect(get()).toContain("dropped")
  expect(get()).not.toContain("haul")
})

test("cards about titles mix anime and manga, totals and larger-list cards do not", () => {
  const entries = [1,2,3,4,5,6].map(entry), manga = [11,12].map(book)
  entries.forEach((e,i) => { e.score = 70+i; e.media.genres = ["Drama"] })
  manga[0].score = 95
  manga[0].notes = "Best thing I read."
  manga[1] = {...manga[1],status:"CURRENT",completedAt:{},progress:300,media:{...manga[1].media,chapters:null}}
  entries[5] = {...entries[5],status:"CURRENT",completedAt:{},progress:2}
  const {cards} = buildRecap("Demo",year,entries,[],{...options,manga})
  const find = <T extends typeof cards[number]["id"]>(id:T) => cards.find(c=>c.id===id) as Extract<typeof cards[number],{id:T}>
  expect(find("damage")).toMatchObject({kind:"anime",total:6})
  expect(find("shelf").top[0]).toMatchObject({id:11,label:"Manga"})
  expect(find("notes")).toMatchObject({mixed:true,notes:[{side:"better",anime:{label:"Manga"}}]})
  expect(find("next").shows.map(a=>a.label)).toEqual([undefined,"Manga"])
  expect(find("type")).toMatchObject({kind:"anime",total:6})
  expect(find("share").summary).toMatchObject({kind:"anime",total:6,manga:{total:2}})
  const more = Array.from({length:8},(_,i)=>book(i+20))
  const larger = buildRecap("Demo",year,entries,[],{...options,manga:more}).cards
  expect(larger.slice(0,3).map(c=>c.id)).toEqual(["opening","manga","damage"])
  expect(larger.find(c=>c.id==="type")).toMatchObject({kind:"manga",total:8})
})

test("links keep titles without a cover, and reject broken manga totals", () => {
  const summary = demoRecap().cards.find(c=>c.id==="share")!.summary
  const bare = {...summary,top:summary.top.map(a=>({...a,cover:""}))}
  expect(decodeSummary(encodeSummary(bare))).toEqual(bare)
  expect(() => encodeSummary({...summary,manga:{total:0,chapters:1,partial:false}})).toThrow()
  const {manga,...old} = summary
  expect(decodeSummary(encodeSummary(old))).toEqual(old)
})

test("a studio listed twice on one title counts once", () => {
  const entries = [1,2,3].map(entry)
  for (const e of entries) e.media.studios = {nodes:[1,2].map(() => ({name:"OLM",isAnimationStudio:true}))}
  expect(buildRecap("Demo",year,entries,[],options).cards.find(c=>c.id==="studios")).toMatchObject({most:{count:3}})
})

test("fight counts scores from both lists, and equal scores put the latest finish first", () => {
  const entries = [1,2,3].map(entry), manga = [11,12].map(book)
  for (const e of [...entries,...manga]) {
    e.score = 90
    e.media.meanScore = 85
    e.completedAt = {year,month:1,day:1}
  }
  manga[0].media.meanScore = 40
  manga[1].completedAt = {year,month:12,day:1}
  const {cards} = buildRecap("Demo",year,entries,[],{...options,manga})
  expect(cards.find(c=>c.id==="fight")).toMatchObject({above:{id:11}})
  expect(cards.find(c=>c.id==="shelf")?.top[0].id).toBe(12)
})

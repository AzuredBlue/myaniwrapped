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
  Object.assign(b.media,{format:"MANGA",chapters:120,volumes:12})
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

test("best studio needs three scores and can also be the most watched", () => {
  const entries = [1,2,3,4,5,6,7].map(entry)
  for (const e of entries.slice(4)) {
    e.media.studios = {nodes:[{name:"Other",isAnimationStudio:true}]}
    e.score = 90
  }
  const get = () => buildRecap("Demo",year,entries,[],{...options,favourites:{studios:{nodes:[{name:"Other"}]}}})
    .cards.find(c=>c.id==="studios")
  expect(get()).toMatchObject({top:[{name:"Sunrise",count:4},{name:"Other",average:90,favourite:true}],best:"Other"})
  entries[4].score = 0
  expect(get()?.best).toBe("Sunrise")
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

test("voice counts one main role per title, keeps encounter order for ties, and requires complete coverage", () => {
  const shows = buildRecap("Demo",year,[1,2,3].map(entry),[],options).cards.find(c=>c.id==="opening")!.covers
  const actors = [1,2,3].map(cast)
  const card = voiceCard(shows,actors)
  expect(card).toMatchObject({top:[{id:8,name:"Person 8",shows:3},{id:9,shows:3}]})
  if (card?.id==="voice") expect(card.top[0].roles).toHaveLength(3)
  for (const c of actors) for (const e of c.characters.edges) e.node = person(77)
  const same = voiceCard(shows,actors)
  if (same?.id==="voice") expect(same.top[0].roles).toHaveLength(1)
  expect(voiceCard(shows,actors.slice(1))).toBeUndefined()
  expect(voiceCard(Array(301).fill(shows[0]),actors)).toBeUndefined()
})

test("manga credits only attributable chapters and volumes, with a partial flag", () => {
  const manga = [1,2,3].map(book)
  manga[1].startedAt = {year:2024}
  manga[2].completedAt = {}
  manga[2].status = "CURRENT"
  manga[2].progressVolumes = 3
  const settings = {...options,manga}
  const mixed = buildRecap("Demo",year,[entry(10)],[],settings)
  expect(mixed.cards.find(c=>c.id==="manga")).toMatchObject({
    total:3,chapters:146,partial:true,first:true,
  })
  expect(mixed.cards.find(c=>c.id==="manga")?.top.map(a=>a.episodesInYear)).toEqual([120,26,0])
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

test("keeps room for the four later cards by dropping haul, then dropped", () => {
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
  expect(get()).toHaveLength(14)
  expect(get()).toEqual(["opening","damage","manga","seasons","type","studios","digging","faves","gem","fight","notes","shelf","next","share"])
  entries[0].notes = null
  settings.manga = []
  expect(get()).toEqual(expect.arrayContaining(["haul","dropped"]))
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
  expect(buildRecap("Demo",year,entries,[],options).cards.find(c=>c.id==="studios")).toMatchObject({top:[{count:3}]})
})

test("fight counts scores from both lists, and equal scores put the latest finish first", () => {
  const entries = [1,2,3].map(entry), manga = [11,12].map(book)
  for (const e of [...entries,...manga]) {
    e.score = 90
    e.media.meanScore = 85
    e.completedAt = {year,month:1,day:2}
  }
  manga[0].media.meanScore = 40
  manga[1].completedAt = {year,month:12,day:1}
  const {cards} = buildRecap("Demo",year,entries,[],{...options,manga})
  expect(cards.find(c=>c.id==="fight")).toMatchObject({above:{id:11}})
  expect(cards.find(c=>c.id==="shelf")?.top[0].id).toBe(12)
})

test("chapter deltas ignore list edits and zero progress, and handle resets and completions", () => {
  const manga = [1,2,3,4,5,6].map(book)
  const d = {year,month:4,day:23}
  manga[0].startedAt = manga[0].completedAt = d
  manga[1] = {...manga[1],status:"CURRENT",progress:0,completedAt:{}}
  manga[2] = {...manga[2],status:"CURRENT",progress:100,completedAt:{},startedAt:{year:2025}}
  manga[3] = {...manga[3],status:"REPEATING",progress:4,startedAt:{},completedAt:{}}
  manga[4].startedAt = {year:2024}
  manga[5] = {...manga[5],status:"CURRENT",progress:0,startedAt:{},completedAt:{}}
  const mangaLog = ["91 - 92","110 - 112","118","8 - 9"].map((progress,i)=>({
    media:{id:i+3},createdAt:now/1000,status:i===1?"reread chapter":"read chapter",progress,
  }))
  const {cards} = buildRecap("Demo",year,[entry(10)],[],{...options,manga,mangaLog})
  const card = cards.find(c=>c.id==="manga")!
  expect(card).toMatchObject({total:4,chapters:18,partial:false})
  expect(card.top.map(a=>[a.id,a.episodesInYear])).toEqual([[3,10],[4,3],[5,3],[6,2]])
  expect(card.top.every(a=>a.kind==="manga" && a.released===null)).toBe(true)
})

test("studios break count ties by score, hide singletons and deduplicate covers", () => {
  const entries = Array.from({length:15},(_,i)=>entry(i+1))
  entries.forEach((e,i)=>{
    const name = i<7?"A":i<10?"B":i<13?"C":"D"
    e.media.studios = {nodes:[{name,isAnimationStudio:true}]}
    e.media.title = {english:i<7?String(i):name}
    e.score = name==="C"?90:name==="D"?100:70
  })
  const get = (list:Entry[])=>buildRecap("Demo",year,list,[],options).cards.find(c=>c.id==="studios")
  const card = get(entries)!
  expect(card.top.map(s=>[s.name,s.shows.length])).toEqual([["A",6],["C",1],["B",1],["D",1]])
  expect(card.best).toBe("C")
  expect(get(entries.slice(0,-1))?.top).toHaveLength(3)
  expect(get(entries.slice(-2))).toBeUndefined()
})

test("manga read whole in a year keeps its chapters when it is being reread", () => {
  const e = {...book(1),status:"REPEATING",progress:10,startedAt:{year:2025,month:2,day:1},completedAt:{year:2025,month:3,day:1}}
  const log = [{media:{id:1},progress:null,createdAt:Date.UTC(2025,2,1)/1000,status:"completed"}]
  const {cards} = buildRecap("Demo",2025,[],[],{...options,manga:[e],mangaLog:log})
  expect(cards.find(c=>c.id==="damage")).toMatchObject({total:1,episodes:120})
})

test("the completed entry left by a list edit counts nothing, but logged episodes do", () => {
  const sameDay = {year,month:4,day:5}, createdAt = Date.UTC(year,3,5,12)/1000
  const e = {...entry(1),startedAt:sameDay,completedAt:sameDay,progress:80}
  e.media = {...e.media,episodes:80,duration:24}
  const get = (log: Parameters<typeof buildRecap>[3]) =>
    buildRecap("Demo",year,[e,entry(2)],log,options).cards.find(c=>c.id==="damage")
  const done = {media:{id:1},progress:null,createdAt,status:"completed"}
  expect(get([done])).toMatchObject({total:1,episodes:26})
  expect(get([done,{media:{id:1},progress:"1 - 5",createdAt:createdAt-86400*9,status:"watched episode"}]))
    .toMatchObject({total:2,episodes:31})
})

test("to be continued counts anime and manga together", () => {
  const going = (e: Entry) => ({...e,status:"CURRENT",completedAt:{},progress:5})
  const {cards} = buildRecap("Demo",year,[1,2,3,4,5].map(i=>going(entry(i))),[],{...options,manga:[11,12].map(i=>going(book(i)))})
  expect(cards.find(c=>c.id==="next")).toMatchObject({total:7})
})

test("without notes or scores, the cards about them stay away", () => {
  const ids = (patch: Partial<Entry>) => buildRecap("Demo",year,[1,2,3,4,5,6,7].map(i=>({...entry(i),...patch})),[],
    {...options,manga:[11,12].map(i=>({...book(i),...patch}))}).cards.map(c=>c.id)
  expect(ids({notes:"Loved it."})).toContain("notes")
  for (const notes of [null,"","  \n","#rewatch"]) expect(ids({notes})).not.toContain("notes")
  const unscored = ids({score:0,notes:null})
  for (const id of ["notes","fight","shelf","gem"]) expect(unscored).not.toContain(id)
  expect(unscored).toEqual(expect.arrayContaining(["damage","type","share"]))
})

test("rereading today leaves the first read of a past year alone", () => {
  const e = {...book(1),status:"REPEATING",progress:3,startedAt:{year:2023},completedAt:{year:2025,month:6,day:1}}
  const at = (day:number) => Date.UTC(2025,4,day)/1000
  const log = [["111",1],["119",9],[null,31]].map(([progress,day]) =>
    ({media:{id:1},progress:progress as string|null,createdAt:at(day as number),status:progress ? "read chapter" : "completed"}))
  const {cards} = buildRecap("Demo",2025,[],[],{...options,manga:[e],mangaLog:log})
  expect(cards.find(c=>c.id==="damage")).toMatchObject({episodes:10})
})

test("an unscored mix of one anime and many manga still fills the share image", () => {
  const plain = (e: Entry) => ({...e,score:0})
  const {cards} = buildRecap("Demo",year,[plain(entry(1))],[],{...options,manga:[11,12,13,14,15,16].map(i=>plain(book(i)))})
  expect(cards.find(c=>c.id==="share")!.summary.top).toHaveLength(3)
})

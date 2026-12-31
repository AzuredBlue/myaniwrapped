import { expect, test } from "vitest"
import media from "../src/lib/demo-media.json"
import { buildRecap, needsHistory, realNote, type Activity, type Entry } from "../src/lib/stats"
import type { Card } from "../src/lib/types"

const year = 2026
const now = Date.UTC(year, 11, 25)
const day = Date.UTC(year, 3, 5, 10) / 1000
function entry(id: number, patch: Partial<Entry> = {}): Entry {
  return {
    updatedAt: day, status: "COMPLETED", score: 0, progress: 26, notes: null,
    startedAt: {year}, completedAt: {year}, media: {...media[0], id, isAdult: false}, ...patch,
  }
}
function activity(id: number, progress: string | null, createdAt = day): Activity {
  return {media: {id}, progress, createdAt, status: progress ? "watched episode" : "completed"}
}
function result(entries: Entry[], activities: Activity[] = [], timeZone = "UTC", complete = true) {
  const recap = buildRecap("Mika", year, entries, activities, { now, timeZone, complete })
  return <T extends Card["id"]>(id: T) => recap.cards.find(c => c.id === id) as Extract<Card,{id:T}> | undefined
}

test("old single anime, year-only dates and repeated custom list entries", () => {
  const anime = entry(1)
  const get = result([anime, anime])
  expect(get("damage")).toMatchObject({total:1, episodes:26, hours:10, outcomes:{finished:1}})
  expect(get("seasons")).toBeUndefined()
  expect(get("share")?.summary.top).toEqual([])
})

test("all statuses except planning and all formats except music", () => {
  const shows = ["ONA","OVA","SPECIAL","MOVIE","TV","TV_SHORT","MUSIC","TV"].map((format,i) => {
    const e = entry(i, {status:["CURRENT","PAUSED","DROPPED","REPEATING","CURRENT","CURRENT","CURRENT","PLANNING"][i], completedAt:{}, progress:2})
    e.media.format = format
    return e
  })
  const get = result(shows)
  expect(get("damage")).toMatchObject({total:6, episodes:12, outcomes:{watching:4,paused:1,dropped:1,finished:0}})
  expect(get("damage")?.formats).toHaveLength(5)
  expect(get("dropped")?.shows[0].progress).toBe(2)
  for (const id of ["fight","shelf","gem"] as const) expect(get(id)).toBeUndefined()
})

test("null episode and duration data, undated entries and later completion", () => {
  const missing = entry(1)
  missing.media.episodes = null
  const duration = entry(2)
  duration.media.duration = null
  const get = result([missing,duration,entry(3,{startedAt:{},completedAt:{}}),entry(4,{completedAt:{year:2027}})])
  expect(get("opening")?.undated).toBe(1)
  expect(get("damage")).toMatchObject({episodes:26,hours:0,total:3,outcomes:{watching:1}})
})

test("a sliding import window requires twenty distinct shows, preserving list dates", () => {
  const entries = Array.from({length:20},(_,i) => entry(i, {startedAt:{},completedAt:{}}))
  const logs = entries.map((_,i) => activity(i,null,day + 3000 + i*100))
  expect(result(entries,logs)("damage")).toBeUndefined()
  expect(result(entries,[...logs.slice(0,19),logs[0]])("damage")?.total).toBe(19)
  entries[0] = entry(0)
  expect(result(entries, logs)("damage")).toMatchObject({total:1,episodes:26})
})

test("overlapping ranges on a real binge day count once and local dates cross UTC midnight", () => {
  const e = entry(1,{startedAt:{},completedAt:{},status:"CURRENT"})
  const t = Date.UTC(2026,0,2,1) / 1000
  const logs = [activity(1,"2 - 11",t),activity(1,"9 - 15",t-7200)]
  const get = result([e],logs,"America/New_York")
  expect(get("damage")?.episodes).toEqual(14)
  expect(get("binge")).toMatchObject({date:"2026-01-01",episodes:14})
  expect(result([e],logs,"UTC",false)("binge")).toBeUndefined()
  expect(result([e],[activity(1,"1 - 8",t-86400)],"America/New_York")("opening")).toBeUndefined()
})

test("a completion adds the final episode only if justified, never a full season on one day", () => {
  const e = entry(1,{startedAt:{year:2025}})
  expect(result([e],[activity(1,"21 - 25"), activity(1,null,day+1)])("damage")?.episodes).toBe(6)
  expect(result([e],[activity(1,"21 - 24"), activity(1,null,day+1)])("damage")?.episodes).toBe(4)
  expect(result([entry(1)],[activity(1,null)])("binge")).toBeUndefined()
})

test("ties for busiest season, no invented dates, shelf tie broken by finish", () => {
  const get = result([1,1,7,9,undefined].map((month,i) => entry(i, {score:90,completedAt:{year,month}})))
  expect(get("seasons")).toMatchObject({best:null,bestMonth:{month:1,count:2}})
  expect(get("shelf")?.top[0].id).toBe(3)
})

test.each(["123","10/02/2025","https://example.com/abc","...!!","ep. 4","S2E4","#anime #ok","ha ha ha","wordword","第4話"])("discard marker %s", note => {
  expect(realNote(note)).toBe(false)
})
test("20 titles completed on one day are an import and stay out of the year", () => {
  const today = {year, month:12, day:30}
  const imported = (n: number) => Array.from({length:n}, (_,i) => entry(i + 10, {startedAt:today, completedAt:today}))
  const get = result([entry(1), ...imported(20)])
  expect(get("damage")?.total).toBe(1)
  expect(get("opening")).toMatchObject({undated:20})
  expect(result([entry(1), ...imported(19)])("damage")?.total).toBe(20)
})

test("dub markers and impossible days are left out", () => {
  expect(realNote("(J)")).toBe(false)
  expect(realNote("meh")).toBe(true)
  const shows = [1,2].map(id => {
    const e = entry(id)
    Object.assign(e.media, {duration:24, episodes:60})
    return e
  })
  const get = result(shows, [activity(1,"1 - 41"), activity(2,"1 - 7",day + 86400)])
  expect(get("binge")?.episodes).toBe(7)
})

test("short Japanese sentences and score-neutral notes", () => {
  const get = result([entry(1,{notes:"泣いた。"}),entry(2,{notes:"最高！"})])
  expect(get("notes")?.notes.map(n => n.side)).toEqual(["rest","rest"])
})
test("adult titles count and cannot escape through a card or summary", () => {
  const e = entry(1,{notes:"private-note",score:100,completedAt:{year,month:3}})
  Object.assign(e.media,{isAdult:true,title:{english:"private-title"},coverImage:{extraLarge:"private-url"},bannerImage:"private-banner"})
  const recap = buildRecap("Mika",year,[e,...[2,3,4,5].map(i=>entry(i,{completedAt:{year,month:i}}))],[activity(1,"1 - 10")],{now,timeZone:"UTC",complete:true})
  expect(JSON.stringify(recap)).not.toContain("private-")
  expect(recap.years[0].count).toBe(5)
})

test("median, studio threshold, gem, single-sided fight and notes are score-based", () => {
  const entries = [90,85,80,75,70,0].map((score,i) => {
    const e = entry(i,{score,notes:"An actual sentence."})
    e.media.meanScore = i ? score || 70 : 80
    e.media.popularity = [60000,10000,5000,1000,2000,1][i]
    return e
  })
  const get = result(entries)
  expect(get("studios")?.most).toMatchObject({name:"Sunrise",count:6})
  expect(get("gem")?.anime.id).toBe(2)
  expect(get("fight")).toMatchObject({above:{id:0},below:null})
  expect(get("notes")?.notes.map(n=>n.side)).toEqual(["better","better","rest","worse","worse","rest"])
  expect(get("digging")).toMatchObject({older:6,newer:0})
})

test("future activity prevents using current progress for an earlier year", () => {
  const e = entry(1,{status:"CURRENT",startedAt:{year},completedAt:{}})
  const get = result([e],[activity(1,"20 - 26",Date.UTC(2027,5,1)/1000)])
  expect(get("opening")?.covers[0]).toMatchObject({episodesInYear:0,measured:false})
})

test("a year-only finish does not supply a month, but an actual dated finish can", () => {
  const e = entry(1)
  expect(result([e])("opening")?.covers[0].finishedMonth).toBeNull()
  expect(result([e],[activity(1,null)])("opening")?.covers[0].finishedMonth).toBe(4)
})

test("rewatched ranges count even without list dates, regardless of lifetime repeats", () => {
  const e = {...entry(1,{startedAt:{},completedAt:{}}), repeat:42}
  const a = {...activity(1,"2 - 11"),status:"rewatched episode"}
  expect(result([e],[a])("damage")).toMatchObject({total:1,episodes:10})
})

test("covers prioritize score then episodes, next prioritizes episodes and adult-only genres stay private", () => {
  const entries = [1,5,7,9,10].map((progress,i)=>entry(i,{completedAt:{},status:"CURRENT",progress,score:i===0?100:70}))
  entries[4].media.isAdult = true
  entries[4].media.genres = ["Private"]
  const get = result(entries)
  expect(get("opening")?.covers.map(a=>a.id)).toEqual([0,3,2,1])
  expect(get("next")?.shows.map(a=>a.id)).toEqual([3,2,1])
  expect(get("type")?.genres.map(g=>g.name)).not.toContain("Private")
  expect(result([entries[4]])("share")?.summary.genre).toBeNull()
})

test("an adult title is never the oldest anime or the binge title", () => {
  const adult = entry(1)
  Object.assign(adult.media,{isAdult:true,startDate:{year:1970},seasonYear:1970})
  const get = result([adult,...[2,3,4,5].map(i=>entry(i))],[activity(1,"1 - 12"),activity(2,"1 - 3")])
  expect(get("digging")?.oldest.id).not.toBe(1)
  expect(get("binge")).toMatchObject({episodes:15,top:{anime:{id:2},episodes:3}})
})

test("dates settle most entries without the activity log", () => {
  const start = Date.UTC(year,0,1)/1000, end = Date.UTC(year+1,0,1)/1000
  const asks = (patch: Partial<Entry>, episodes = 26) => {
    const e = entry(1,patch)
    return needsHistory({...e,media:{...e.media,episodes}},year,start,end)
  }
  const watching = {status:"CURRENT",completedAt:{}}
  expect(asks({})).toBe(false)
  expect(asks({startedAt:{}})).toBe(false)
  expect(asks(watching)).toBe(false)
  expect(asks({startedAt:{year:2025}},1)).toBe(false)
  expect(asks({startedAt:{year:2025},completedAt:{year:2025},updatedAt:start-1})).toBe(false)
  expect(asks({startedAt:{year:2025}})).toBe(true)
  expect(asks({...watching,startedAt:{}})).toBe(true)
  expect(asks({...watching,startedAt:{year:2025}})).toBe(true)
  expect(asks({...watching,updatedAt:end})).toBe(true)
  expect(asks({status:"REPEATING"})).toBe(true)
})

test("unknown episode counts are flagged instead of shown as exact", () => {
  expect(result([entry(1)])("damage")?.partial).toBe(false)
  expect(result([entry(1),entry(2,{startedAt:{year:2025}})])("damage")).toMatchObject({partial:true,episodes:26})
})

test("a show finished later is still in progress at the end of an earlier year", () => {
  const e = entry(1,{startedAt:{year},completedAt:{year:2027},updatedAt:Date.UTC(2027,1,1)/1000})
  expect(result([e],[activity(1,"1 - 4")])("next")?.shows[0]).toMatchObject({progress:4,totalEpisodes:26})
})

test("a title finished later without a log is still going, with no invented progress", () => {
  const e = entry(1,{startedAt:{year},completedAt:{year:2027},updatedAt:Date.UTC(2027,1,1)/1000})
  expect(result([e])("next")?.shows[0].progress).toBeNull()
  // Finished without any finish date says nothing about when.
  expect(result([{...e,completedAt:{}}])("next")).toBeUndefined()
})

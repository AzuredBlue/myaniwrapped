import { expect, test } from "vitest"
import media from "../src/lib/demo-media.json"
import { buildRecap, needsHistory, planningCards, realNote, type Activity, type Entry } from "../src/lib/stats"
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
  expect(get("share")?.summary.top).toHaveLength(1)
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
  expect(get("opening")?.undated).toBe(0)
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
  const optedIn = buildRecap("Mika",year,[e],[],{now,timeZone:"UTC",complete:true,includeNSFW:true})
  expect(JSON.stringify(optedIn)).toContain("private-title")
  expect(JSON.stringify(optedIn)).toContain("private-url")
})

test("median, studio threshold, gem, single-sided fight and notes are score-based", () => {
  const entries = [90,85,80,75,70,0].map((score,i) => {
    const e = entry(i,{score,notes:"An actual sentence."})
    e.media.meanScore = i ? score || 70 : 80
    e.media.popularity = [60000,10000,5000,1000,2000,1][i]
    return e
  })
  const get = result(entries)
  expect(get("studios")?.top[0]).toMatchObject({name:"Sunrise",count:6})
  expect(get("gem")?.anime.id).toBe(2)
  expect(get("fight")).toMatchObject({above:{id:0},below:null})
  expect(get("notes")?.notes.map(n=>n.side)).toEqual(["better","mid","rest","better"])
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
  expect(get("next")?.shows.map(a=>a.id)).toEqual([3,2,1,0])
  expect(get("type")?.genres.map(g=>g.name)).not.toContain("Private")
  expect(result([entries[4]])("share")?.summary.genre).toBeNull()
})

test("an adult title is never the oldest anime or the binge title", () => {
  const adult = entry(1)
  Object.assign(adult.media,{isAdult:true,startDate:{year:1970},seasonYear:1970})
  const get = result([adult,...[2,3,4,5].map(i=>entry(i))],[activity(1,"1 - 12"),activity(2,"1 - 3")])
  expect(get("digging")?.shows[0].id).not.toBe(1)
  expect(get("binge")).toMatchObject({episodes:15,shows:[{anime:{id:2},episodes:3}]})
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

test("over sixteen hours in one day clears both dates but keeps logged episodes", () => {
  const d = { year, month:4, day:5 }
  const e = entry(1,{startedAt:d,completedAt:d})
  Object.assign(e.media,{duration:24,episodes:40})
  expect(result([e])("damage")?.episodes).toBe(40)
  e.media.episodes = 41
  expect(result([e])("damage")).toBeUndefined()
  expect(result([e],[activity(1,"4 - 6")])("damage")).toMatchObject({episodes:3,outcomes:{watching:1}})
})

test("empty entries stay out of years and undated counts, real progress in the log counts", () => {
  const zero = entry(1,{progress:0,status:"CURRENT",completedAt:{}})
  const missing = Array.from({length:5},(_,i)=>entry(i+10,{startedAt:{},completedAt:{}}))
  const list = [zero,entry(2),...missing,entry(3,{startedAt:{},completedAt:{},updatedAt:1})]
  const recap = buildRecap("Demo",year,list,[],{now,timeZone:"UTC",complete:false})
  expect(recap.years).toEqual([{year,count:1}])
  expect(recap.cards.slice(0,2)).toMatchObject([{undated:5},{undated:5,total:1}])
  expect(result(list,[activity(1,"1 - 4"),activity(10,"1")])("damage")).toMatchObject({total:3,undated:0})
})

test("release information and hidden ids are set on season entries", () => {
  const shows = [1,2,3,4].map(id=>entry(id,{completedAt:{year,month:1}}))
  shows[1].media.isAdult = true
  Object.assign(shows[0].media,{status:"RELEASING",nextAiringEpisode:{episode:17}})
  const winter = result(shows)("seasons")!.seasons.winter
  expect(winter[0]).toMatchObject({kind:"anime",released:16,releasing:true})
  expect(winter[1]).toMatchObject({id:0,released:null,releasing:false})
})

test("waiting uses exact local dates and the longest gap of titles that were already out", () => {
  const shows = [0,30,31,500,60].map((days,i) => {
    const e = entry(i+1,{startedAt:{year,month:4,day:i===3?undefined:5},createdAt:days?day-days*86400:0})
    e.media.startDate = {year,month:i===4?3:1,day:1}
    return e
  })
  expect(result(shows)("digging")).toMatchObject({older:0,shows:[],waited:{anime:{id:3},days:31,since:"2026-03-05"}})
  expect(result(shows.slice(0,2))("digging")?.waited?.days).toBe(30)
  expect(result([shows[0],shows[3],shows[4]])("digging")).toBeUndefined()
  shows[2].media.startDate = {year}
  expect(result(shows)("digging")?.waited?.days).toBe(30)
})

test("binge orders distinct shows and adds their running times", () => {
  const shows = [1,2].map(i=>entry(i))
  shows[0].media.duration = 20
  shows[1].media.duration = 10
  expect(result(shows,[activity(1,"1 - 3"),activity(2,"1 - 6")])("binge")).toMatchObject({
    minutes:120,episodes:9,shows:[{anime:{id:2},episodes:6},{anime:{id:1},episodes:3}],
  })
})

test("notes with a median of 80 include middling scores, unscored and both extremes", () => {
  const list = [63,70,55,75,80,80,80,90,90,90,90,0].map((score,i) =>
    entry(i,{score,notes:[0,1,2,3,7,11].includes(i)?"A real note":null}))
  const notes = result(list)("notes")!.notes
  expect(notes).toHaveLength(6)
  expect(Object.fromEntries(notes.map(n=>[n.anime.score,n.side]))).toEqual({
    63:"mid",70:"mid",55:"worse",75:"better",90:"better",null:"rest",
  })
})

test("shelf keeps close unequal pairs stable, reserves scarce opponents and caps ties", () => {
  const get = (scores:number[]) => result(scores.map((score,i)=>entry(i+1,{score})))("shelf")!
  const scores = [100,99,98,98,98,97]
  const {duels} = get(scores)
  expect(duels).toEqual(get(scores).duels)
  expect(new Set(duels.flat().map(a=>a.id)).size).toBe(6)
  expect(new Set(duels.map(([a,b])=>Math.sign(a.score!-b.score!)))).toEqual(new Set([-1,1]))
  expect(duels.map(([a,b])=>Math.abs(a.score!-b.score!))).toEqual([1,1,2])
  expect(get(scores).tied).toEqual([])
  expect(get([100,90,89,79,78,68]).duels.map(([a,b])=>Math.abs(a.score!-b.score!))).toEqual([10,10,10])
  expect(get([90,90,90,90,89,88]).duels).toEqual([])
  expect(get(Array(15).fill(100)).tied).toHaveLength(12)
})

test("the next best follow the shelf, skip what it showed and stop at the usual score", () => {
  const get = (scores:number[]) => result(scores.map((score,i)=>entry(i+1,{score})))("close")
  const list = get([100,99,98,97,96,95,94,93,92,20,10])
  expect(list).toMatchObject({from:6})
  expect(list!.shows.map(a=>a.score)).toEqual([95,94,93,92])
  // Seven share the top score, so the shelf shows all of them.
  expect(get([...Array(7).fill(90),88,87,86,10])).toMatchObject({from:8,shows:[{score:88},{score:87},{score:86}]})
  expect(get(Array.from({length:40},(_,i)=>100-i))!.shows).toHaveLength(10)
  expect(get([100,90,80,70,60,50,40])).toBeUndefined()
})

test("later ignores a start date alone, filters hidden, logged and completed titles, and needs three", () => {
  const planned = [1,2,3,4,5,6,7].map(i=>entry(i,{status:"CURRENT",createdAt:day,progress:0,completedAt:{}}))
  planned[3].media.isAdult = true
  planned[4].completedAt = {year}
  planned[5].createdAt = 1
  const get = () => planningCards([...planned,planned[0]],[activity(7,"1")],year,now,"UTC",false)
  expect(get()).toMatchObject([{id:"later",total:3,more:false}])
  planned[0].progress = 1
  expect(get()).toEqual([])
})

test("upcoming requires the local current year and a next-year date, month-only and year-only last", () => {
  const planned = [{year:2027},{year:2027,month:3},{year:2027,month:3,day:5},{year:2028},{}].map((startDate,i)=>{
    const e = entry(i+1,{status:"PLANNING",createdAt:1,progress:0,completedAt:{}})
    Object.assign(e.media,{status:"NOT_YET_RELEASED",startDate})
    return e
  })
  const midnight = Date.UTC(2027,0,1)
  expect(planningCards(planned,[],year,midnight,"Europe/Madrid",false)).toEqual([])
  expect(planningCards(planned,[],year,midnight,"America/New_York",false)).toMatchObject([
    {id:"upcoming",year:2027,total:3,shows:[{month:3,day:5},{month:3,day:null},{month:null,day:null}]},
  ])
})

test("the most watched on the image is the better scored of a tie", () => {
  const shows = [90,89,88,50,70,60].map((score,i) => entry(i+1,{score,progress:12}))
  for (const [i,e] of shows.entries()) e.media = {...e.media,episodes:12,title:{english:"Show " + (i+1)}}
  expect(result(shows)("share")?.summary.most?.map(m => m.title)).toEqual(["Show 5","Show 6"])
})

test("without ratings, a tie for the most watched goes to the better average", () => {
  const shows = [70,70,70,61,78,null].map((meanScore,i) => {
    const e = entry(i+1,{score:0,progress:i < 3 ? 13 : 12})
    return {...e,media:{...e.media,episodes:e.progress,meanScore,title:{english:"Show " + (i+1)}}}
  })
  expect(result(shows)("share")?.summary.most?.map(m => m.title)).toEqual(["Show 5","Show 4"])
})

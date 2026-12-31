import { afterEach, beforeEach, expect, test, vi } from "vitest"
let loadRecap: typeof import("../src/lib").loadRecap
import media from "../src/lib/demo-media.json"

beforeEach(async () => {
  vi.stubGlobal("sessionStorage", undefined)
  vi.resetModules()
  ;({loadRecap} = await import("../src/lib"))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const time = Date.UTC(2026, 8, 2) / 1000
const anime = {
  media: {...media[0], isAdult:false}, progress:10, status:"CURRENT", updatedAt:time,
  score:0, notes:null, completedAt:{}, startedAt:{},
}
const user = {id:123,name:"Demo"}
const json = (data: unknown) => Response.json({data}, {headers:{"X-RateLimit-Remaining":"28"}})

function animeOnly(send: (...args:any[])=>Promise<Response>) {
  vi.stubGlobal("fetch",(url:string, init:{body:string}) => {
    if (JSON.parse(init.body).variables.type === "MANGA" || init.body.includes("query Planning")) {
      return json({MediaListCollection:{user,lists:[],hasNextChunk:false}})
    }
    return send(url,init)
  })
}

test("only ambiguous entries hold up the story, and the rest waits for more()", async () => {
  const send = vi.fn(async (_url, {body}) => {
    const {variables:v,query} = JSON.parse(body)
    if (v.chunk) {
      const entries = v.chunk === 1 ? [anime] : [{...anime, media:{...anime.media,id:2},
        status:"COMPLETED",startedAt:{year:2026},completedAt:{year:2026}}]
      return json({MediaListCollection:{user,lists:[{entries}],hasNextChunk:v.chunk===1}})
    }
    if (query.includes("query Cast")) return json({Page:{media:[]}})
    const activities = v.page===1 ? [{media:{id:1},createdAt:time,status:"watched episode",progress:"5 - 10"},
      {media:{id:1},createdAt:time-86400*40,status:"dropped",progress:null}]
      : [{media:{id:1},createdAt:time,status:"watched episode",progress:"1 - 4"}]
    return json({Page:{pageInfo:{hasNextPage:v.page===1},activities}})
  })
  animeOnly(send)
  const recap = await loadRecap("Demo",2026)
  // Two list chunks and two history pages. No page is asked for past the end.
  expect(send).toHaveBeenCalledTimes(4)
  expect(JSON.parse(send.mock.calls[2][1].body).variables.ids).toEqual([1])
  expect(recap.cards.find(c=>c.id==="damage")).toMatchObject({total:2,episodes:36})
  expect(recap.cards.some(c=>c.id==="binge")).toBe(false)
  const onUpdate = vi.fn()
  await recap.more!(onUpdate)
  // Two shows cannot share a voice actor three times, so the cast is not requested.
  expect(send).toHaveBeenCalledTimes(6)
  expect(JSON.parse(send.mock.calls[4][1].body).variables.ids).toEqual([1,2])
  expect(onUpdate.mock.calls[0][0].cards).toEqual([...recap.cards.slice(0,3),expect.objectContaining({id:"binge",episodes:10}),...recap.cards.slice(3)])
  await (await loadRecap("DEMO",2026)).more!(onUpdate)
  expect(send).toHaveBeenCalledTimes(6)
})

test("private, offline and empty years are distinguished", async () => {
  const send = vi.fn().mockResolvedValueOnce(new Response("", {status:404}))
    .mockRejectedValueOnce(new Error("network"))
    .mockResolvedValueOnce(json({MediaListCollection:{user,hasNextChunk:false,lists:[{entries:[
      {...anime,startedAt:{year:2021},updatedAt:1},
    ]}]}}))
  animeOnly(send)
  await expect(loadRecap("private",2026)).rejects.toMatchObject({error:{kind:"not-found"}})
  await expect(loadRecap("offline",2026)).rejects.toMatchObject({error:{kind:"offline"}})
  await expect(loadRecap("empty",2026)).rejects.toMatchObject({error:{kind:"empty-year",year:2026,years:[{year:2021,count:1}]}})
})

test.each([["evenly spread",8,86400*3],["too dense to ever fit",1,3600]])("a %s log stops after %i pages without a binge", async (_name,pages,gap) => {
  const finish = {...anime,startedAt:{year:2026},completedAt:{year:2026},status:"COMPLETED"}
  const send = vi.fn(async (_url,{body}) => {
    const {variables:v} = JSON.parse(body)
    if (v.chunk) return json({MediaListCollection:{user:{...user,id:555},hasNextChunk:false,lists:[{entries:[finish]}]}})
    const activities = [0,gap*20].map(ago => ({media:{id:1},createdAt:time-ago,status:"watched episode",progress:"1"}))
    return json({Page:{activities,pageInfo:{hasNextPage:true}}})
  })
  animeOnly(send)
  const recap = await loadRecap("Large",2026)
  expect(send).toHaveBeenCalledTimes(1)
  const onUpdate = vi.fn()
  await recap.more!(onUpdate)
  expect(send).toHaveBeenCalledTimes(1+Number(pages))
  expect(onUpdate).not.toHaveBeenCalled()
})

test("the oldest timestamp across lists stops pagination and cached chunks work for another year", async () => {
  const recent = {...anime,startedAt:{year:2026},completedAt:{year:2026},status:"COMPLETED"}
  const old = {...recent,media:{...recent.media,id:3},updatedAt:1,startedAt:{year:2020},completedAt:{year:2020}}
  const send = vi.fn(async (_url,{body}) => {
    const {variables} = JSON.parse(body)
    if (variables.chunk) return json({MediaListCollection:{user:{...user,id:888},hasNextChunk:true,
      lists:[{entries:[recent]},{entries:[old,recent]}]}})
    return json({Page:{activities:[],pageInfo:{hasNextPage:false,lastPage:1}}})
  })
  animeOnly(send)
  const recap = await loadRecap("Chunks",2026)
  expect(recap.cards.find(c=>c.id==="damage")?.total).toBe(1)
  expect(send).toHaveBeenCalledTimes(1)
  await loadRecap("Chunks",2020)
  expect(send.mock.calls.filter(call => JSON.parse(call[1].body).variables.chunk)).toHaveLength(1)
})

test("a short first pass is corrected from the complete log", async () => {
  const shows = [1,2].map(id => ({...anime,media:{...anime.media,id}}))
  const send = vi.fn(async (_url,{body}) => {
    const {variables:v} = JSON.parse(body)
    if (v.chunk) return json({MediaListCollection:{user:{...user,id:901},hasNextChunk:false,lists:[{entries:shows}]}})
    const activities = [0,86400*19].map(ago => ({media:{id:v.page===5?2:1},createdAt:time-v.page*86400*20-ago,
      status:"watched episode",progress:v.page===5?"1 - 9":String(v.page)}))
    return json({Page:{pageInfo:{hasNextPage:v.page<5},activities}})
  })
  animeOnly(send)
  const recap = await loadRecap("Corrected",2026)
  expect(recap.cards.find(c=>c.id==="damage")).toMatchObject({total:1,episodes:3})
  const onUpdate = vi.fn()
  await recap.more!(onUpdate)
  const {cards} = onUpdate.mock.calls[0][0]
  expect(cards.find((c:any)=>c.id==="damage")).toMatchObject({total:2,episodes:13})
  expect(cards).toContainEqual(expect.objectContaining({id:"binge",episodes:9}))
})

test("foreground stops at three newest pages and keeps list-based episode estimates", async () => {
  const entries = [
    {...anime,startedAt:{year:2025},completedAt:{year:2026},status:"COMPLETED"},
    {...anime,media:{...anime.media,id:2},startedAt:{year:2026}},
    {...anime,media:{...anime.media,id:3}},
  ]
  const send = vi.fn(async (_url,{body}) => {
    const {variables:v} = JSON.parse(body)
    if (v.chunk) return json({MediaListCollection:{user:{...user,id:902},hasNextChunk:false,lists:[{entries}]}})
    const activities = [{media:{id:v.page===3?3:1},createdAt:time,status:"watched episode",progress:"2 - 4"}]
    return json({Page:{pageInfo:{lastPage:6,hasNextPage:v.page<6},activities}})
  })
  animeOnly(send)
  const onProgress = vi.fn()
  const recap = await loadRecap("Truncated",2026,{onProgress})
  expect(send).toHaveBeenCalledTimes(4)
  const query = JSON.parse(send.mock.calls[1][1].body).query
  expect(query).toContain("ID_DESC")
  expect(query).not.toContain("lastPage")
  expect(recap.cards.find(c=>c.id==="damage")).toMatchObject({total:3,episodes:16})
  expect(onProgress).toHaveBeenLastCalledWith({step:"history",entries:2})
})

test.each([["API switched off","offline"],["This user is private","not-found"]])("403 for %s", async (message,kind) => {
  vi.stubGlobal("fetch",async () => Response.json({errors:[{message}]},{status:403}))
  await expect(loadRecap(message,2026)).rejects.toMatchObject({error:{kind}})
})

function collection(entries:unknown[]) {
  return json({MediaListCollection:{user,lists:[{entries}],hasNextChunk:false}})
}
const finished = {...anime,status:"COMPLETED",startedAt:{year:2026},completedAt:{year:2026}}
const book = {...finished,media:{...finished.media,format:"NOVEL",chapters:45,volumes:4}}

test.each(["anime","manga","neither","failed-manga"])("two list requests for %s", async mode => {
  const send = vi.fn(async (_url,{body}) => {
    const {variables,query} = JSON.parse(body)
    expect(query).not.toContain("tags")
    // Favourites hold up to 625 ids, so only one request asks for them.
    expect(variables.favourites).toBe(variables.type==="ANIME")
    if (variables.type==="MANGA") {
      if (mode==="failed-manga") throw new Error("offline")
      return collection(mode==="manga"?[book]:[])
    }
    return collection(mode==="anime" || mode==="failed-manga"?[finished]:[])
  })
  vi.stubGlobal("fetch",send)
  const pending = loadRecap("Kinds",2026)
  if (mode==="neither") await expect(pending).rejects.toMatchObject({error:{kind:"empty-year"}})
  else {
    const recap = await pending
    expect(recap.kind).toBe(mode==="manga"?"manga":"anime")
    if (mode==="manga") expect(recap.cards[1]).toMatchObject({episodes:45,volumes:4,hours:0})
  }
  expect(send).toHaveBeenCalledTimes(2)
})

test.each([4,201])("more() adds the voice actor and themes for %i shows", async count => {
  const entries = Array.from({length:count},(_,i) => ({
    ...finished,media:{...finished.media,id:i+1,isAdult:i===3 && count===4},
  }))
  const person = {id:5,name:{userPreferred:"Actor"},image:{large:"image"}}
  const send = vi.fn(async (_url,{body}) => {
    const {variables:v,query} = JSON.parse(body)
    if (query.includes("query Planning")) return collection([])
    if (v.type) return collection(v.type==="MANGA"?[]:entries)
    if (query.includes("query Cast")) {
      expect(query).toContain("tags")
      return json({Page:{media:v.ids.map((id:number)=>({id,characters:{edges:[
        {role:"MAIN",node:person,voiceActors:[person]},
      ]}}))}})
    }
    return json({Page:{pageInfo:{hasNextPage:false},activities:[
      {media:{id:1},createdAt:time,status:"watched episode",progress:"1 - 8"},
    ]}})
  })
  vi.stubGlobal("fetch",send)
  const recap = await loadRecap("Cast",2026)
  expect(send).toHaveBeenCalledTimes(2)
  const onUpdate = vi.fn()
  await recap.more!(onUpdate)
  const last = onUpdate.mock.calls.at(-1)![0].cards
  expect(last).toContainEqual(expect.objectContaining({id:"binge"}))
  expect(send).toHaveBeenCalledTimes(count===4?5:4)
  expect(last.some((c:any)=>c.id==="voice")).toBe(count===4)
  if (count===4) expect(send.mock.calls.map(c=>JSON.parse(c[1].body)).find(b=>b.query.includes("query Cast")).variables.ids).toEqual([1,2,3])
  expect(last.length).toBe(recap.cards.length+(count===4?2:1))
})


test("the cast is asked for with the titles a complete log adds", async () => {
  const shows = [1,2,3].map(id => ({...anime,media:{...anime.media,id}}))
  const person = {id:5,name:{userPreferred:"Actor"},image:{large:"image"}}
  const send = vi.fn(async (_url,{body}) => {
    const {variables:v,query} = JSON.parse(body)
    if (v.chunk) return json({MediaListCollection:{user:{...user,id:902},hasNextChunk:false,lists:[{entries:shows}]}})
    if (query.includes("query Cast")) return json({Page:{media:v.ids.map((id:number)=>({id,characters:{edges:[
      {role:"MAIN",node:person,voiceActors:[person]}]}}))}})
    const activities = [0,86400*19].map((ago,i) => ({media:{id:v.page===4?3:i+1},createdAt:time-v.page*86400*20-ago,
      status:"watched episode",progress:String(v.page)}))
    return json({Page:{pageInfo:{hasNextPage:v.page<4},activities}})
  })
  animeOnly(send)
  const recap = await loadRecap("Late cast",2026)
  const onUpdate = vi.fn()
  await recap.more!(onUpdate)
  expect(onUpdate.mock.calls.at(-1)![0].cards.find((c:any)=>c.id==="voice")).toMatchObject({top:[{shows:3}]})
})

test("manga history starts with older and undated titles, then only asks for unseen ids", async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026,11,30))
  const reading = [1,2,3,4,5].map(id=>({...book,media:{...book.media,id,chapters:null},
    status:"CURRENT",startedAt:id===4?{year:2026}:id===2?{}:{year:2025},completedAt:{},progress:id===4?0:30}))
  const calls: number[][] = []
  vi.stubGlobal("fetch",async (_url:string,{body}:{body:string})=>{
    const {variables:v,query} = JSON.parse(body)
    if (v.type) return collection(v.type==="MANGA"?reading:[])
    expect(query).toContain("MANGA_LIST")
    expect(query).toContain("sort: ID)")
    expect(v.page).toBe(1)
    calls.push(v.ids)
    const activities = [{media:{id:v.ids[0]},createdAt:time,status:"read chapter",progress:"20 - 24"}]
    return json({Page:{pageInfo:{hasNextPage:true},activities}})
  })
  const recap = await loadRecap("Demo",2026)
  expect(calls).toEqual([[1,2,3,5],[2,3,5],[3,5]])
  expect(recap.cards[1]).toMatchObject({total:3,episodes:33})
})

test("older recaps use both ends of a long manga log instead of today's progress", async () => {
  const e = {...book,startedAt:{year:2024},completedAt:{},status:"CURRENT",progress:45}
  const calls:string[] = []
  vi.stubGlobal("fetch",async (_url:string,{body}:{body:string})=>{
    const {variables:v,query} = JSON.parse(body)
    if (v.type) return collection(v.type==="MANGA"?[e]:[])
    const newest = query.includes("ID_DESC")
    calls.push(newest?"last":"first")
    const activities = [{media:{id:e.media.id},status:"read chapter",progress:newest?"31":"20 - 22",
      createdAt:Date.UTC(2025,newest?11:1,5)/1000}]
    return json({Page:{pageInfo:{hasNextPage:true},activities}})
  })
  const recap = await loadRecap("Demo",2025)
  expect(calls).toEqual(["first","last"])
  expect(recap.cards[1]).toMatchObject({episodes:12,partial:false})
  expect(recap.cards.find(c=>c.id==="next")?.shows[0].progress).toBe(31)
})

test.each([true,false])("one background planning lookup adds both cards on success (%s)", async ok => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026,11,30))
  const planned = (id:number) => ({...anime,media:{...anime.media,id,popularity:id},status:"PLANNING",createdAt:time,progress:0})
  const current = {...planned(2),status:"CURRENT",startedAt:{year:2026}}
  const future = {...planned(5),media:{...planned(5).media,status:"NOT_YET_RELEASED",startDate:{year:2027,month:3}}}
  const send = vi.fn(async (_url,{body}) => {
    const {variables:v,query} = JSON.parse(body)
    if (v.type) return collection(v.type==="ANIME"?[finished,current]:[])
    if (query.includes("query Planning")) {
      if (!ok) throw new Error("offline")
      return json({MediaListCollection:{hasNextChunk:true,lists:[{entries:[planned(3),future]},{entries:[planned(3),planned(4)]}]}})
    }
    return json({Page:{pageInfo:{hasNextPage:false},activities:[]}})
  })
  vi.stubGlobal("fetch",send)
  const recap = await loadRecap("Demo",2026)
  expect(send).toHaveBeenCalledTimes(2)
  const onUpdate = vi.fn()
  await recap.more!(onUpdate)
  expect(send.mock.calls.filter(c=>c[1].body.includes("query Planning"))).toHaveLength(1)
  if (!ok) return expect(onUpdate).not.toHaveBeenCalled()
  const {cards} = onUpdate.mock.calls.at(-1)![0]
  expect(cards.slice(-3)).toMatchObject([
    {id:"later",total:3,more:true,shows:[{id:4},{id:3},{id:2}]},
    {id:"upcoming",total:1,year:2027,shows:[{month:3,day:null}]},
    {id:"share"},
  ])
})

test("a failed manga page keeps the chapters already found", async () => {
  const reading = [1,2].map(id=>({...book,media:{...book.media,id,chapters:null},startedAt:{year:2024},completedAt:{},status:"CURRENT",progress:100}))
  let asked = 0
  vi.stubGlobal("fetch",async (_url:string,{body}:{body:string})=>{
    const {variables:v} = JSON.parse(body)
    if (v.type) return collection(v.type==="MANGA"?reading:[])
    if (asked++) throw new Error("offline")
    return json({Page:{pageInfo:{hasNextPage:true},activities:[{media:{id:1},createdAt:time,status:"read chapter",progress:"20 - 100"}]}})
  })
  const recap = await loadRecap("Demo",2026)
  expect(recap.cards[1]).toMatchObject({episodes:81,partial:true})
})

test.each([[150,true],[80,false]])("a reread of %i entries says at least only when its middle is missing", async (length,partial) => {
  const e = {...book,startedAt:{year:2020},completedAt:{year:2020},status:"REPEATING",progress:45,media:{...book.media,chapters:null}}
  const log = Array.from({length},(_,i)=>({media:{id:e.media.id},status:"reread chapter",progress:String(i+1),createdAt:Date.UTC(2025,1,1)/1000+i*3600}))
  vi.stubGlobal("fetch",async (_url:string,{body}:{body:string})=>{
    const {variables:v,query} = JSON.parse(body)
    if (v.type) return collection(v.type==="MANGA"?[e]:[])
    const activities = (query.includes("ID_DESC") ? [...log].reverse() : log).slice(0,50)
    return json({Page:{pageInfo:{hasNextPage:true},activities}})
  })
  const recap = await loadRecap("Demo",2025)
  expect(recap.cards[1]).toMatchObject({episodes:Math.min(length,100),partial})
})

test("the gap in one reread is not closed by the log of another title", async () => {
  const [a,b] = [1,2].map(id=>({...book,startedAt:{year:2020},completedAt:{year:2020},status:"REPEATING",progress:45,media:{...book.media,id,chapters:null}}))
  const log = Array.from({length:150},(_,i)=>({media:{id:1},status:"reread chapter",progress:String(i+1),createdAt:new Date(2025,0,1).getTime()/1000+i*3600}))
  log.push({media:{id:2},status:"reread chapter",progress:"1",createdAt:Date.UTC(2025,5,1)/1000})
  vi.stubGlobal("fetch",async (_url:string,{body}:{body:string})=>{
    const {variables:v,query} = JSON.parse(body)
    if (v.type) return collection(v.type==="MANGA"?[a,b]:[])
    const own = log.filter(x=>v.ids.includes(x.media.id))
    const activities = (query.includes("ID_DESC") ? own.reverse() : own).slice(0,50)
    return json({Page:{pageInfo:{hasNextPage:own.length>50},activities}})
  })
  const recap = await loadRecap("Demo",2025)
  expect(recap.cards[1]).toMatchObject({episodes:101,partial:true})
})

test("manga whose log cannot be read is an error, not an empty year", async () => {
  const reading = [{...book,media:{...book.media,chapters:null},startedAt:{year:2024},completedAt:{},status:"CURRENT",progress:9}]
  vi.stubGlobal("fetch",async (_url:string,{body}:{body:string})=>{
    const {variables:v} = JSON.parse(body)
    if (v.type) return collection(v.type==="MANGA"?reading:[])
    throw new Error("offline")
  })
  await expect(loadRecap("Demo",2026)).rejects.toMatchObject({error:{kind:"offline"}})
})

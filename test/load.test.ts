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
    if (JSON.parse(init.body).variables.type === "MANGA") {
      return json({MediaListCollection:{user,lists:[],hasNextChunk:false}})
    }
    return send(url,init)
  })
}

test("only ambiguous entries need history, background adds binge without changing other cards", async () => {
  vi.useFakeTimers()
  const send = vi.fn(async (_url, {body}) => {
    const {variables:v} = JSON.parse(body)
    if (v.chunk) {
      const entries = v.chunk === 1 ? [anime] : [{...anime, media:{...anime.media,id:2},
        status:"COMPLETED",startedAt:{year:2026},completedAt:{year:2026}}]
      return json({MediaListCollection:{user,lists:[{entries}],hasNextChunk:v.chunk===1}})
    }
    const activities = [{media:{id:1},createdAt:time,status:"watched episode",progress:v.page===1?"1 - 4":"5 - 10"}]
    return json({Page:{pageInfo:{lastPage:2,hasNextPage:v.page===1},activities}})
  })
  animeOnly(send)
  const onUpdate = vi.fn()
  const recap = await loadRecap("Demo",2026,{onUpdate})
  expect(send).toHaveBeenCalledTimes(5)
  expect(JSON.parse(send.mock.calls[2][1].body).variables.ids).toEqual([1])
  expect(recap.cards.find(c=>c.id==="damage")).toMatchObject({total:2,episodes:36})
  expect(recap.cards.some(c=>c.id==="binge")).toBe(false)
  expect(onUpdate).not.toHaveBeenCalled()
  await vi.runAllTimersAsync()
  expect(send).toHaveBeenCalledTimes(9)
  expect(onUpdate.mock.calls[0][0].cards).toEqual([...recap.cards.slice(0,2),expect.objectContaining({id:"binge",episodes:10}),...recap.cards.slice(2)])
  await loadRecap("DEMO",2026,{})
  expect(send).toHaveBeenCalledTimes(9)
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

test("incomplete full history is skipped before requesting excessive pages", async () => {
  vi.useFakeTimers()
  const send = vi.fn().mockResolvedValueOnce(json({MediaListCollection:{user:{...user,id:555},hasNextChunk:false,lists:[{entries:[
    {...anime,startedAt:{year:2026},completedAt:{year:2026},status:"COMPLETED"},
  ]}]}})).mockImplementation(async () => json({Page:{activities:[],pageInfo:{hasNextPage:true,lastPage:14}}}))
  animeOnly(send)
  const onUpdate = vi.fn()
  await loadRecap("Large",2026,{onUpdate})
  await vi.runAllTimersAsync()
  expect(send).toHaveBeenCalledTimes(13)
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

test("placeholder lastPage cannot hide a complete background binge", async () => {
  vi.useFakeTimers()
  const send = vi.fn(async (_url,{body}) => {
    const {variables:v} = JSON.parse(body)
    if (v.chunk) return json({MediaListCollection:{user:{...user,id:901},hasNextChunk:false,lists:[{entries:[
      {...anime,startedAt:{year:2026},completedAt:{year:2026},status:"COMPLETED"},
    ]}]}})
    const activities = v.page === 2 ? [{media:{id:1},createdAt:time,status:"watched episode",progress:"1 - 8"}] : []
    return json({Page:{pageInfo:{lastPage:100,total:5000,hasNextPage:v.page<2},activities}})
  })
  animeOnly(send)
  const onUpdate = vi.fn()
  await loadRecap("Placeholder",2026,{onUpdate})
  await vi.runAllTimersAsync()
  expect(onUpdate).toHaveBeenCalledOnce()
  expect(onUpdate.mock.calls[0][0].cards).toContainEqual(expect.objectContaining({id:"binge",episodes:8}))
  expect(send.mock.calls.length).toBeLessThanOrEqual(5)
})

test("foreground stops at three newest pages and keeps list-based episode estimates", async () => {
  const entries = [
    {...anime,completedAt:{year:2026},status:"COMPLETED"},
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
  expect(recap.cards.find(c=>c.id==="damage")).toMatchObject({total:3,episodes:39})
  expect(onProgress).toHaveBeenLastCalledWith({step:"history",entries:3,done:3,total:4})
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
    expect(query).toContain("favourites")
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

test.each([4,301])("background retains binge and limits cast requests for %i shows", async count => {
  vi.useFakeTimers()
  const entries = Array.from({length:count},(_,i) => ({
    ...finished,media:{...finished.media,id:i+1,isAdult:i===3 && count===4},
  }))
  const person = {id:5,name:{userPreferred:"Actor"},image:{large:"image"}}
  const send = vi.fn(async (_url,{body}) => {
    const {variables:v,query} = JSON.parse(body)
    if (v.type) return collection(v.type==="MANGA"?[]:entries)
    if (query.includes("query Cast")) {
      return json({Page:{media:v.ids.map((id:number)=>({id,characters:{edges:[
        {role:"MAIN",node:person,voiceActors:[person]},
      ]}}))}})
    }
    return json({Page:{pageInfo:{hasNextPage:false},activities:[
      {media:{id:1},createdAt:time,status:"watched episode",progress:"1 - 8"},
    ]}})
  })
  vi.stubGlobal("fetch",send)
  const onUpdate = vi.fn()
  const recap = await loadRecap("Cast",2026,{onUpdate})
  expect(send).toHaveBeenCalledTimes(2)
  await vi.runAllTimersAsync()
  expect(onUpdate).toHaveBeenCalledTimes(count===4?2:1)
  expect(send).toHaveBeenCalledTimes(count===4?4:3)
  const first = onUpdate.mock.calls[0][0]
  expect(first.cards).toContainEqual(expect.objectContaining({id:"binge"}))
  if (count===4) {
    expect(JSON.parse(send.mock.calls[3][1].body).variables.ids).toEqual([1,2,3])
    const second = onUpdate.mock.calls[1][0]
    expect(second.cards).toEqual(expect.arrayContaining([...first.cards,expect.objectContaining({id:"voice"})]))
    expect(second.cards.length).toBe(recap.cards.length+2)
  }
})

test("full history leaves the show filter out, because AniList rejects a null one", async () => {
  vi.useFakeTimers()
  const send = vi.fn(async (_url: string, {body}: {body: string}) => JSON.parse(body).variables.chunk
    ? json({MediaListCollection:{user:{...user,id:777},hasNextChunk:false,lists:[{entries:[
        {...anime,status:"COMPLETED",startedAt:{year:2026},completedAt:{year:2026}}]}]}})
    : json({Page:{activities:[],pageInfo:{hasNextPage:false}}}))
  vi.stubGlobal("fetch",send)
  await loadRecap("Filterless",2026,{onUpdate:vi.fn()})
  await vi.runAllTimersAsync()
  const history = send.mock.calls.map(call => JSON.parse(call[1].body).variables).filter(v => v.after)
  expect(history).toHaveLength(1)
  expect(history[0]).not.toHaveProperty("ids")
})

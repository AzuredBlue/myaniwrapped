import { gzipSync } from "node:zlib"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import media from "../src/lib/demo-media.json"
import { parseExport, readExports } from "../src/lib/mal"
let loadMal: typeof import("../src/lib").loadMal

beforeEach(async () => {
  vi.stubGlobal("sessionStorage", undefined)
  vi.useFakeTimers({ now: new Date(2026,11,1), toFake: ["Date"] })
  vi.resetModules()
  ;({loadMal} = await import("../src/lib"))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const show = (id: number, status = "Completed", start = "2026-01-05", finish = "2026-02-00", extra = "") => `<anime>
  <series_animedb_id>${id}</series_animedb_id><series_title><![CDATA[A & <B>]]></series_title>
  <my_watched_episodes>12</my_watched_episodes><my_start_date>${start}</my_start_date><my_finish_date>${finish}</my_finish_date>
  <my_score>8</my_score><my_status>${status}</my_status><my_comments><![CDATA[${extra}]]></my_comments></anime>`
const book = `<manga><manga_mangadb_id>7</manga_mangadb_id><my_read_volumes>2</my_read_volumes><my_read_chapters>20</my_read_chapters>
  <my_start_date>2026-03-01</my_start_date><my_finish_date>0000-00-00</my_finish_date><my_score>0</my_score>
  <my_status>Reading</my_status><my_comments></my_comments></manga>`
const file = (body: string, name = "Mika") => `<?xml version="1.0"?><myanimelist><myinfo><user_name>${name}</user_name></myinfo>${body}</myanimelist>`

test("an export gives scores out of 100, partial dates and plain notes", () => {
  const list = parseExport(file(show(1,"Completed","0000-00-00","2026-02-00","Good<br />end &amp; more") + show(2,"Plan to Watch")))!
  expect(list).toMatchObject({name:"Mika",manga:[]})
  expect(list.anime[0]).toEqual({id:1,status:"COMPLETED",progress:12,progressVolumes:undefined,score:80,notes:"Good end & more",
    startedAt:{},completedAt:{year:2026,month:2,day:null}})
  expect(list.anime[1].status).toBe("PLANNING")
  expect(parseExport(file(book))!.manga[0]).toMatchObject({id:7,progress:20,progressVolumes:2,score:null,status:"CURRENT",completedAt:{}})
})

test("packed and plain files come together, and anything else is refused", async () => {
  const list = await readExports([new Blob([gzipSync(file(show(1)))]), new Blob([file(book)])])
  expect([list?.anime.length,list?.manga.length]).toEqual([1,1])
  expect(await readExports([new Blob(["<html></html>"])])).toBeNull()
  expect(await readExports([new Blob([new Uint8Array([0x1f,0x8b,1,2])])])).toBeNull()
  expect(await readExports([])).toBeNull()
})

test("only titles of the year are looked up, fifty at a time, and unknown ones are left out", async () => {
  const send = vi.fn(async (_url: string, {body}: {body:string}) => {
    const { variables:v } = JSON.parse(body)
    return Response.json({data:{Page:{media:v.ids.filter((id:number) => id !== 3).map((idMal:number) =>
      ({...media[0],isAdult:false,idMal,id:idMal+1000,episodes:12}))}}},{headers:{"X-RateLimit-Remaining":"28"}})
  })
  vi.stubGlobal("fetch",send)
  const body = Array.from({length:60},(_,i) => show(i+1,"Completed","2026-01-05",`2026-${String(i%12+1).padStart(2,"0")}-03`)).join("")
  const list = parseExport(file(body + show(99,"Completed","2024-01-01","2024-02-01") + show(98,"Completed","0000-00-00","0000-00-00")))!
  const recap = await loadMal(list,2026)
  const ids = send.mock.calls.map(c => JSON.parse(c[1].body).variables.ids)
  expect(ids.map(i => i.length)).toEqual([50,10])
  expect(recap).toMatchObject({name:"Mika",year:2026})
  expect(recap.cards.find(c => c.id === "damage")).toMatchObject({total:59,episodes:59*12,outcomes:{finished:59}})
  await expect(loadMal(list,2020)).rejects.toMatchObject({error:{kind:"empty-year",years:[{year:2026,count:60},{year:2024,count:1}]}})
  expect(send).toHaveBeenCalledTimes(2)
})

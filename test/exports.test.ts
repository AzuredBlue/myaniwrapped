import { gzipSync } from "node:zlib"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import media from "../src/lib/demo-media.json"
import { limits, readExports, type SavedList } from "../src/lib/exports"
let loadExport: typeof import("../src/lib").loadExport

beforeEach(async () => {
  vi.stubGlobal("sessionStorage", undefined)
  vi.useFakeTimers({ now: new Date(2026,11,1), toFake: ["Date"] })
  vi.resetModules()
  ;({loadExport} = await import("../src/lib"))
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

const read = async (...files: (string | Uint8Array)[]) => await readExports(files.map(f => new Blob([f as BlobPart]))) as SavedList

test("an export gives scores out of 100, partial dates and plain notes", async () => {
  const list = await read(file(show(1,"Completed","0000-00-00","2026-02-00","Good<br />end &amp; more") + show(2,"Plan to Watch")))
  expect(list).toMatchObject({name:"Mika",manga:[]})
  expect(list.anime[0]).toEqual({id:1,status:"COMPLETED",progress:12,progressVolumes:undefined,score:80,notes:"Good end & more",
    startedAt:{},completedAt:{year:2026,month:2,day:null}})
  expect(list.anime[1].status).toBe("PLANNING")
  expect((await read(file(book))).manga[0]).toMatchObject({id:7,progress:20,progressVolumes:2,score:null,status:"CURRENT",completedAt:{}})
})

test("packed and plain files come together", async () => {
  const list = await read(gzipSync(file(show(1))), file(book))
  expect([list.anime.length,list.manga.length]).toEqual([1,1])
})

test("only titles of the year are looked up, fifty at a time, and unknown ones are left out", async () => {
  const send = vi.fn(async (_url: string, {body}: {body:string}) => {
    const { variables:v } = JSON.parse(body)
    return Response.json({data:{Page:{media:v.ids.filter((id:number) => id !== 3).map((idMal:number) =>
      ({...media[0],isAdult:false,idMal,id:idMal+1000,episodes:12}))}}},{headers:{"X-RateLimit-Remaining":"28"}})
  })
  vi.stubGlobal("fetch",send)
  const body = Array.from({length:60},(_,i) => show(i+1,"Completed","2026-01-05",`2026-${String(i%12+1).padStart(2,"0")}-03`)).join("")
  const list = await read(file(body + show(99,"Completed","2024-01-01","2024-02-01") + show(98,"Completed","0000-00-00","0000-00-00")))
  const recap = await loadExport(list,2026)
  const ids = send.mock.calls.map((c:any) => JSON.parse(c[1].body).variables.ids)
  expect(ids.map(i => i.length)).toEqual([50,10])
  expect(recap).toMatchObject({name:"Mika",year:2026})
  expect(recap.cards.find(c => c.id === "damage")).toMatchObject({total:59,episodes:59*12,outcomes:{finished:59}})
  await expect(loadExport(list,2020)).rejects.toMatchObject({error:{kind:"empty-year",years:[{year:2026,count:60},{year:2024,count:1}]}})
  expect(send).toHaveBeenCalledTimes(2)
})

/** What AniDB's xml-plain-new template writes, less the fields nobody reads. */
const tag = (name: string, fields: Record<string, string | number>) =>
  `<${name}>${Object.entries(fields).map(([k,v]) => `<${k}><![CDATA[${v}]]></${k}>`).join("")}</${name}>\n`
const series = (id: number, eps: number, views: string[], vote = "8.50", special = "") => tag("anime",{AnimeID:id,Name:"A <b> & c",Eps:eps,MyVote:vote}) +
  views.map((at,i) => tag("episode",{AnimeID:id,EpID:id*100+i,EpNo:special + (i+1),MyEpWatched:1}) +
    tag("file",{AnimeID:id,EpID:id*100+i,FID:i,ListDate:"01.02.2025 10:00",ViewDate:at,MyWatched:1})).join("")
const anidb = (body: string) => `<?xml version="1.0" encoding="UTF-8" ?>\n<!-- made by <anidb> -->\n<my_anime_list>${tag("user_info",{UserName:"Mika"})}${body}</my_anime_list>\n`
function tar(name: string, body: string, damage = 0) {
  const data = new TextEncoder().encode(body), head = new Uint8Array(512)
  const put = (text: string, at: number) => head.set(new TextEncoder().encode(text),at)
  put(name,0); put("0000644\0",100); put(data.length.toString(8).padStart(11,"0") + "\0",124); put("        ",148); put("0",156); put("ustar",257)
  put((head.reduce((a,b) => a+b,0) + damage).toString(8).padStart(6,"0") + "\0 ",148)
  const out = new Uint8Array(512 + Math.ceil(data.length/512)*512)
  out.set(head); out.set(data,512)
  return out
}
const join = (...parts: Uint8Array[]) => new Uint8Array(parts.flatMap(p => [...p]))

test("an AniDB tgz gives votes, first views and dates, without specials", async () => {
  const body = anidb(series(1,2,["03.01.2026 20:00","05.01.2026 21:30"]) + series(2,12,["06.01.2026 20:00",""],"850") + series(3,0,["07.01.2026 20:00"],"N/A","S")
    + tag("file",{AnimeID:1,EpID:100,FID:9,ViewDate:"09.09.2026 10:00",MyWatched:1}))
  const list = await read(gzipSync(join(tar("mylist/info.txt","hello"),tar("mylist/mylist.xml",body),new Uint8Array(1024))))
  expect(list).toMatchObject({site:"anidb",name:"Mika",manga:[]})
  expect(list.anime[0]).toMatchObject({id:1,status:"COMPLETED",progress:2,score:85,startedAt:{year:2026,month:1,day:3},completedAt:{year:2026,month:1,day:5}})
  expect(list.anime[0].log!.map(l => l.episode)).toEqual([1,2])
  expect(list.anime[1]).toMatchObject({status:"CURRENT",progress:2,score:85,startedAt:{},completedAt:{}})
  expect(list.anime[1].log).toHaveLength(1)
  expect(list.anime[2]).toMatchObject({progress:0,score:null,log:[]})
  const votes = await read(anidb(["10.00","1000","10.30","2000","7,25"].map((v,i) => series(i+1,1,[],v)).join("")))
  expect(votes.anime.map(a => a.score)).toEqual([100,100,null,null,73])
  // Unpacked, byte by byte in odd places, and with impossible dates.
  expect((await read(body)).anime).toEqual(list.anime)
  expect((await read(anidb(series(1,3,["31.02.2026 10:00","01.01.2090 10:00","01.13.2026 10:00"])))).anime[0].log).toEqual([])
})

test("20 anime marked on one day are a collection being filled in", async () => {
  const list = await read(anidb(Array.from({length:20},(_,i) => series(i+1,1,["03.01.2026 20:00"])).join("") + series(50,1,["04.01.2026 20:00"])))
  expect(list.anime.filter(a => a.log!.length).map(a => a.id)).toEqual([50])
})

test("anything that is not a complete export is refused", async () => {
  const good = file(show(1))
  for (const bad of ["", " ", "hello", "<html></html>", "{}", good.slice(0,-1), good.slice(0,200), good + "<x>", good + "text", "x" + good,
    good.replace("</anime>","</manga>"), good.replace("<my_score>","<1>"), "<myanimelist>" + "<a>".repeat(50), "<myanimelist><!--",
    '<!DOCTYPE html>' + good, '<!DOCTYPE x [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]>' + good, '<!DOCTYPE x SYSTEM "file:///etc/passwd">' + good,
    good.replace("<anime>",'<!ENTITY a "b"><anime>')])
    expect(await readExports([new Blob([bad])]),bad.slice(0,40)).toBe("invalid")
  for (const bad of [new Uint8Array([0x1f,0x8b,1,2]), gzipSync(good).subarray(0,60), new Uint8Array(4096).fill(200), new Uint8Array(2048),
    tar("other.xml",good), tar("mylist.xml",good,1), tar("mylist.xml",good).subarray(0,700)])
    expect(await readExports([new Blob([bad as BlobPart])])).toBe("invalid")
  expect(await readExports([new Blob(["<mylist></mylist>"])])).toBe("template")
  // AniDB's xml-plain has the same root as a MyAnimeList export.
  expect(await readExports([new Blob(["<myanimelist><user_info><UserName>x</UserName></user_info><anime><AnimeID>1</AnimeID></anime></myanimelist>"])])).toBe("template")
  expect(await readExports([])).toBe("invalid")
  expect(await readExports([new Blob([good]),new Blob([anidb("")])])).toBe("invalid")
})

test("files made to do harm run into limits, and odd values become nothing", async () => {
  const saved = {...limits}
  Object.assign(limits,{unpacked:5e6})
  const started = performance.now()
  expect(await readExports([new Blob([gzipSync("<myanimelist>" + "<a></a>".repeat(3e6))])])).toBe("large")
  Object.assign(limits,saved)
  expect(await readExports([new Blob(["<myanimelist><!--" + " ".repeat(3e6)])])).toBe("invalid")
  // Long runs of what a careless pattern would try again and again.
  await read(file(show(1,"Completed","2026-01-01","2026-01-02"," ".repeat(9e5) + "<".repeat(9e4))))
  expect(performance.now() - started).toBeLessThan(4000)
  const evil = await read(file(`<anime><series_animedb_id>1</series_animedb_id><__proto__>x</__proto__><constructor>y</constructor><my_status>constructor</my_status></anime>
    <__proto__><polluted>1</polluted></__proto__>` + show(2,"Completed","2026-99-99","9999-01-01","]] > <img src=x onerror=alert(1)> &lt;script&gt;")
    + show(3).replace("<my_score>8<","<my_score>1e9<").replace("<my_watched_episodes>12<","<my_watched_episodes>-5<") + show(4).replace(">4<",">4 OR 1=1<"),"\u202eA\u0007" + "x".repeat(50)))
  expect(evil.name).toBe("A" + "x".repeat(19))
  expect(evil.anime.map(a => a.id)).toEqual([2,3])
  expect(evil.anime[0]).toMatchObject({startedAt:{},completedAt:{}})
  expect(evil.anime[1]).toMatchObject({progress:0,score:null})
  expect(({} as any).polluted).toBeUndefined()
  // Records inside a comment stay text.
  expect((await read(file(show(1,"Completed","2026-01-05","2026-01-06","</my_comments></anime>" + show(7).replaceAll("]]>","")))) ).anime.map(a => a.id)).toEqual([1])
})

test("an AniDB list gets its biggest day from the log", async () => {
  vi.stubGlobal("fetch",async (url: string, init: any) => {
    if (url.startsWith("https://raw.")) return Response.json([{anidb_id:1,anilist_id:501},{anidb_id:2,anilist_id:"x"},{anidb_id:3},null])
    const {ids} = JSON.parse(init.body).variables
    expect(ids).toEqual([501])
    return Response.json({data:{Page:{media:[{...media[0],isAdult:false,id:501,idMal:9,episodes:12,duration:24}]}}},{headers:{"X-RateLimit-Remaining":"28"}})
  })
  const days = [...Array(6).fill("03.01.2026 20:00"),"04.01.2026 20:00"]
  const recap = await loadExport(await read(anidb(series(1,12,days) + series(2,1,["03.01.2026 20:00"]))),2026)
  expect(recap.cards.find(c => c.id === "damage")).toMatchObject({total:1,episodes:7})
  expect(recap.cards.find(c => c.id === "binge")).toMatchObject({date:"2026-01-03",episodes:6})
})

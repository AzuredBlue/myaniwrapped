import { gzipSync } from "node:zlib"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import media from "../src/lib/demo-media.json"
import { decodeSummary, encodeSummary } from "../src/lib/share"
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
    media:expect.objectContaining({title:{english:null,romaji:"A & <B>"},format:"TV",episodes:12}),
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
  expect(list.anime[1]).toMatchObject({status:"PAUSED",progress:2,score:85,startedAt:{},completedAt:{}})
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
  expect(recap.cards.find(c => c.id === "damage")).toMatchObject({total:2,episodes:8})
  // The second title is not on AniList, and counts all the same.
  expect(recap.cards.find(c => c.id === "binge")).toMatchObject({date:"2026-01-03",episodes:7})
})

test("without AniList, a MyAnimeList recap comes from the file alone", async () => {
  vi.stubGlobal("fetch",async () => { throw new TypeError("offline") })
  const body = [1,2,3,4,5].map(id => show(id,"Completed","2026-01-05",`2026-0${id}-03`)
    .replace("A & <B>",`Show ${id}`).replace("<my_watched","<series_type>Movie</series_type><series_episodes>12</series_episodes><my_watched")).join("")
  const recap = await loadExport(await read(file(body + book.replace("<my_read_v","<manga_title><![CDATA[Book]]></manga_title><my_read_v"))),2026)
  expect(recap.cards[0]).toMatchObject({id:"opening",bare:true})
  // Nothing says how long they are, but the episodes are still exact.
  expect(recap.cards.find(c => c.id === "damage")).toMatchObject({total:5,episodes:60,hours:0,partial:false,formats:[{key:"Movies",count:5}]})
  const share = recap.cards.find(c => c.id === "share")!
  expect(share.id === "share" && share.summary.top.map(t => t.title)).toEqual(["Show 5","Show 4","Show 3"])
  expect(JSON.stringify(recap)).toContain('"Book"')
  await recap.more?.(() => { throw new Error("nothing to add") })
})

test("without the ids or AniList, an AniDB recap comes from the file alone", async () => {
  const send = vi.fn(async () => new Response("",{status:503}))
  vi.stubGlobal("fetch",send)
  const days = [...Array(6).fill("03.01.2026 20:00"),"04.01.2026 20:00"]
  const more = "<TypeName>Web</TypeName><StartDate>03.10.2024</StartDate><NameEnglish>English</NameEnglish>"
  const body = anidb(series(1,12,days).replace("</anime>",more + "</anime>").replaceAll("</episode>","<EpLength>25</EpLength></episode>")
    + series(2,1,["05.01.2026 20:00"]).replace("</anime>","<Hentai>1</Hentai></anime>"))
  const recap = await loadExport(await read(body),2026)
  expect(send.mock.calls.map((c: any) => new URL(c[0]).host)).toEqual(["raw.githubusercontent.com","kitsu.app"])
  expect(recap.cards.find(c => c.id === "damage")).toMatchObject({total:2,episodes:8,hours:3})
  expect(recap.cards.find(c => c.id === "binge")).toMatchObject({date:"2026-01-03",episodes:6,minutes:150,shows:[{anime:{title:"English",format:"ONAs",releaseYear:2024}}]})
  expect(JSON.stringify(recap)).not.toContain("A <b>")
})

test("titles found before AniList went away keep their covers", async () => {
  let asked = 0
  vi.stubGlobal("fetch",async (url: string, {body}: {body:string}) => {
    if (url.includes("kitsu") || asked++) throw new TypeError("offline")
    return Response.json({data:{Page:{media:JSON.parse(body).variables.ids.map((idMal:number) =>
      ({...media[0],isAdult:false,idMal,id:idMal+1000,episodes:12,duration:24}))}}},{headers:{"X-RateLimit-Remaining":"28"}})
  })
  const recap = await loadExport(await read(file(Array.from({length:60},(_,i) => show(i+1)).join(""))),2026)
  expect(recap.cards[0]).toMatchObject({id:"opening",bare:true})
  expect(recap.cards.find(c => c.id === "damage")).toMatchObject({total:60})
})

test("an AniList that never answers is given up on", async () => {
  vi.useRealTimers()
  vi.useFakeTimers({ now: new Date(2026,11,1), toFake: ["Date","setTimeout","clearTimeout"] })
  vi.stubGlobal("fetch",(url: string, {signal}: {signal:AbortSignal}) => url.includes("kitsu") ? Promise.reject(new TypeError("offline")) :
    new Promise((_,fail) => signal.addEventListener("abort",() => fail(signal.reason))))
  const list = await read(file(show(1)))
  const recap = loadExport(list,2026)
  await vi.advanceTimersByTimeAsync(20000)
  expect((await recap).cards[0]).toMatchObject({bare:true})
})

test("while AniList is away, covers and genres come from Kitsu", async () => {
  const asked: string[] = []
  const cover = (id: number) => `https://media.kitsu.app/anime/poster_images/${id}/large.jpg`
  vi.stubGlobal("fetch",async (url: string) => {
    if (url.includes("anilist.co")) throw new TypeError("offline")
    const { pathname, searchParams:q } = new URL(url)
    asked.push(pathname.split("/").at(-1)!)
    if (pathname.endsWith("mappings")) return Response.json({data:[[1,900],[1,101],[2,102],[3,103],[4,104],[5,105]].map(([mal,id]) =>
      ({id:"1",attributes:{externalId:String(mal)},relationships:{item:{data:{type:"anime",id:String(id)}}}}))})
    expect(q.get("filter[id]")!.split(",").sort()).toEqual(["101","102","103","104","105"])
    return Response.json({data:[101,102,103,104,105].map(id => ({id:String(id),relationships:{categories:{data:[{id:"1"},{id:"2"}]}},attributes:{
      posterImage:{large:id === 104 ? "javascript:alert(1)" : cover(id)},averageRating:"60.4",episodeLength:24,startDate:"2020-04-01",ageRating:id === 105 ? "R18" : "PG"}})),
      included:[{id:"1",attributes:{title:"Science Fiction"}},{id:"2",attributes:{title:"Gunfights"}}]})
  })
  const recap = await loadExport(await read(file([1,2,3,4,5].map(id => show(id).replace("A & <B>",`Show ${id}`)).join(""))),2026)
  expect(asked).toEqual(["mappings","anime"])
  const opening = recap.cards.find(c => c.id === "opening")!
  expect(opening.id === "opening" && opening.covers.map(a => [a.title,a.cover])).toEqual([["Show 1",cover(101)],["Show 2",cover(102)],["Show 3",cover(103)],["Show 4",""]])
  expect(recap.cards.find(c => c.id === "type")).toMatchObject({genres:[{name:"Sci-Fi",count:5}]})
  expect(recap.cards.find(c => c.id === "damage")).toMatchObject({hours:24,partial:false})
  expect(JSON.stringify(recap)).not.toContain("Show 5")
  const share = recap.cards.find(c => c.id === "share")!
  if (share.id === "share") expect(decodeSummary(encodeSummary(share.summary))).toEqual(share.summary)
})

test("an offline browser can use both exports without starting any requests", async () => {
  const send = vi.fn()
  vi.stubGlobal("navigator", {onLine:false})
  vi.stubGlobal("fetch",send)
  for (const xml of [file(show(1)), anidb(series(1,1,["03.01.2026 20:00"]))]) {
    const recap = await loadExport(await read(xml),2026)
    expect(recap.cards[0]).toMatchObject({id:"opening",bare:true})
    expect(recap.more).toBeUndefined()
    const card = recap.cards.find(c => c.id === "share")!
    expect(card.id === "share" && decodeSummary(encodeSummary(card.summary))).toMatchObject({total:1})
  }
  expect(send).not.toHaveBeenCalled()
})

test("AniDB uses a known Kitsu id directly when AniList fails", async () => {
  const urls: string[] = []
  vi.stubGlobal("fetch",async (url:string) => {
    urls.push(url)
    if (url.startsWith("https://raw.")) return Response.json([{anidb_id:1,anilist_id:501,kitsu_id:265}])
    if (url.includes("anilist.co")) return new Response("",{status:503})
    return Response.json({data:[{id:"265",attributes:{episodeLength:26}}]})
  })
  const recap = await loadExport(await read(anidb(series(1,3,Array(3).fill("03.01.2026 20:00")))),2026)
  expect(urls).toHaveLength(3)
  expect(new URL(urls[2]).searchParams.get("filter[id]")).toBe("265")
  expect(recap.cards.find(c => c.id === "damage")).toMatchObject({episodes:3,hours:1})
})

test("AniDB categories and studios are used, unless too few titles have them", async () => {
  vi.stubGlobal("fetch",async () => { throw new TypeError("offline") })
  const about = (id: number) => tag("anime_category",{AnimeID:id,CategoryName:"Daily Life"}) + tag("anime_category",{AnimeID:id,CategoryName:"Japan"})
    + tag("company",{AnimeID:id,CompanyName:"Shaft",CompanyTypeID:2,CompanyApTypeName:"Animation Work"})
    + tag("company",{AnimeID:id,CompanyName:"Someone",CompanyTypeID:1,CompanyApTypeName:"Music"})
  const list = (known: number) => anidb([1,2,3,4,5,6].map(id => series(id,1,[`0${id}.03.2026 20:00`]) + (id <= known ? about(id) : "")).join(""))
  const full = await loadExport(await read(list(4)),2026)
  expect(full.cards.find(c => c.id === "type")).toMatchObject({genres:[{name:"Slice of Life",count:4}]})
  expect(full.cards.find(c => c.id === "studios")).toMatchObject({top:[{name:"Shaft",count:4}]})
  const sparse = await loadExport(await read(list(2)),2026)
  expect(sparse.cards.find(c => c.id === "type")).toBeUndefined()
  expect(sparse.cards.find(c => c.id === "share")).toMatchObject({summary:{genre:null}})
})

test("an unfinished AniDB title counts as paused after three months without an episode", async () => {
  const list = await read(anidb(series(1,12,["01.08.2026 20:00"]) + series(2,12,["01.10.2026 20:00"]) + series(3,1,["01.02.2026 20:00"]) + series(4,12,[""]))
    .replace("</UserName>","</UserName><ExportDate>01.12.2026 10:00</ExportDate>"))
  expect(list.anime.map(a => a.status)).toEqual(["PAUSED","CURRENT","COMPLETED","CURRENT"])
  vi.stubGlobal("fetch",async () => { throw new TypeError("offline") })
  // It may just as well have been dropped, so the card does not say paused.
  expect((await loadExport(list,2026)).cards.find(c => c.id === "damage")).toMatchObject({stopped:true,outcomes:{paused:1}})
})

test("the file says how much was watched, even where AniList splits a title differently", async () => {
  vi.stubGlobal("fetch",async (_url: string, {body}: {body:string}) => Response.json({data:{Page:{media:JSON.parse(body).variables.ids.map((idMal:number) =>
    ({...media[0],isAdult:false,idMal,id:idMal+1000,episodes:26,chapters:300,duration:24}))}}},{headers:{"X-RateLimit-Remaining":"28"}}))
  const recap = await loadExport(await read(file(show(1) + show(2).replace("<my_watched_episodes>12","<series_episodes>0</series_episodes><my_watched_episodes>1")
    + book.replace("Reading","Completed").replace("0000-00-00","2026-04-01"))),2026)
  expect(recap.cards.find(c => c.id === "damage")).toMatchObject({episodes:13})
  expect(recap.cards.find(c => c.id === "manga")).toMatchObject({chapters:20})
})

test("one title AniList does not know does not cost an AniDB list its voices", async () => {
  vi.stubGlobal("fetch",async (url: string, init: any) => {
    if (url.startsWith("https://raw.")) return Response.json([1,2,3].map(id => ({anidb_id:id,anilist_id:500+id})))
    const {query,variables:{ids}} = JSON.parse(init.body)
    expect(ids).toEqual([501,502,503])
    const person = (id: number) => ({id,name:{userPreferred:"Voice"},image:{large:""}})
    return Response.json({data:{Page:{media:ids.map((id: number) => query.startsWith("query Cast")
      ? {id,tags:[],characters:{edges:[{role:"MAIN",node:{...person(id),name:{userPreferred:"Role " + id}},voiceActors:[person(9)]}]}}
      : {...media[0],isAdult:false,id,idMal:id})}}},{headers:{"X-RateLimit-Remaining":"28"}})
  })
  let recap = await loadExport(await read(anidb([1,2,3,4].map(id => series(id,1,[`0${id}.03.2026 20:00`])).join(""))),2026)
  await recap.more?.(next => { recap = next })
  expect(recap.cards.find(c => c.id === "voice")).toMatchObject({top:[{name:"Voice",shows:3}]})
})

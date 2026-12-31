import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { AniList } from "../src/lib/anilist"

function response(remaining?: number) {
  const headers = new Headers()
  if (remaining !== undefined) headers.set("X-RateLimit-Remaining", String(remaining))
  return Response.json({data:{ok:true}}, { headers })
}

beforeEach(() => { vi.stubGlobal("sessionStorage", undefined) })

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test("both lists probe first, then only remaining minus two in parallel, no refunds on stale responses", async () => {
  vi.useFakeTimers()
  const resolve: ((response: Response) => void)[] = []
  const send = vi.fn(() => new Promise<Response>(ok => resolve.push(ok)))
  const api = new AniList(send)
  const pending = Promise.all([1,2,3,4].map(page => api.request("List",{page})))
  expect(send).toHaveBeenCalledTimes(2)
  resolve[0](response(4))
  resolve[1](response(3))
  await vi.advanceTimersByTimeAsync(0)
  expect(send).toHaveBeenCalledTimes(3)
  resolve[2](response(2))
  await vi.advanceTimersByTimeAsync(60000)
  expect(send).toHaveBeenCalledTimes(3)
  await vi.advanceTimersByTimeAsync(1000)
  expect(send).toHaveBeenCalledTimes(4)
  resolve[3](response(29))
  await pending
})

test("429 waits for reset plus one second, then repeats the same request", async () => {
  vi.useFakeTimers()
  vi.setSystemTime(100000)
  const send = vi.fn().mockResolvedValueOnce(new Response("", {status:429,headers:{"X-RateLimit-Reset":"115"}}))
    .mockResolvedValueOnce(response(29))
  const onProgress = vi.fn()
  const api = new AniList(send)
  const pending = api.request("List",{},{onProgress})
  await vi.advanceTimersByTimeAsync(15999)
  expect(send).toHaveBeenCalledTimes(1)
  expect(onProgress).toHaveBeenCalledWith({step:"waiting",until:116000})
  await vi.advanceTimersByTimeAsync(1)
  expect(await pending).toEqual({ok:true})
  expect(send).toHaveBeenCalledTimes(2)
  expect(send.mock.calls[0][1].body).toEqual(send.mock.calls[1][1].body)
})

test("missing headers serialize requests after the first two, aborting one consumer keeps shared work alive", async () => {
  const resolve: ((response: Response) => void)[] = []
  const send = vi.fn(() => new Promise<Response>(ok => resolve.push(ok)))
  const api = new AniList(send)
  const controller = new AbortController()
  const first = api.request("List",{}, {signal:controller.signal})
  const shared = api.request("List",{})
  const other = api.request("Page",{})
  controller.abort()
  await expect(first).rejects.toMatchObject({name:"AbortError"})
  const last = api.request("Cast",{})
  expect(send).toHaveBeenCalledTimes(2)
  resolve[0](response())
  await shared
  expect(send).toHaveBeenCalledTimes(2)
  resolve[1](response())
  await other
  expect(send).toHaveBeenCalledTimes(3)
  resolve[2](response())
  await last
})

test("memory and session cache expire after fifteen minutes", async () => {
  vi.useFakeTimers()
  const store = new Map()
  vi.stubGlobal("sessionStorage",{getItem:store.get.bind(store),setItem:store.set.bind(store),removeItem:store.delete.bind(store)})
  const send = vi.fn(async () => response(29))
  const api = new AniList(send)
  await api.request("List",{})
  await api.request("List",{})
  await vi.advanceTimersByTimeAsync(500)
  await new AniList(send).request("List",{})
  expect(send).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(900000)
  await api.request("List",{})
  expect(send).toHaveBeenCalledTimes(2)
})

test("a canceled wait cannot start another fetch", async () => {
  vi.useFakeTimers()
  const send = vi.fn(async () => response(2))
  const api = new AniList(send)
  await api.request("List",{})
  const controller = new AbortController()
  const pending = api.request("History",{}, {signal:controller.signal})
  controller.abort()
  await expect(pending).rejects.toMatchObject({name:"AbortError"})
  await vi.runAllTimersAsync()
  expect(send).toHaveBeenCalledTimes(1)
})

test("a stale low budget is probed again after a minute of inactivity", async () => {
  vi.useFakeTimers()
  const send = vi.fn(async () => response(2))
  const api = new AniList(send)
  await api.request("List",{})
  await vi.advanceTimersByTimeAsync(90000)
  await api.request("History",{})
  expect(send).toHaveBeenCalledTimes(2)
})

test("background leaves eight requests free and foreground bypasses its quiet wait", async () => {
  vi.useFakeTimers()
  const send = vi.fn(async () => response(9))
  const api = new AniList(send)
  const onProgress = vi.fn()
  await api.request("List",{})
  await api.request("Background",{page:1},{background:true,onProgress})
  const pending = api.request("Background",{page:2},{background:true,onProgress})
  expect(send).toHaveBeenCalledTimes(2)
  await api.request("Foreground",{})
  expect(send).toHaveBeenCalledTimes(3)
  expect(onProgress).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(61000)
  await pending
  expect(send).toHaveBeenCalledTimes(4)
})

test("background waits behind foreground work, and can still run when everything else came from cache", async () => {
  const calls:string[] = []
  const send = async (_url: unknown, init?: RequestInit) => {
    calls.push(JSON.parse(String(init?.body)).query)
    return response(20)
  }
  const api = new AniList(send as typeof fetch)
  await Promise.all([api.request("List",{}),api.request("Books",{}),
    api.request("Cast",{}, {background:true}),api.request("History",{})])
  expect(calls).toEqual(["List","Books","History","Cast"])
  // After a reload the lists come from session storage, so nothing has revealed the budget yet.
  await new AniList(send as typeof fetch).request("Cast",{}, {background:true})
  expect(calls).toHaveLength(5)
})

test("the first answer leaves room for the list still under way", async () => {
  vi.useFakeTimers()
  const resolve: ((response: Response) => void)[] = []
  const send = vi.fn(() => new Promise<Response>(ok => resolve.push(ok)))
  const api = new AniList(send)
  for (const query of ["List","Books","History"]) void api.request(query,{})
  resolve[0](response(3))
  await vi.advanceTimersByTimeAsync(1)
  expect(send).toHaveBeenCalledTimes(2)
})

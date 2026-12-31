import type { LoadOptions } from "./types"

const ttl = 15 * 60_000
type Cached = { expires: number; data: unknown }
type RequestOptions = LoadOptions & { background?: boolean }
type Job = {
  key: string
  controller: AbortController
  clients: Set<RequestOptions>
  promise: Promise<unknown>
  resolve: (value: unknown) => void
  reject: (error: unknown) => void
}

const background = (job: Job) => [...job.clients].every(client => client.background)
const privateUser = /(?:user|profile|list|account).{0,30}private|private (?:user|profile|list|account)/i

export class NotFound extends Error {}

export class AniList {
  private cache = new Map<string, Cached>()
  private jobs = new Map<string, Job>()
  private queue: Job[] = []
  private running = 0
  private cold = true
  private remaining: number | null = null
  private budgetExpires = 0
  private quietTimer?: ReturnType<typeof setTimeout>
  private until = 0
  private timer?: ReturnType<typeof setTimeout>

  constructor(private send: typeof fetch = (...args) => fetch(...args)) {}

  get waiting() { return this.until > Date.now() }

  private read(key: string) {
    let item = this.cache.get(key)
    try {
      item ??= JSON.parse(sessionStorage.getItem(key) ?? "null")
    } catch { /* Storage can be disabled. */ }
    if (item && item.expires > Date.now()) {
      this.cache.set(key, item)
      return item.data
    }
    this.cache.delete(key)
    try { sessionStorage.removeItem(key) } catch { /* optional */ }
  }

  async request<T>(query: string, variables: object, options: RequestOptions = {}): Promise<T> {
    const { signal } = options
    signal?.throwIfAborted()
    const key = JSON.stringify({ query, variables })
    const cached = this.read(key)
    if (cached !== undefined) return cached as T
    let job = this.jobs.get(key)
    if (!job) {
      let resolve!: Job["resolve"], reject!: Job["reject"]
      const promise = new Promise((ok, fail) => { resolve = ok; reject = fail })
      job = { key, promise, resolve, reject, controller: new AbortController(), clients: new Set() }
      this.jobs.set(key, job)
      this.queue.push(job)
    }
    const client = { ...options }
    job.clients.add(client)
    if (!options.background && this.waiting) options.onProgress?.({ step: "waiting", until: this.until })
    return new Promise<T>((resolve, reject) => {
      const abort = () => {
        reject(signal!.reason)
        job.clients.delete(client)
        if (!job.clients.size) {
          this.jobs.delete(key)
          job.controller.abort()
          this.pump()
        }
      }
      signal?.addEventListener("abort", abort, { once: true })
      job.promise.then(data => resolve(data as T), reject).finally(() => signal?.removeEventListener("abort", abort))
      this.pump()
    })
  }

  private wait(until: number) {
    if (until <= this.until) return
    this.until = until
    clearTimeout(this.timer)
    const callbacks = new Set<LoadOptions["onProgress"]>()
    for (const job of this.jobs.values()) {
      for (const client of job.clients) if (!client.background) callbacks.add(client.onProgress)
    }
    for (const report of callbacks) report?.({ step: "waiting", until })
    this.timer = setTimeout(() => {
      this.until = 0
      this.remaining = null
      this.pump()
    }, until - Date.now())
  }

  private pump() {
    clearTimeout(this.quietTimer)
    this.queue = this.queue.filter(job => !job.controller.signal.aborted)
    this.queue.sort((a,b) => Number(background(a)) - Number(background(b)))
    if (!this.running && this.remaining !== null && Date.now() >= this.budgetExpires) {
      this.remaining = null
    }
    while (this.queue.length && !this.until) {
      if (this.remaining === null) {
        // An unknown budget is probed one request at a time, except that a visit starts with both lists.
        if (this.running >= (this.cold && !background(this.queue[0]) ? 2 : 1)) return
      } else {
        if (background(this.queue[0]) && this.remaining <= 8) {
          // A foreground request can still use the remaining slots immediately.
          if (!this.running) this.quietTimer = setTimeout(() => this.pump(), this.budgetExpires - Date.now())
          return
        }
        if (this.remaining <= 2) {
          if (!this.running) this.wait(this.budgetExpires)
          return
        }
        this.remaining--
      }
      this.running++
      void this.run(this.queue.shift()!)
    }
  }

  private async run(job: Job) {
    let retry = false
    const { signal } = job.controller
    try {
      const response = await this.send("https://graphql.anilist.co", {
        method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: job.key, signal,
      })
      this.cold = false
      const header = response.headers.get("X-RateLimit-Remaining")
      this.budgetExpires = Date.now() + 61000
      // Parallel responses may arrive out of order. Never refund a reserved slot, and count the
      // requests still under way when this is the first answer.
      this.remaining = header && /^\d+$/.test(header)
        ? Math.min(Number(header), this.remaining ?? Number(header) - this.running + 1) : null
      if (response.status === 429) {
        const reset = Number(response.headers.get("X-RateLimit-Reset")) * 1000
        retry = true
        this.queue.unshift(job)
        this.wait(reset ? Math.max(Date.now(), reset) + 1000 : Date.now() + 61000)
        return
      }
      if (response.status === 404) throw new NotFound()
      if (response.status === 403 && privateUser.test(await response.text())) throw new NotFound()
      if (!response.ok) throw new Error("AniList request failed")
      const { data, errors } = await response.json()
      if (errors?.some((e: {status:number; message:string}) =>
        privateUser.test(e.message) || e.status === 404 || (e.status !== 403 && /user not found/i.test(e.message)))) {
        throw new NotFound()
      }
      if (!data || errors?.length) throw new Error("AniList query failed")
      signal.throwIfAborted()
      const item = { data, expires: Date.now() + ttl }
      this.cache.set(job.key, item)
      job.resolve(data)
      // Large lists take a while to write, so let the page draw first.
      setTimeout(() => {
        try { sessionStorage.setItem(job.key, JSON.stringify(item)) } catch { /* memory cache still works */ }
      }, 500)
    } catch (error) {
      job.reject(error)
    } finally {
      if (!retry && this.jobs.get(job.key) === job) this.jobs.delete(job.key)
      this.running--
      this.pump()
    }
  }
}

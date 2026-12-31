import { kitsuPicture } from "./kitsu"
import type { Summary } from "./types"

const record = (v: unknown, keys: string): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).sort().join(",") === keys
const text = (v: unknown, max: number) =>
  typeof v === "string" && v.length <= max && !!v.trim() && !/[\x00-\x1f\x7f]/.test(v)
const integer = (v: unknown, min: number, max: number) =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max

const picture = (v: unknown) =>
  typeof v === "string" && (/^$|^https:\/\/s4\.anilist\.co\/[a-zA-Z0-9._/-]{1,512}$/.test(v) || kitsuPicture.test(v))

function valid(v: unknown): v is Summary {
  if (!v || typeof v !== "object") return false
  const { partial, manga, most, ...rest } = v as Record<string, unknown>
  if (partial !== undefined && partial !== true) return false
  if (manga !== undefined && !(record(manga, "chapters,partial,total") && integer(manga.total, 1, 1000000)
    && integer(manga.chapters, 0, 100000000) && typeof manga.partial === "boolean")) return false
  // Links from before this existed open without it.
  if (most !== undefined && !(Array.isArray(most) && most.length <= 2 && most.every(a => record(a, "count,cover,kind,title")
    && (a.kind === "anime" || a.kind === "manga") && text(a.title, 512) && picture(a.cover) && integer(a.count, 1, 1000000)))) return false
  v = rest
  if (!record(v, "defend,episodes,genre,hours,kind,name,season,top,total,year")) return false
  const d = v.defend
  return (v.kind === "anime" || v.kind === "manga" && v.hours === 0) && text(v.name, 20) && integer(v.year, 1900, 9999) && integer(v.total, 1, 1000000)
    && integer(v.episodes, 0, 100000000) && integer(v.hours, 0, 100000000)
    && (v.genre === null || text(v.genre, 64))
    && [null, "winter", "spring", "summer", "fall"].includes(v.season as string)
    && Array.isArray(v.top) && v.top.length <= 3 && v.top.length <= Number(v.total) + Number((manga as Summary["manga"])?.total ?? 0)
    && v.top.every(a => record(a, "color,cover,title") && text(a.title, 512)
      && picture(a.cover)
      && (a.color === null || typeof a.color === "string" && /^#[\da-f]{6}$/i.test(a.color)))
    && (d === null || record(d, "everyone,title,you") && text(d.title, 512)
      && integer(d.you, 1, 100) && integer(d.everyone, 1, 100))
}

export function encodeSummary(summary: Summary): string {
  if (!valid(summary)) throw new TypeError("Invalid summary")
  const bytes = new TextEncoder().encode(JSON.stringify(summary))
  return "#s=" + btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")
}

export function decodeSummary(fragment: string): Summary | null {
  if (typeof fragment !== "string" || fragment.length > 20000 || !/^#s=[\w-]+$/.test(fragment)) return null
  try {
    const binary = atob(fragment.slice(3).replaceAll("-", "+").replaceAll("_", "/"))
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0))
    const value: unknown = JSON.parse(new TextDecoder("utf8", { fatal: true }).decode(bytes))
    return valid(value) ? value : null
  } catch {
    return null
  }
}

import type { Entry } from "./stats"

export interface MalEntry extends Pick<Entry, "status" | "progress" | "progressVolumes" | "score" | "notes" | "startedAt" | "completedAt"> { id: number }
/** What someone's exported lists say. Titles are still MyAnimeList ids. */
export interface MalList { name: string; anime: MalEntry[]; manga: MalEntry[] }

const statuses: Record<string, string> = {
  watching: "CURRENT", reading: "CURRENT", completed: "COMPLETED", "on-hold": "PAUSED", dropped: "DROPPED",
  "plan to watch": "PLANNING", "plan to read": "PLANNING",
}
const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }
const decode = (text: string) => text.replace(/&(?:#(\d+)|#x([\da-f]+)|(amp|lt|gt|quot|apos));/gi, (_, dec, hex, name) =>
  name ? entities[name.toLowerCase()] : String.fromCodePoint(Math.min(0x10ffff, dec ? Number(dec) : parseInt(hex, 16))))

function field(xml: string, name: string) {
  const match = xml.match(new RegExp("<" + name + ">\\s*(?:<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|([^<]*))\\s*</" + name + ">"))
  return (match?.[1] ?? decode(match?.[2] ?? "")).trim()
}
/** Unknown parts are zeros, as in 2026-04-00. */
function date(text: string) {
  const [year, month, day] = text.split("-").map(n => Number(n) || null)
  return year ? { year, month, day } : {}
}

/** Reads one exported file, or null if it is something else. */
export function parseExport(xml: string): MalList | null {
  if (!/<myanimelist>/i.test(xml)) return null
  const read = (kind: "anime" | "manga") => Array.from(xml.matchAll(new RegExp("<" + kind + ">([\\s\\S]*?)</" + kind + ">", "g")), ([, x]): MalEntry => {
    const manga = kind === "manga"
    return {
      id: Number(manga ? field(x, "manga_mangadb_id") || field(x, "series_mangadb_id") : field(x, "series_animedb_id")),
      status: statuses[field(x, "my_status").toLowerCase()] ?? "",
      progress: Number(field(x, manga ? "my_read_chapters" : "my_watched_episodes")) || 0,
      progressVolumes: manga ? Number(field(x, "my_read_volumes")) || 0 : undefined,
      // Cards compare scores out of 100.
      score: Number(field(x, "my_score")) * 10 || null,
      notes: decode(field(x, "my_comments").replace(/<[^>]*>/g, " ")).trim() || null,
      startedAt: date(field(x, "my_start_date")),
      completedAt: date(field(x, "my_finish_date")),
    }
  }).filter(e => e.id > 0 && e.status)
  return { name: field(xml, "user_name") || "You", anime: read("anime"), manga: read("manga") }
}

/** The files as MyAnimeList gives them, packed or not. Anime and manga come separately. Null if one is not an export. */
export async function readExports(files: Iterable<Blob>): Promise<MalList | null> {
  const lists: MalList[] = []
  for (const file of files) {
    const [a, b] = new Uint8Array(await file.slice(0, 2).arrayBuffer())
    const text = await (a === 0x1f && b === 0x8b
      ? new Response(file.stream().pipeThrough(new DecompressionStream("gzip"))) : file).text().catch(() => "")
    const list = parseExport(text)
    if (!list) return null
    lists.push(list)
  }
  if (!lists.length) return null
  const all = (kind: "anime" | "manga") => [...new Map(lists.flatMap(l => l[kind]).map(e => [e.id, e])).values()]
  return { name: lists[0].name, anime: all("anime"), manga: all("manga") }
}

export type Outcome = "finished" | "watching" | "paused" | "dropped";
export type Season = "winter" | "spring" | "summer" | "fall";
export type FormatKey = "TV" | "Movies" | "OVAs" | "ONAs" | "Specials" | "Manga" | "Light novels" | "One-shots";
export type Kind = "anime" | "manga";

export interface Anime {
  id: number; // 0 when hidden, so it has no link
  kind: Kind;
  title: string;
  cover: string;
  color: string | null;
  format: FormatKey;
  releaseYear: number | null;
  totalEpisodes: number | null;
  /** Null when a later year changed it, so nothing says where this year ended. */
  progress: number | null;
  /** Episodes out so far while it airs. Null when finished or unknown, as for manga. */
  released: number | null;
  releasing: boolean;
  episodesInYear: number;
  outcome: Outcome;
  finishedMonth: number | null; // 1-12, only when finished in the year
  score: number | null; // 1-100
  meanScore: number | null;
  popularity: number | null;
  label?: string; // "Manga", "Light novel" or "One-shot" on a card that also shows anime
}
// For manga, totalEpisodes, progress and episodesInYear hold chapters.

export interface StudioPick { name: string; count: number; average: number | null; favourite: boolean; shows: Anime[] }

export interface Note { anime: Anime; text: string; side: "better" | "mid" | "worse" | "rest" /* unscored */ }

export interface VoicePick { id: number; name: string; image: string; shows: number; roles: { id: number; character: string; image: string; anime: Anime }[] }

export type Card =
  | { id: "opening"; name: string; year: number; covers: Anime[]; undated: number; mixed?: boolean; bare?: boolean /* AniList could not be reached, so some covers and details are missing */ }
  | { id: "damage"; kind: Kind; undated?: number; partial?: boolean /* say "at least" */; volumes?: number; total: number; outcomes: Record<Outcome, number>; stopped?: boolean /* say "stopped" for paused: AniDB does not tell it from dropped */; formats: { key: FormatKey; count: number }[]; episodes: number; hours: number }
  | { id: "seasons"; kind: Kind; best: Season | null; seasons: Record<Season, Anime[]>; bestMonth: { month: number; count: number } | null }
  | { id: "type"; kind: Kind; total: number; genres: { name: string; count: number }[]; tropes: { name: string; count: number }[] }
  | { id: "studios"; top: StudioPick[] /* most watched first, up to 3 */; best: string | null /* name of the highest scored */ }
  | { id: "haul"; anime: Anime; days: number; started: string; finished: string /* YYYY-MM-DD */ }
  | { id: "faves"; characters: { id: number; name: string; image: string; from: Anime }[] /* up to 6 */; anime: Anime[] /* up to 6 */ }
  | { id: "voice"; top: VoicePick[] /* up to 3, most anime first */ }
  | { id: "manga"; total: number; chapters: number; partial: boolean /* say "at least" */; top: Anime[] /* up to 6, most chapters this year first */; first: boolean /* more manga than anime */ }
  | { id: "digging"; year: number; newer: number; older: number; shows: Anime[] /* older ones, oldest first, up to 8 */; waited: { anime: Anime; days: number; since: string /* YYYY-MM-DD */ } | null /* longest on the list before starting */ }
  | { id: "binge"; date: string /* YYYY-MM-DD local */; episodes: number; minutes: number; shows: { anime: Anime; episodes: number }[] /* that day, most first, up to 6 */ }
  | { id: "gem"; anime: Anime }
  | { id: "fight"; above: Anime | null; below: Anime | null }
  | { id: "dropped"; total: number; shows: Anime[] }
  | { id: "notes"; mixed?: boolean; notes: Note[] }
  | { id: "shelf"; top: Anime[] /* 3 to 5, best first */; tied: Anime[] /* everything sharing the top score, up to 12; empty when there is one winner */; duels: [Anime, Anime][] /* 3 pairs with close but different scores, in random-looking order, or empty */ }
  | { id: "close"; from: number /* place of the first one */; shows: Anime[] /* the next best after the shelf, 3 to 10 */ }
  | { id: "later"; year: number; total: number /* added this year, already out, never started */; more: boolean /* say "at least" */; shows: Anime[] /* up to 12 */ }
  | { id: "next"; year: number; isCurrentYear: boolean; shows: Anime[]; total: number }
  | { id: "upcoming"; year: number /* the coming year */; total: number; shows: { anime: Anime; month: number | null; day: number | null }[] /* soonest first, no month last, up to 12 */ }
  | { id: "share"; summary: Summary };

export interface Summary {
  kind: Kind; // for manga, episodes holds chapters and hours is 0
  name: string; year: number; total: number; episodes: number; hours: number;
  genre: string | null; season: Season | null;
  top: { title: string; cover: string; color: string | null }[];
  defend: { title: string; you: number; everyone: number } | null;
  partial?: boolean; // say "at least"
  manga?: { total: number; chapters: number; partial: boolean }; // read next to anime
  most?: { kind: Kind; title: string; cover: string; count: number }[]; // up to 2 with the most episodes or chapters, not in top
}

export interface Recap { kind: Kind; name: string; year: number; cards: Card[]; years: { year: number; count: number }[];
  /** Loads voice actors, themes, binge and planned titles. Called once the visitor moves past the first card. */
  more?: (onUpdate: (r: Recap) => void) => Promise<void> }

export type Progress =
  | { step: "list" }
  | { step: "history"; entries: number }
  | { step: "waiting"; until: number /* epoch ms */ };

export type RecapError = { kind: "not-found" } | { kind: "empty-year"; year: number; years: { year: number; count: number }[] } | { kind: "offline" };

/** Implemented in src/lib/index.ts
 * loadRecap(name, year, { onProgress, signal }): Promise<Recap>
 *   rejects with RecapFailure (has .error: RecapError). recap.more(onUpdate) can call back three times.
 * encodeSummary(summary): string and decodeSummary(fragment): Summary | null
 */
export interface LoadOptions { includeNSFW?: boolean; onProgress?: (p: Progress) => void; signal?: AbortSignal }

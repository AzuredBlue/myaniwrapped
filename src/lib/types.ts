export type Outcome = "finished" | "watching" | "paused" | "dropped";
export type Season = "winter" | "spring" | "summer" | "fall";
export type FormatKey = "TV" | "Movies" | "OVAs" | "ONAs" | "Specials" | "Manga" | "Light novels" | "One-shots";
export type Kind = "anime" | "manga";

export interface Anime {
  id: number;
  title: string;
  cover: string;
  color: string | null;
  format: FormatKey;
  releaseYear: number | null;
  totalEpisodes: number | null;
  /** Null when a later year changed it, so nothing says where this year ended. */
  progress: number | null;
  episodesInYear: number;
  outcome: Outcome;
  finishedMonth: number | null; // 1-12, only when finished in the year
  score: number | null; // 1-100
  meanScore: number | null;
  popularity: number | null;
  author?: string | null; // manga only
  label?: string; // "Manga", "Light novel" or "One-shot" on a card that also shows anime
}
// For manga, totalEpisodes, progress and episodesInYear hold chapters.

export interface StudioPick { name: string; count: number; average: number | null; favourite: boolean; shows: Anime[] }

export interface Note { anime: Anime; text: string; side: "better" | "worse" | "rest" }

export type Card =
  | { id: "opening"; name: string; year: number; covers: Anime[]; undated: number; mixed?: boolean }
  | { id: "damage"; kind: Kind; partial?: boolean /* say "at least" */; volumes?: number; total: number; outcomes: Record<Outcome, number>; formats: { key: FormatKey; count: number }[]; episodes: number; hours: number }
  | { id: "seasons"; kind: Kind; best: Season | null; seasons: Record<Season, Anime[]>; bestMonth: { month: number; count: number } | null }
  | { id: "type"; kind: Kind; total: number; genres: { name: string; count: number }[]; tropes: { name: string; count: number }[] }
  | { id: "studios"; most: StudioPick; best: StudioPick | null }
  | { id: "haul"; anime: Anime; days: number; started: string; finished: string /* YYYY-MM-DD */ }
  | { id: "faves"; characters: { name: string; image: string; from: Anime }[]; anime: Anime[] }
  | { id: "voice"; name: string; image: string; shows: number; tied: string[]; roles: { character: string; image: string; anime: Anime }[] }
  | { id: "manga"; total: number; finished: number; chapters: number; partial: boolean /* say "at least" */; best: Anime | null; covers: Anime[]; first: boolean /* more manga than anime */ }
  | { id: "digging"; year: number; newer: number; older: number; oldest: Anime }
  | { id: "binge"; date: string /* YYYY-MM-DD local */; episodes: number; top: { anime: Anime; episodes: number } }
  | { id: "gem"; anime: Anime }
  | { id: "fight"; above: Anime | null; below: Anime | null }
  | { id: "dropped"; total: number; shows: Anime[] }
  | { id: "notes"; mixed?: boolean; notes: Note[] }
  | { id: "shelf"; top: Anime[] }
  | { id: "next"; year: number; isCurrentYear: boolean; shows: Anime[]; total: number }
  | { id: "share"; summary: Summary };

export interface Summary {
  kind: Kind; // for manga, episodes holds chapters and hours is 0
  name: string; year: number; total: number; episodes: number; hours: number;
  genre: string | null; season: Season | null;
  top: { title: string; cover: string; color: string | null }[];
  defend: { title: string; you: number; everyone: number } | null;
  partial?: boolean; // say "at least"
  manga?: { total: number; chapters: number; partial: boolean }; // read next to anime
}

export interface Recap { kind: Kind; name: string; year: number; cards: Card[]; years: { year: number; count: number }[];
  /** Loads the voice actor, themes and binge. Called once the visitor moves past the first card. */
  more?: (onUpdate: (r: Recap) => void) => Promise<void> }

export type Progress =
  | { step: "list" }
  | { step: "history"; entries: number }
  | { step: "waiting"; until: number /* epoch ms */ };

export type RecapError = { kind: "not-found" } | { kind: "empty-year"; year: number; years: { year: number; count: number }[] } | { kind: "offline" };

/** Implemented in src/lib/index.ts
 * loadRecap(name, year, { onProgress, signal }): Promise<Recap>
 *   rejects with RecapFailure (has .error: RecapError). recap.more(onUpdate) can call back twice.
 * encodeSummary(summary): string and decodeSummary(fragment): Summary | null
 */
export interface LoadOptions { onProgress?: (p: Progress) => void; signal?: AbortSignal }

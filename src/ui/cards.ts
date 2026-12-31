import type { Answers } from "./questions"
import { extras } from "./extras"
import type { Card, Anime, Note } from "../lib/types"
import { box, p, heading, el, cover, push, title, button, count, small } from "./dom"
import { fightImage, save } from "./images"

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
const dateText = (date: Date, opts: Intl.DateTimeFormatOptions) => date.toLocaleDateString("en-US", opts)
import { shape, theme, type Shape } from "./theme"
function progress(a: Anime) {
  const bar = box("bar" + (!a.totalEpisodes ? " open" : ""))
  const fill = el("i")
  fill.style.width = (a.totalEpisodes ? Math.min(100, (a.progress / a.totalEpisodes) * 100) : 100) + "%"
  bar.append(fill)
  return bar
}
function featured(a: Anime, kind: Shape) {
  return box("featured", shape(kind), cover(a))
}
function hero(n: number, label: string, kind: Shape) {
  const number = el("strong", "total", String(n))
  number.style.setProperty("--digits", String(number.textContent!.length))
  return box("hero", shape(kind), box("num", number, label))
}
export function notesView(notes: Note[]) {
  const content: HTMLElement[] = []
  for (const side of ["better", "worse", "rest"] as const) {
    const group = notes.filter((n) => n.side === side)
    if (!group.length) continue
    const section = box("group")
    content.push(section)
    const h = heading({ better: "for the better…", worse: "or the worse…", rest: "and the rest…" }[side])
    h.className = side
    section.append(h)
    for (const { anime: a, text } of group)
      section.append(
        box(
          "nt " + side,
          cover(a),
          box("", p(text, "hand"), title(a), p(a.score ? "You gave it " + a.score : "Unscored", "small")),
        ),
      )
  }
  return content
}
function fightRow(a: Anime) {
  const gap = a.score! - a.meanScore!
  const score = (label: string, n: number) =>
    box("score", el("strong", n === 100 ? "hundred" : "", String(n)), label)
  const row = box(
    "take",
    title(a),
    box(
      "duel",
      featured(a, gap > 0 ? "cookie" : "burst"),
      box(
        "result",
        box("scores", score("you", a.score!), score("everyone", a.meanScore!)),
        p(Math.abs(gap) + (gap > 0 ? " above" : " below") + " everyone", "delta"),
      ),
    ),
  )
  theme(row, gap > 0 ? 250 : 25)
  return row
}
export function renderCard(
  body: HTMLElement,
  c: Exclude<Card, { id: "share" }>,
  name: string,
  year: number,
  reveal: () => void,
  hue: number,
  manga: boolean,
  answers: Answers,
) {
  const kind = manga ? "manga" : "anime"
  const unit = manga ? "chapter" : "episode"
  const verb = manga ? "read" : "watched"
  const add = (...nodes: Node[]) => body.append(...nodes)
  switch (c.id) {
    case "opening": {
      const wall = box("wall", ...c.covers.slice(0, 6).map((a) => cover(a)))
      add(box("art", shape("cookie"), c.covers.length ? wall : el("strong", "year", String(year))))
      const h1 = el("h1", "", c.name + "’s", el("br"), String(year))
      h1.style.setProperty("--length", String(c.name.length + 2))
      add(
        h1,
        p(
          "Everything you " +
            verb +
            ", whenever it came out." +
            (c.undated
              ? " " + c.undated + " undated " + kind + " " + (c.undated === 1 ? "is" : "are") + " left out."
              : ""),
          "small",
        ),
      )
      break
    }
    case "damage": {
      add(heading("You " + verb), hero(c.total, kind, "sunny"))
      const groups = box("legend")
      for (const key of ["finished", "watching", "paused", "dropped"] as const) {
        const n = c.outcomes[key]
        if (!n) continue
        const icon =
          key === "dropped"
            ? el("i")
            : shape(key === "finished" ? "sunny" : key === "watching" ? "clover" : "soft")
        groups.append(box(key, icon, el("b", "", String(n)), key === "watching" ? "still going" : key))
      }
      add(
        groups,
        box("fm", ...c.formats.map((f) => box("", el("strong", "", String(f.count)), f.key))),
        p(
          manga
            ? (c.partial ? "At least " : "") +
                count(c.episodes, "chapter") +
                (c.volumes ? ", " + count(c.volumes, "volume") : "")
            : count(c.episodes, "episode") + ", about " + count(c.hours, "hour"),
          "lead",
        ),
      )
      break
    }
    case "seasons":
      add(heading(c.best ? cap(c.best) + " was your season" : "You kept a steady pace"))
      for (const [season, shows] of Object.entries(c.seasons)) {
        const row = box("season")
        const pile = shows.slice(0, 12)
        pile.forEach((a, i) => {
          const art = cover({ ...a, cover: small(a.cover) })
          art.style.setProperty("--position", String(i / Math.max(1, pile.length - 1)))
          art.style.left =
            "min(" + i * 61 + "px, (100% - var(--poster)) * " + i / Math.max(1, pile.length - 1) + ")"
          row.append(art)
        })
        add(
          box(
            "cour" + (c.best === season ? " best" : ""),
            el("p", "", el("b", "", cap(season)), " " + shows.length + " finished"),
            row,
          ),
        )
      }
      if (c.bestMonth)
        add(
          p(
            dateText(new Date(year, c.bestMonth.month - 1, 1), { month: "long" }) +
              " alone: " +
              c.bestMonth.count +
              " finished.",
          ),
        )
      break
    case "type":
      add(heading("You had a type"))
      for (const g of c.genres) {
        const bar = box("pill")
        bar.style.width = (g.count / c.genres[0].count) * 100 + "%"
        const row = box(
          "genre" + (g.count === c.genres[0].count && g.count !== c.genres[1]?.count ? " highest" : ""),
          bar,
          el("b", "", g.name),
          el("span", "", String(g.count)),
        )
        row.setAttribute("aria-label", g.name + ", " + g.count + " of " + c.total)
        add(row)
      }
      if (c.tropes?.length) add(box("tropes", ...c.tropes.map((t) => el("span", "", t.name + " " + t.count))))
      break
    case "studios":
    case "haul":
    case "faves":
    case "voice":
    case "manga":
      extras(c, body)
      break
    case "digging": {
      add(
        heading(
          c.older > c.newer
            ? "Most of your " + year + " wasn’t from " + year
            : c.older === c.newer
              ? "Old and new in " + year
              : "You kept up with " + year,
        ),
      )
      const age = year - c.oldest.releaseYear!
      const bar = box("comparison")
      for (const [n, label] of [
        [c.older, "older"],
        [c.newer, "new"],
      ] as const) {
        if (!n) continue
        const side = box("", String(n) + " " + label)
        side.style.flexGrow = String(n)
        bar.append(side)
      }
      add(
        featured(c.oldest, "soft"),
        title(c.oldest),
        p(
          age > 0
            ? age + " year" + (age === 1 ? "" : "s") + " before you watched it."
            : "Released in " + c.oldest.releaseYear + ".",
          "lead",
        ),
        bar,
      )
      break
    }
    case "binge": {
      add(
        heading("One more episode"),
        box("marathon", hero(c.episodes, "episodes", "burst"), cover(c.top.anime)),
      )
      const day = dateText(new Date(c.date + "T12:00:00"), { weekday: "long", month: "long", day: "numeric" })
      const top = c.top
      add(p(day + ". " + top.episodes + " episodes of " + top.anime.title + ".", "lead"))
      break
    }
    case "gem": {
      const a = c.anime
      add(
        featured(a, "soft"),
        heading("Hardly anyone’s here"),
        title(a),
        p(
          "You gave it " +
            a.score +
            ". Only " +
            a.popularity!.toLocaleString("en-US") +
            " people have it on their list." +
            (c.mostPopular
              ? " " + c.mostPopular.title + " has " + c.mostPopular.popularity?.toLocaleString("en-US") + "."
              : ""),
        ),
      )
      break
    }
    case "fight": {
      let canvas = fightImage(c, name, year, hue, answers.stance)
      add(el("h1", "", "Fight me"))
      for (const a of [c.above, c.below]) if (a) add(fightRow(a))
      const votes = ["I stand by it", "OK, maybe not"].map((label, i) =>
        button(
          label,
          () => {
            answers.stance = i === 0
            mark()
            canvas = fightImage(c, name, year, hue, answers.stance)
          },
          "alt",
        ),
      )
      function mark() {
        votes.forEach((v, i) => v.setAttribute("aria-pressed", String(answers.stance === (i === 0))))
      }
      mark()
      add(
        box("actions", ...votes),
        button("Share this one", () => save(canvas, "fight-me")),
      )
      break
    }
    case "dropped":
    case "next": {
      const dropped = c.id === "dropped"
      add(
        heading(
          dropped
            ? "It’s not you. It’s " + unit + " " + c.shows[0].progress + "."
            : c.isCurrentYear
              ? "Next time, in " + (c.year + 1) + "…"
              : "Left for next time",
        ),
      )
      if (!dropped && c.isCurrentYear) add(p("You’re still in the middle of these."))
      for (const a of c.shows) {
        const description = dropped
          ? "stopped at " + unit + " " + a.progress
          : cap(unit) + " " + a.progress + (a.totalEpisodes ? " of " + a.totalEpisodes : "")
        add(box("dr", cover(a), box("", title(a), p(description), progress(a))))
      }
      if (dropped) {
        add(p(c.total + " dropped this year. No hard feelings."))
      } else {
        const seen = c.shows.reduce((n, a) => n + a.episodesInYear, 0)
        add(
          p(
            count(seen, unit) +
              " this year" +
              (c.isCurrentYear ? ", and you aren’t done." : "."),
            "lead",
          ),
        )
      }
      break
    }
    case "notes":
      add(
        heading("You had things to say for these " + kind + "…"),
        box("covered", ...c.notes.slice(0, 3).map((n) => cover(n.anime))),
        push(),
        button("Reveal my notes", reveal),
        p(
          "These are the notes on your AniList entries. They stay out of anything you share unless you add one.",
          "small",
        ),
      )
      break
    case "shelf": {
      const winner = c.top[0]
      const caption = (a: Anime) => box("caption", title(a), el("strong", "", String(a.score)))
      add(
        heading("The ones that stayed"),
        featured(winner, "cookie"),
        caption(winner),
        box("runners", ...c.top.slice(1).map((a) => box("", cover(a), caption(a)))),
      )
      break
    }
  }
}

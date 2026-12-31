import type { Card, Anime, StudioPick } from "../lib/types"
import { box, el, cover, p, heading, title, button, popup, count, number } from "./dom"
import { shape, polygon, type Shape } from "./theme"

type Extra = Extract<Card, { id: "studios" | "haul" | "faves" | "voice" | "manga" }>

function covers(shows: Anime[], named = false) {
  return box("mini", ...shows.slice(0, 3).map((a) => (named ? box("loved", cover(a), title(a)) : cover(a))))
}
function portrait(name: string, url: string, kind?: Shape) {
  const img = el("img", "portrait")
  img.alt = name
  const src = url
  if (src) img.src = src
  const holder = box("portrait", name.slice(0, 1))
  img.onload = () => holder.replaceChildren(img)
  if (kind) holder.style.clipPath = polygon(kind)
  return holder
}
function studio(s: StudioPick, label: string) {
  const block = box(
    "studio",
    p(label),
    el("h3", "", s.name),
    p(
      s.count + " anime" + (s.average != null ? ", " + Number(s.average.toFixed(1)) + " average" : ""),
      "lead",
    ),
  )
  if (s.favourite) block.append(box("favourite", shape("sunny"), "One of your favorites"))
  block.append(covers(s.shows))
  return block
}
export function extras(c: Extra, body: HTMLElement) {
  switch (c.id) {
    case "studios": {
      const same = c.best?.name === c.most.name || (!c.best && c.most.average != null)
      const rows = box("rows", studio(c.most, same ? "Most watched and highest scored" : "Most watched"))
      if (c.best && !same) rows.append(studio(c.best, "Highest scored"))
      body.append(heading("Studios that delivered"), rows)
      break
    }
    case "haul": {
      const date = (s: string) =>
        new Date(s + "T12:00:00").toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
        })
      const days = el("strong", "", String(c.days))
      days.style.setProperty("--digits", String(String(c.days).length))
      body.append(
        heading("Finally."),
        box("rows", box("duration", date(c.started), days, "days", p(date(c.finished))), cover(c.anime)),
        title(c.anime),
      )
      break
    }
    case "faves": {
      const rows = box("rows")
      const shapes: Shape[] = ["cookie", "clover", "sunny"]
      if (c.characters.length)
        rows.append(
          box(
            "people",
            ...c.characters.map(({ name, image, from }, i) =>
              box("", portrait(name, image, shapes[i]), el("b", "", name), title(from)),
            ),
          ),
        )
      if (c.anime.length) rows.append(covers(c.anime, true))
      body.append(heading("Still a fave"), rows)
      break
    }
    case "voice": {
      const actor = box(
        "actor",
        portrait(c.name, c.image, "sunny"),
        box("", el("h3", "", c.name), p(c.shows + " anime", "lead")),
      )
      const roles = box(
        "roles",
        ...c.roles.map((r) => {
          const b = button("", () => popup(cover(r.anime), p(r.anime.title)), "role")
          b.append(portrait(r.character, r.image), box("", el("b", "", r.character), title(r.anime)))
          return b
        }),
      )
      body.append(heading("You heard this voice everywhere"), box("rows", actor, roles))
      if (c.tied.length) body.append(p("Tied with " + c.tied.join(", ") + "."))
      break
    }
    case "manga": {
      const rows = box("rows", box("pageCount", el("strong", "", number(c.total)), "manga"))
      const best = c.best
      if (best)
        rows.append(
          box(
            "bestBook",
            cover(best),
            title(best),
            p(best.author ?? ""),
            p("You gave it " + best.score + "."),
          ),
        )
      else if (c.covers.length) rows.append(covers(c.covers))
      body.append(
        heading(c.first ? "You read" : "Meanwhile, on paper…"),
        rows,
        p(
          [
            c.finished ? number(c.finished) + " finished" : "",
            c.chapters ? (c.partial ? "at least " : "") + count(c.chapters, "chapter") : "",
          ]
            .filter(Boolean)
            .join(", ")
            .replace(/^at/, "At") + (c.finished || c.chapters ? "." : ""),
          "lead",
        ),
      )
      break
    }
  }
}

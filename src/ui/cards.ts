import { badge, type Answers } from "./questions"
import { extras } from "./extras"
import type { Card, Anime, Note } from "../lib/types"
import { popup, box, p, heading, el, cover, push, scroller, title, longest, button } from "./dom"
import { fightImage, save } from "./images"
import { shape, theme, type Shape } from "./theme"
function noteRow({ anime: a, text, side }: Note, i: number) {
  const long = text.length > 220 || text.split("\n").length > 5
  const score = () => (a.score ? badge(a.score, sides[side].shape) : "")
  const picture = box("frame", cover(a), score())
  picture.firstElementChild!.setAttribute("data-flip", "note" + a.id)
  const gave = a.score ? "You gave it " + a.score : "Unscored"
  const read = () => {
    const words = p(text, "hand")
    const sheet = box("sheetNote", box("frame", cover(a), score()), box("", title(a), p(gave, "small")))
    popup(sheet, scroller(words))
    document.querySelector("dialog")!.classList.add("noteDialog")
    theme(document.querySelector("dialog")!, sides[side].hue ?? Number(getComputedStyle(document.body).getPropertyValue("--h")))
  }
  const row = box(
    "nt " + side,
    picture,
    box(
      "bubble",
      p(text, "hand" + (long ? " long" : "")),
      ...(long ? [button("Read it all", read, "more")] : []),
      box("about", title(a), el("span", "small", gave)),
    ),
  )
  row.style.setProperty("--i", String(i))
  if (sides[side].hue !== undefined) theme(row, sides[side].hue)
  return row
}
const sides: Record<Note["side"], { words: string; shape: Shape; hue?: number }> = {
  better: { words: "for the better…", shape: "sunny", hue: 250 },
  mid: { words: "somewhere in the middle…", shape: "clover", hue: 85 },
  worse: { words: "or the worse…", shape: "burst", hue: 25 },
  rest: { words: "and the rest…", shape: "soft" },
}
export function notesView(notes: Note[]) {
  let i = 0
  const groups = (["better", "mid", "worse", "rest"] as const).flatMap((side) => {
    const group = notes.filter((n) => n.side === side)
    if (!group.length) return []
    const h = heading(sides[side].words)
    h.className = "pop"
    h.style.setProperty("--i", String(i++))
    return [box("group " + side, h, ...group.map((n) => noteRow(n, i++)))]
  })
  const said = box("said", ...groups)
  said.tabIndex = -1 // Firefox adds a stop for anything that scrolls, but the arrow keys already move it
  return [said]
}
function fightRow(a: Anime, side: "above" | "below", answers: Answers, voted: () => void, asked: boolean) {
  const you = a.score!,
    everyone = a.meanScore!,
    gap = you - everyone
  const score = (label: string, n: number, cls: string) => box("score " + cls, el("strong", "", String(n)), label)
  const line = box("gap", el("i"), box("dot"), box("dot you"))
  line.setAttribute("aria-hidden", "true")
  line.style.setProperty("--you", String(you))
  line.style.setProperty("--them", String(everyone))
  const picture = cover(a)
  if (asked) picture.dataset.flip = "quiz"
  const votes = ["I stand by it", "OK, maybe not"].map((label, i) =>
    button(
      label,
      () => {
        answers.stance[side] = i === 0
        mark()
        voted()
      },
      "alt",
    ),
  )
  const actions = box("actions", ...votes)
  actions.setAttribute("role", "group")
  actions.setAttribute("aria-label", a.title)
  const row = box(
    "take pop " + side,
    title(a),
    box(
      "duel",
      box("frame", shape(gap > 0 ? "cookie" : "burst"), picture),
      box(
        "result",
        box("scores", score("you", you, "mine"), score("everyone", everyone, "theirs")),
        line,
        p(Math.abs(gap) + (gap > 0 ? " above" : " below") + " average", "delta"),
      ),
    ),
    actions,
  )
  function mark() {
    votes.forEach((v, i) => v.setAttribute("aria-pressed", String(answers.stance[side] === (i === 0))))
    row.classList.toggle("proud", answers.stance[side] === true)
    row.classList.toggle("unsure", answers.stance[side] === false)
  }
  mark()
  theme(row, gap > 0 ? 250 : 25)
  row.style.setProperty("--i", side === "above" ? "1" : "3")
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
  const add = (...nodes: Node[]) => body.append(...nodes)
  switch (c.id) {
    case "opening":
    case "damage":
    case "manga":
    case "seasons":
    case "type":
    case "studios":
    case "haul":
    case "digging":
    case "binge":
    case "faves":
    case "voice":
    case "gem":
    case "dropped":
    case "close":
    case "later":
    case "upcoming":
    case "next":
      extras(c, body, year, manga)
      break
    case "fight": {
      const draw = () => fightImage(c, name, year, hue, answers.stance)
      let canvas = body.isConnected ? draw() : undefined
      const voted = () => (canvas = draw())
      const takes = box("takes")
      for (const side of ["above", "below"] as const) {
        const a = c[side]
        if (a) takes.append(fightRow(a, side, answers, voted, a === (c.above ?? c.below)))
      }
      add(el("h1", "", "Fight me"), takes, button("Share this one", () => save(canvas ?? draw(), "fight-me")))
      break
    }
    case "notes": {
      if (answers.results.has("notes")) {
        add(...notesView(c.notes))
        break
      }
      const fan = c.notes.slice(0, 5).map((n, i) => {
        const picture = cover(n.anime)
        picture.classList.add("pop")
        picture.dataset.flip = "note" + n.anime.id
        picture.style.setProperty("--i", String(i))
        return picture
      })
      const covered = box("covered", shape("cookie"), ...fan)
      covered.style.setProperty("--n", String(fan.length))
      add(
        heading("You had things to say for these " + (c.mixed ? "titles" : kind) + "…"),
        covered,
        push(),
        button("Reveal my notes", reveal),
        p(
          "They stay out of anything you share unless you add one.",
          "small",
        ),
      )
      break
    }
    case "shelf": {
      const tie = c.tied.length > 5
      const shows = tie ? c.tied : c.top
      const all = shows.every((a) => a.score === shows[0].score)
      const list = el("ol", "podium" + (tie ? " crowd" : ""))
      const rank = (a: Anime) => shows.findIndex((b) => b.score === a.score) + 1
      list.style.setProperty("--n", String(shows.length))
      list.dataset.first = String(shows.filter((a) => rank(a) === 1).length)
      shows.forEach((a, i) => {
        const n = rank(a)
        const place = el(
          "li",
          "place pop",
          box("frame", ...(n === 1 && !tie ? [shape("cookie")] : []), cover(a), badge(a.score!, n === 1 ? "sunny" : "clover")),
          ...(tie ? [] : [el("strong", "rank", String(n))]),
          title(a),
        )
        place.dataset.rank = String(n)
        place.style.setProperty("--word", longest(a.title))
        // The winner lands last.
        place.style.setProperty("--i", String(tie ? i : (shows.length - 1 - i) * 2))
        list.append(place)
      })
      add(heading("Your top " + shows.length + " of " + year))
      if (all) add(p((tie ? (shows.length === 12 ? "At least " : "") + shows.length + " titles, all " : "All ") + shows[0].score + " out of 100.", "lead"))
      add(list)
      break
    }
  }
}

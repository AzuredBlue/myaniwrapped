import type { Anime, Card } from "../lib/types"
import { box, button, cover, coverButton, el, heading, p, title } from "./dom"
import { places, shape, still } from "./theme"

const verdict = (guess: number, real: number) =>
  guess === real ? "Exactly right." : "You guessed " + guess + ". Everyone said " + real + "."

type Places = Map<string, DOMRect>
export class Answers {
  results = new Map<string, string>()
  /** I stand by it (true) or OK, maybe not (false), per title. */
  stance: { above?: boolean; below?: boolean } = {}
  private order?: string[]
  private rounds: boolean[] = []
  /** Asks again if the numbers behind an answer were corrected. */
  forget(id: Card["id"]) {
    this.results.delete(id)
    if (id === "shelf") this.rounds = []
    if (id === "fight") this.stance = {}
    if (id === "type") this.order = undefined
  }
  /** Moves on without answering. Rounds already played still count. */
  skip(id: Card["id"]) {
    if (!this.results.has(id)) this.results.set(id, id === "shelf" ? this.score() : "")
  }
  private score() {
    const { length } = this.rounds
    return length ? "You got " + this.rounds.filter(Boolean).length + " of " + length + " right." : ""
  }
  ask(body: HTMLElement, c: Card, done: (from: Places) => void, say: (text: string) => void) {
    if (this.results.has(c.id)) return false
    const finish = (answer: string) => {
      this.results.set(c.id, answer)
      done(places(body))
    }
    if (c.id === "type" && c.genres.length >= 3 && c.genres[0].count !== c.genres[1].count)
      this.genre(body, c, finish)
    else if (c.id === "fight") this.crowd(body, (c.above ?? c.below)!, finish)
    else if (c.id === "shelf" && c.duels.length) this.duel(body, c.duels, finish, say)
    else return false
    const page = body.parentElement!
    page.classList.remove(c.id)
    page.classList.add("question", c.id + "Quiz")
    return true
  }
  private genre(body: HTMLElement, c: Extract<Card, { id: "type" }>, finish: (answer: string) => void) {
    const names = c.genres.slice(0, 3).map((g) => g.name),
      best = names[0]
    // Kept, so leaving and coming back shows the same question.
    this.order ??= names
      .map((name) => [Math.random(), name] as const)
      .sort((a, b) => a[0] - b[0])
      .map(([, name]) => name)
    const choices = this.order.map((name, i) => {
      const b = button(name, () => {
        const right = name === best
        const answer = right ? "You know yourself." : "You said " + name + ". Your list says " + best + "."
        for (const other of choices) {
          other.disabled = true
          other.classList.add(other.dataset.flip === best ? "right" : other === b ? "wrong" : "other")
        }
        // Next during this moment shows the answer at once.
        this.results.set("type", answer)
        // Leaving during this moment slides the old page out, so it is still there but no longer last.
        setTimeout(() => body.isConnected && body.parentElement!.matches(":last-child") && finish(answer), still.matches ? 0 : right ? 420 : 800)
      }, "choice pop")
      b.dataset.flip = name
      const word = el("span", "", name)
      word.dataset.flip = name + "#"
      b.replaceChildren(word)
      b.style.setProperty("--i", String(i + 1))
      return b
    })
    body.append(
      heading("Guess your top " + (c.kind === "manga" ? "manga " : "") + "genre"),
      box("rows", ...choices),
    )
  }

  private crowd(body: HTMLElement, a: Anime, finish: (answer: string) => void) {
    const slider = el("input")
    slider.type = "range"
    slider.min = "0"
    slider.max = "100"
    slider.value = "50"
    slider.setAttribute("aria-label", "Guess everyone’s score")
    const dial = shape("cookie"),
      guess = el("output", "", "50")
    slider.oninput = () => {
      guess.value = slider.value
      dial.style.rotate = (Number(slider.value) - 50) * 3.6 + "deg"
      slider.style.setProperty("--at", slider.value + "%")
    }
    slider.style.setProperty("--at", "50%")
    const picture = cover(a)
    picture.dataset.flip = "quiz"
    body.append(
      heading("What did everyone else give it?"),
      box(
        "rows",
        box("asked pop", picture, box("", title(a), p("You gave it " + a.score + ".", "lead"))),
        box("guess", box("dial", dial, guess), slider),
      ),
      button("Show me", () => finish(verdict(Number(slider.value), a.meanScore!))),
    )
  }

  private duel(body: HTMLElement, duels: [Anime, Anime][], finish: (answer: string) => void, say: (text: string) => void) {
    const round = this.rounds.length,
      pair = duels[round],
      last = round === duels.length - 1
    const dots = box(
      "dots",
      ...duels.map((_, i) => {
        const played = this.rounds[i]
        return box(played === undefined ? (i === round ? "now" : "") : played ? "hit" : "miss", shape(played === false ? "burst" : "sunny"))
      }),
    )
    dots.setAttribute("role", "img")
    dots.setAttribute("aria-label", "Round " + (round + 1) + " of " + duels.length)
    const result = p("Tap the one you gave the higher score.", "lead outcome")
    const sides = pair.map((a, i) => {
      const other = pair[1 - i]
      const pickIt = coverButton(a, () => {
        if (this.rounds.length > round) return
        const right = a.score! > other.score!
        this.rounds.push(right)
        // The game is over now, even if the results are never opened from here.
        if (last) this.results.set("shelf", this.score())
        const text = (right ? "Right, " : "No, it was the other one, ") + "by " + Math.abs(a.score! - other.score!) + "."
        result.textContent = text
        say(text + " " + pair.map((x) => x.title + " " + x.score).join(", "))
        dots.children[round].className = right ? "hit" : "miss"
        sides.forEach((side, j) => {
          const b = side.firstElementChild!.firstElementChild as HTMLButtonElement
          b.disabled = true
          side.classList.add(pair[j].score! > pair[1 - j].score! ? "higher" : "lower")
          side.firstElementChild!.append(badge(pair[j].score!, j === i && !right ? "burst" : "sunny"))
        })
        arena.classList.add(right ? "won" : "lost")
        go.classList.remove("waiting")
        go.disabled = false
        go.focus({ preventScroll: true })
      })
      const side = box("side pop", box("frame", pickIt), title(a))
      side.style.setProperty("--i", String(i * 2))
      return side
    })
    const or = box("or pop", shape("burst"), el("b", "", "or"))
    or.style.setProperty("--i", "3")
    const arena = box("arena", sides[0], or, sides[1])
    const go = button(last ? "See the results" : "Next round", () => {
      if (last) return finish(this.score())
      body.replaceChildren()
      this.duel(body, duels, finish, say)
      body.focus({ preventScroll: true })
    }, "btn waiting")
    go.disabled = true
    body.append(heading("Which did you score higher?"), dots, arena, result, go)
  }
}
/** A score on a shape. */
export function badge(n: number, kind: Parameters<typeof shape>[0] = "sunny") {
  return box("badge pop", shape(kind), el("b", "", String(n)))
}

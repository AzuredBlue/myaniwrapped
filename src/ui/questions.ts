import type { Card } from "../lib/types"
import { box, button, cover, el, heading, p } from "./dom"
import { shape } from "./theme"

export class Answers {
  results = new Map<string, string>()
  winner?: number
  stance?: boolean
  ordered<T>(items: T[]) {
    const copy = items.slice()
    if (this.winner && this.winner < copy.length) copy.unshift(...copy.splice(this.winner, 1))
    return copy
  }
  apply(c: Card): Card {
    if (c.id === "shelf") return { ...c, top: this.ordered(c.top) }
    if (c.id === "share") return { ...c, summary: { ...c.summary, top: this.ordered(c.summary.top) } }
    return c
  }
  ask(body: HTMLElement, c: Card, done: () => void) {
    if (this.results.has(c.id)) return false
    const finish = (answer: string) => {
      this.results.set(c.id, answer)
      done()
    }
    if (c.id === "type" && c.genres.length >= 3 && c.genres[0].count !== c.genres[1].count) {
      const options = c.genres.slice(0, 3)
      for (let i = 2; i >= 1; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[options[i], options[j]] = [options[j], options[i]]
      }
      const best = c.genres[0].name
      body.append(
        heading("Guess your top genre"),
        box(
          "rows",
          ...options.map(({ name }) =>
            button(
              name,
              () =>
                finish(
                  name === best
                    ? "You know yourself."
                    : "You said " + name + ". Your list says " + best + ".",
                ),
              "choice",
            ),
          ),
        ),
      )
    } else if (c.id === "fight") {
      const a = (c.above ?? c.below)!
      const slider = el("input")
      slider.type = "range"
      slider.min = "0"
      slider.max = "100"
      slider.value = "50"
      slider.setAttribute("aria-label", "Guess everyone’s score")
      const guess = el("output", "", "50")
      slider.oninput = () => {
        guess.value = slider.value
      }
      body.append(
        heading("What did everyone else give it?"),
        box(
          "rows",
          box("featured", shape("cookie"), cover(a)),
          p(a.title, "title"),
          p("You gave it " + a.score + "."),
        ),
        box("guess", guess, slider),
        button("Show me", () => finish("You guessed " + slider.value + ". It’s " + a.meanScore + ".")),
      )
    } else if (c.id === "shelf" && c.top[0].score === c.top[1].score) {
      const tied = c.top.filter((a) => a.score === c.top[0].score)
      const choices = tied.map((a, i) => {
        const b = cover(a)
        b.onclick = () => {
          this.winner = i
          finish(a.title + " is your number one.")
        }
        return b
      })
      body.append(heading("Which one was your number one?"), box("rows", ...choices))
    } else return false
    body.parentElement!.className = "story question " + c.id + "Quiz"
    return true
  }
}

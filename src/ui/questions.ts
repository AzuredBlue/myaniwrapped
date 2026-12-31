import type { Card } from "../lib/types"
import { box, button, cover, el, heading, p } from "./dom"
import { shape } from "./theme"

const verdict = (guess: number, real: number) =>
  guess === real ? "Exactly right." : "You guessed " + guess + ". Everyone said " + real + "."

const key = (a: { title: string; cover: string }) => a.title + a.cover

export class Answers {
  results = new Map<string, string>()
  winner?: string
  stance?: boolean
  ordered<T extends { title: string; cover: string }>(items: T[]) {
    const first = items.filter((a) => key(a) === this.winner)
    return [...first, ...items.filter((a) => !first.includes(a))]
  }
  apply(c: Card): Card {
    if (c.id === "shelf") return { ...c, top: this.ordered(c.top) }
    if (c.id === "share") return { ...c, summary: { ...c.summary, top: this.ordered(c.summary.top) } }
    return c
  }
  /** Asks again if the numbers behind an answer were corrected. */
  forget(id: Card["id"]) {
    this.results.delete(id)
    if (id === "shelf") this.winner = undefined
    if (id === "fight") this.stance = undefined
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
        heading("Guess your top " + (c.kind === "manga" ? "manga " : "") + "genre"),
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
        button("Show me", () => finish(verdict(Number(slider.value), a.meanScore!))),
      )
    } else if (c.id === "shelf" && c.top[0].score === c.top[1].score) {
      const tied = c.top.filter((a) => a.score === c.top[0].score)
      const choices = tied.map((a) => {
        const b = cover(a)
        b.onclick = () => {
          this.winner = key(a)
          finish("")
        }
        return b
      })
      body.append(heading("Which one was your number one?"), box("rows", ...choices))
    } else return false
    body.parentElement!.className = "story question " + c.id + "Quiz"
    return true
  }
}

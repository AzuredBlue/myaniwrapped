import { expect, test } from "vitest"
import { limitCards } from "../src/lib/stats"
import { demoRecap } from "../src/lib/demo"

test("uncapped demo has the complete story", () => {
  expect(demoRecap().cards.map(c => c.id)).toEqual([
    "opening","damage","manga","seasons","type","studios","digging","binge","haul","faves",
    "voice","gem","fight","dropped","notes","shelf","close","later","next","upcoming","share",
  ])
})

test("manga demo has every reading card and no watch hours", () => {
  const demo = demoRecap("manga")
  expect(demo.kind).toBe("manga")
  expect(demo.cards.map(c => c.id)).toEqual([
    "opening","damage","seasons","type","faves","fight","notes","shelf","next","share",
  ])
  expect(demo.cards[1]).toMatchObject({kind:"manga",hours:0})
})

test("the demo exercises the full card shapes and the share still carries three titles", () => {
  const {cards} = demoRecap()
  expect(cards.find(c=>c.id==="damage")!.undated).toBe(6)
  const shelf = cards.find(c=>c.id==="shelf")!
  expect(shelf.top).toHaveLength(5)
  expect(shelf.tied.map(a=>a.score)).toEqual([100,100,100,100,100])
  expect(shelf.duels).toHaveLength(3)
  expect(cards.find(c=>c.id==="share")!.summary.top).toHaveLength(3)
  expect(cards.find(c=>c.id==="studios")!.top).toHaveLength(3)
  expect(cards.find(c=>c.id==="voice")!.top).toHaveLength(3)
  const faves = cards.find(c=>c.id==="faves")!
  expect(new Set(faves.characters.map(c=>c.id)).size).toBe(6)
  expect(faves.anime).toHaveLength(6)
  expect(cards.find(c=>c.id==="digging")!.waited!.days).toBeGreaterThan(365)
  expect(cards.find(c=>c.id==="binge")!.shows).toHaveLength(2)
  expect(cards.find(c=>c.id==="next")!.shows.some(a=>a.released===10)).toBe(true)
  expect(new Set(cards.find(c=>c.id==="notes")!.notes.map(n=>n.side)).size).toBe(4)
})

test("even with every background card the shelf stays in a 19-card story", () => {
  const cards = limitCards(demoRecap().cards)
  expect(cards).toHaveLength(19)
  expect(cards.map(c=>c.id).slice(-6)).toEqual(["shelf","close","later","next","upcoming","share"])
})

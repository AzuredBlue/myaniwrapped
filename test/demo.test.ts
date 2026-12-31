import { expect, test } from "vitest"
import { demoRecap } from "../src/lib/demo"

test("uncapped demo has the complete story", () => {
  expect(demoRecap().cards.map(c => c.id)).toEqual([
    "opening","damage","manga","seasons","type","studios","digging","binge","haul","faves",
    "voice","gem","fight","dropped","notes","shelf","next","share",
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

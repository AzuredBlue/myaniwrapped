import { expect, test } from "vitest"
import { decodeSummary, encodeSummary } from "../src/lib/share"
import { demoRecap } from "../src/lib/demo"

const summary = demoRecap().cards.find(c => c.id === "share")!.summary
function fragment(value: unknown) {
  return "#s=" + Buffer.from(JSON.stringify(value)).toString("base64url")
}

test("summary round trips Unicode and contains no notes", () => {
  const original = {...summary, name:"空の旅"}
  const hash = encodeSummary(original)
  expect(decodeSummary(hash)).toEqual(original)
  expect(Buffer.from(hash.slice(3),"base64url").toString()).not.toContain("notes")
})

test("untrusted and malformed fragments fail closed", () => {
  for (const hash of ["","#s=","#s=abc#","#s="+"a".repeat(22000),fragment(null),fragment({}),
    ...[{name:"x".repeat(21)}, {notes:["private"]}, {season:"monsoon"}, {year:2026.1}, {hours:-1},
      {top:[null]}, {top:Array(4).fill(summary.top[0])}, {defend:{title:"test",you:105,everyone:"0"}},
      ...["javascript:alert(0)","http://s4.anilist.co/file","https://s4.anilist.co.evil.org/file",
        "https://s4.anilist.co@evil.org/file","data:text/html,test"].map(cover=>({top:[{...summary.top[0],cover}]})),
      {top:[{...summary.top[0],color:"url(bad)"}]},
    ].map(fields=>fragment({...summary,...fields}))]) expect(decodeSummary(hash)).toBeNull()
})

test("a link can hold a top three that is mostly manga", () => {
  const mixed = {...summary, total:1, manga:{total:2,chapters:20,partial:false}}
  expect(decodeSummary(encodeSummary(mixed))).toEqual(mixed)
  expect(() => encodeSummary({...summary, total:1, manga:undefined})).toThrow()
})

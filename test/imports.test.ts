import { expect, test, vi } from "vitest"
import { importSelection } from "../src/ui/imports"

const list = { site: "mal" as const, name: "Reader", anime: [], manga: [] }

test("submit during import starts one recap when the file is ready", async () => {
  const accept = vi.fn()
  const selection = importSelection(accept, vi.fn())
  const reading = selection.read(Promise.resolve(list))
  expect(selection.deferSubmit()).toBe(true)
  expect(selection.deferSubmit()).toBe(true)
  expect(accept).not.toHaveBeenCalled()
  await reading
  expect(accept).toHaveBeenCalledExactlyOnceWith(list, true)
  expect(selection.deferSubmit()).toBe(false)
})

test("replacing a file or switching sources cancels the previous submit", async () => {
  const accept = vi.fn()
  const selection = importSelection(accept, vi.fn())
  const first = selection.read(Promise.resolve(list))
  selection.deferSubmit()
  const next = { ...list, name: "New" }
  await selection.read(Promise.resolve(next))
  await first
  expect(accept).toHaveBeenCalledExactlyOnceWith(next, false)
  const last = selection.read(Promise.resolve(list))
  selection.deferSubmit()
  selection.cancel()
  await last
  expect(accept).toHaveBeenCalledTimes(1)
})

test("a rejected export reports the error without loading an older list", async () => {
  const accept = vi.fn(), refuse = vi.fn()
  const selection = importSelection(accept, refuse)
  const reading = selection.read(Promise.resolve("invalid" as const))
  selection.deferSubmit()
  await reading
  expect(refuse).toHaveBeenCalledWith("invalid")
  expect(accept).not.toHaveBeenCalled()
})

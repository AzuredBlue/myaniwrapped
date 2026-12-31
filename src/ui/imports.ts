import type { Refusal, SavedList } from "../lib/exports"

/** Keep a submit during file reading attached to that selection only. */
export function importSelection(
  accept: (list: SavedList, submitted: boolean) => void,
  refuse: (reason: Refusal) => void,
) {
  let pending: Promise<SavedList | Refusal> | undefined
  let submitted = false
  return {
    async read(result: Promise<SavedList | Refusal>) {
      pending = result
      submitted = false
      const list = await result
      if (pending !== result) return
      pending = undefined
      if (typeof list === "string") refuse(list)
      else accept(list, submitted)
    },
    deferSubmit() {
      if (!pending) return false
      submitted = true
      return true
    },
    cancel() {
      pending = undefined
    },
  }
}

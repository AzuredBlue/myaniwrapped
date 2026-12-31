import { button, desktop, el, heading } from "./dom"

/** Earliest recap year for each service. */
export const firstYear = (source: "anilist" | "mal" | "anidb") => ({ anilist: 2013, mal: 2004, anidb: 2002 })[source]
const across = 3

/** A field that opens a grid of years. Arrows, Home, End, Page Up and typing a year all move in it. */
export function yearField(first: number, current: number, value: number, change: (year: number) => void) {
  const shown = el("span", "value", String(value))
  const field = button("", open, "field yearField")
  field.append(el("span", "name", "Year"), shown)
  field.setAttribute("aria-haspopup", "listbox")
  const years = Array.from({ length: current - first + 1 }, (_, i) => current - i)

  function open() {
    const dialog = document.querySelector("dialog")!
    const title = heading("Pick a year")
    title.id = "years"
    const list = el("div", "years")
    list.setAttribute("role", "listbox")
    list.setAttribute("aria-labelledby", "years")
    const options = years.map((y) => {
      const o = el("div", "", String(y))
      o.setAttribute("role", "option")
      o.setAttribute("aria-selected", String(y === value))
      o.tabIndex = y === value ? 0 : -1
      o.onclick = () => pick(y)
      return o
    })
    list.append(...options)
    let typed = "",
      last = 0
    const focus = (i: number) => {
      const at = Math.max(0, Math.min(options.length - 1, i))
      options.forEach((o, j) => (o.tabIndex = j === at ? 0 : -1))
      options[at].focus()
      options[at].scrollIntoView({ block: "nearest" })
    }
    list.onkeydown = (e) => {
      const i = options.indexOf(e.target as HTMLDivElement)
      const move: Record<string, number> = {
        ArrowLeft: i - 1,
        ArrowRight: i + 1,
        ArrowUp: i - across < 0 ? i : i - across,
        ArrowDown: i + across >= options.length ? i : i + across,
        PageUp: i - across * 4,
        PageDown: i + across * 4,
        Home: 0,
        End: options.length - 1,
      }
      if (e.key in move) focus(move[e.key])
      else if (e.key === "Enter" || e.key === " ") pick(years[i])
      else if (/^\d$/.test(e.key)) {
        typed = (e.timeStamp - last > 1200 ? "" : typed) + e.key
        last = e.timeStamp
        const match = years.findIndex((y) => String(y).startsWith(typed) || String(y).slice(2).startsWith(typed))
        if (match >= 0) focus(match)
      } else return
      e.preventDefault()
      e.stopPropagation()
    }
    function pick(y: number) {
      value = y
      shown.textContent = String(y)
      label()
      dialog.close()
      change(y)
    }
    dialog.replaceChildren(title, list)
    dialog.className = "sheet"
    dialog.setAttribute("aria-labelledby", "years")
    field.setAttribute("aria-expanded", "true")
    // Backdrop clicks target the dialog itself, just like clicks on its padding.
    const dismissOutside = (event: MouseEvent) => {
      if (event.target !== dialog) return
      const { left, right, top, bottom } = dialog.getBoundingClientRect()
      if (event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom) dialog.close()
    }
    dialog.addEventListener("click", dismissOutside)
    dialog.addEventListener(
      "close",
      () => {
        dialog.removeEventListener("click", dismissOutside)
        field.setAttribute("aria-expanded", "false")
        dialog.removeAttribute("aria-labelledby")
        dialog.removeAttribute("style")
        field.focus()
      },
      { once: true },
    )
    dialog.showModal()
    if (desktop.matches) {
      // Opens beside the field, so the name and the year stay in sight.
      const at = field.getBoundingClientRect(),
        size = { w: dialog.offsetWidth, h: dialog.offsetHeight }
      const x = Math.max(16, Math.min(innerWidth - size.w - 16, at.right + 14))
      const y = Math.max(16, Math.min(innerHeight - size.h - 16, at.top + (at.height - size.h) / 2))
      dialog.style.margin = "0"
      dialog.style.left = x + "px"
      dialog.style.top = y + "px"
      dialog.style.transformOrigin = "0 " + (at.y + at.height / 2 - y) + "px"
    }
    options[years.indexOf(value)].focus()
    options[years.indexOf(value)].scrollIntoView({ block: "center" })
  }
  const label = () => field.setAttribute("aria-label", "Year, " + value)
  field.setAttribute("aria-expanded", "false")
  label()
  return field
}

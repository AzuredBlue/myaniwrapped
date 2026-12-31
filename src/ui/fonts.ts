// The Japanese stylesheets are mostly long lists of character ranges, so they load after the first screen.
let main: Promise<unknown> | undefined, hand: Promise<unknown> | undefined
export const japanese = () => (main ??= import("@fontsource/zen-kaku-gothic-new/700.css").catch(() => {}))
export const handwriting = () => (hand ??= import("@fontsource/klee-one/600.css").catch(() => {}))

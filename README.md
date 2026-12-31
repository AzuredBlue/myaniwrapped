# MyAniWrapped

Your year in anime and manga, made from your public AniList profile or an exported MyAnimeList or AniDB list.

**[Make yours](https://azuredblue.github.io/myaniwrapped/)** or [see the demo](https://azuredblue.github.io/myaniwrapped/?demo).

- Free, with no login. AniList profiles need to be public.
- Once the page is open, MyAnimeList and AniDB (`xml-plain-new`) exports work offline. Recaps go back to 2004 for MyAnimeList and 2002 for AniDB. Missing covers show titles, and stats that need unavailable data may be omitted.
- Exported lists are read on your device and never uploaded. Online, your browser looks up title IDs on AniList. If that fails, it sends title IDs to [Kitsu](https://kitsu.app) for covers and details. Kitsu covers appear in the recap but are replaced by title tiles in downloaded images.
- Notes are never part of an image or a link.

## Run it

```
npm install
npm run dev
```

Run `npm test` for unit tests. For mobile browser tests, run `npx playwright install chromium --only-shell` once, then `npm run build && npm run test:browser`. Both suites run before publishing to GitHub Pages on a push to `main`.

Data and cover art come from [AniList](https://anilist.co) and Kitsu. AniDB ids are matched with [anime-lists](https://github.com/Fribb/anime-lists) (ODbL). This project is not affiliated with AniList, MyAnimeList or AniDB.

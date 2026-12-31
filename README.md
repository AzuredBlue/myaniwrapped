# MyAniWrapped

Your year in anime and manga, made from your public AniList profile or an exported MyAnimeList or AniDB list.

**[Make yours](https://azuredblue.github.io/myaniwrapped/)** or [see the demo](https://azuredblue.github.io/myaniwrapped/?demo).

- Free, with no login. AniList profiles need to be public.
- Once the page is open, MyAnimeList and AniDB (`xml-plain-new`) exports work offline. Missing covers show titles, and stats that need unavailable data may be omitted.
- Exported lists are read on your device and never uploaded. Online, your browser looks up title IDs on AniList. If that fails, it sends title IDs to [Kitsu](https://kitsu.app) for covers and details. Kitsu covers appear in the recap but are replaced by title tiles in downloaded images.
- Notes are never part of an image or a link.

## Run it

```
npm install
npm run dev
```

`npm test` runs the tests. Every push to `main` is published to GitHub Pages.

Data and cover art come from [AniList](https://anilist.co) and Kitsu. AniDB ids are matched with [anime-lists](https://github.com/Fribb/anime-lists) (ODbL). This project is not affiliated with AniList, MyAnimeList or AniDB.

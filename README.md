# MyAniWrapped

Your year in anime and manga, made from your public AniList profile or an exported MyAnimeList or AniDB list.

**[Make yours](https://azuredblue.github.io/myaniwrapped/)** or [see the demo](https://azuredblue.github.io/myaniwrapped/?demo).

- Free, with no login. Your list needs to be public.
- There is no server. Your browser asks AniList directly and nothing is stored anywhere else.
- Exported lists are read on your device and never uploaded. Only the AniList or MyAnimeList ids of your titles go to AniList, to look them up.
- Notes are never part of an image or a link.

## Run it

```
npm install
npm run dev
```

`npm test` runs the tests. Every push to `main` is published to GitHub Pages.

Data and cover art come from [AniList](https://anilist.co). AniDB ids are matched with [anime-lists](https://github.com/Fribb/anime-lists) (ODbL). This project is not affiliated with AniList, MyAnimeList or AniDB.

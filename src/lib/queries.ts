const fields = `id title { english romaji } format isAdult genres meanScore status
          nextAiringEpisode @skip(if: $reading) { episode }
          coverImage { extraLarge color }
          chapters @include(if: $reading)
          volumes @include(if: $reading)
          episodes @skip(if: $reading)
          duration @skip(if: $reading)
          popularity @skip(if: $reading)
          seasonYear @skip(if: $reading)
          startDate @skip(if: $reading) { year month day }
          studios(isMain: true) @skip(if: $reading) { nodes { name isAnimationStudio } }`

export const listQuery = `query List($name: String!, $chunk: Int!, $type: MediaType!, $reading: Boolean!, $favourites: Boolean!) {
  MediaListCollection(userName: $name, type: $type, status_not_in: [PLANNING],
                      sort: UPDATED_TIME_DESC, perChunk: 300, chunk: $chunk) {
    user {
      id name
      favourites @include(if: $favourites) {
        anime(perPage: 25) { nodes { id } }
        manga(perPage: 25) { nodes { id } }
        studios(perPage: 25) { nodes { name } }
        characters(perPage: 25) {
          nodes { id name { userPreferred } image { large } media(perPage: 25) { nodes { id } } }
        }
      }
    }
    hasNextChunk
    lists {
      entries {
        status progress progressVolumes @include(if: $reading) score(format: POINT_100) notes createdAt updatedAt
        startedAt { year month day }
        completedAt { year month day }
        media {
          ${fields}
        }
      }
    }
  }
}`

const activity = (type: "ANIME_LIST" | "MANGA_LIST", sort: "ID" | "ID_DESC") => `query History($user: Int!, $ids: [Int]!, $after: Int!, $before: Int!, $page: Int!) {
  Page(page: $page, perPage: 50) {
    pageInfo { hasNextPage }
    activities(userId: $user, type: ${type}, mediaId_in: $ids,
               createdAt_greater: $after, createdAt_lesser: $before, sort: ${sort}) {
      ... on ListActivity { status progress createdAt media { id } }
    }
  }
}`

export const activityQuery = activity("ANIME_LIST","ID_DESC")
export const mangaActivityQuery = activity("MANGA_LIST","ID")
export const latestMangaQuery = activity("MANGA_LIST","ID_DESC")

// Tags make up most of a list response, so they ride along here for this year's titles only.
export const castQuery = `query Cast($ids: [Int]!) {
  Page(perPage: 50) {
    media(id_in: $ids, type: ANIME) {
      id
      tags { name rank isAdult isGeneralSpoiler isMediaSpoiler }
      characters(sort: [ROLE, FAVOURITES_DESC], perPage: 6) {
        edges {
          role
          node { id name { userPreferred } image { large } }
          voiceActors(language: JAPANESE) { id name { userPreferred } image { large } }
        }
      }
    }
  }
}`

export const planningQuery = `query Planning($user: Int!) {
  MediaListCollection(userId: $user, type: ANIME, status: PLANNING, sort: ADDED_TIME_DESC, chunk: 1, perChunk: 500) {
    hasNextChunk
    lists {
      entries {
        status progress createdAt
        completedAt { year month day }
        media {
          id title { english romaji } format isAdult status popularity
          startDate { year month day }
          coverImage { extraLarge color }
          nextAiringEpisode { episode }
        }
      }
    }
  }
}`

// The same titles for lists that were exported from another site.
const titles = (by: "idMal" | "id") => `query Titles($ids: [Int]!, $type: MediaType!, $reading: Boolean!) {
  Page(perPage: 50) {
    media(${by}_in: $ids, type: $type) {
          idMal
          ${fields}
    }
  }
}`
export const titlesByMal = titles("idMal")
export const titlesById = titles("id")

export const malUpcomingQuery = `query MalUpcoming($ids: [Int]!, $after: FuzzyDateInt!, $before: FuzzyDateInt!) {
  Page(perPage: 50) {
    media(idMal_in: $ids, type: ANIME, status: NOT_YET_RELEASED, startDate_greater: $after, startDate_lesser: $before, sort: POPULARITY_DESC) {
      id title { english romaji } format isAdult status popularity
      startDate { year month day }
      coverImage { extraLarge color }
      nextAiringEpisode { episode }
    }
  }
}`

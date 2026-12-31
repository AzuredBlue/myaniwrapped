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
          nodes { name { userPreferred } image { large } media(perPage: 25) { nodes { id } } }
        }
      }
    }
    hasNextChunk
    lists {
      entries {
        status progress progressVolumes @include(if: $reading) score(format: POINT_100) notes updatedAt
        startedAt { year month day }
        completedAt { year month day }
        media {
          id title { english romaji } format isAdult genres meanScore
          coverImage { extraLarge color }
          chapters @include(if: $reading)
          volumes @include(if: $reading)
          staff(perPage: 5) @include(if: $reading) { edges { role node { name { userPreferred } } } }
          episodes @skip(if: $reading)
          duration @skip(if: $reading)
          popularity @skip(if: $reading)
          seasonYear @skip(if: $reading)
          startDate @skip(if: $reading) { year }
          studios(isMain: true) @skip(if: $reading) { nodes { name isAnimationStudio } }
        }
      }
    }
  }
}`

export const activityQuery = `query History($user: Int!, $ids: [Int]!, $after: Int!, $before: Int!, $page: Int!) {
  Page(page: $page, perPage: 50) {
    pageInfo { hasNextPage }
    activities(userId: $user, type: ANIME_LIST, mediaId_in: $ids,
               createdAt_greater: $after, createdAt_lesser: $before, sort: ID_DESC) {
      ... on ListActivity { status progress createdAt media { id } }
    }
  }
}`

// Tags make up most of a list response, so they ride along here for this year's titles only.
export const castQuery = `query Cast($ids: [Int]!) {
  Page(perPage: 50) {
    media(id_in: $ids, type: ANIME) {
      id
      tags { name rank isAdult isGeneralSpoiler isMediaSpoiler }
      characters(sort: [ROLE, FAVOURITES_DESC], perPage: 6) {
        edges {
          role
          node { name { userPreferred } image { large } }
          voiceActors(language: JAPANESE) { id name { userPreferred } image { large } }
        }
      }
    }
  }
}`

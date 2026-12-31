export const listQuery = `query List($name: String!, $chunk: Int!, $type: MediaType!, $reading: Boolean!) {
  MediaListCollection(userName: $name, type: $type, status_not_in: [PLANNING],
                      sort: UPDATED_TIME_DESC, perChunk: 500, chunk: $chunk) {
    user {
      id name
      favourites {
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
        status progress progressVolumes score(format: POINT_100) notes updatedAt
        startedAt { year month day }
        completedAt { year month day }
        media {
          id title { english romaji } format isAdult episodes duration genres meanScore chapters volumes
          tags { name rank isAdult isGeneralSpoiler isMediaSpoiler }
          staff(perPage: 5) @include(if: $reading) { edges { role node { name { userPreferred } } } }
          popularity seasonYear startDate { year } bannerImage
          coverImage { extraLarge large color }
          studios(isMain: true) { nodes { name isAnimationStudio } }
        }
      }
    }
  }
}`

export const activityQuery = `query History($user: Int!, $ids: [Int], $after: Int!, $before: Int!, $page: Int!) {
  Page(page: $page, perPage: 50) {
    pageInfo { hasNextPage }
    activities(userId: $user, type: ANIME_LIST, mediaId_in: $ids,
               createdAt_greater: $after, createdAt_lesser: $before, sort: ID_DESC) {
      ... on ListActivity { status progress createdAt media { id } }
    }
  }
}`

export const voiceQuery = `query Cast($ids: [Int]!) {
  Page(perPage: 50) {
    media(id_in: $ids, type: ANIME) {
      id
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

import { defineEventHandler, getRequestURL, setHeader } from 'h3'
import { createContentOgPng } from '../../../utils/og-image'

const imageCache = new Map<string, Promise<Buffer>>()

const pageCards: Record<
  string,
  { label: string; headline: string; detail: string; footer: string }
> = {
  home: {
    label: 'Leesu',
    headline: 'Online Judge',
    detail: 'Algorithm platform',
    footer: 'Home',
  },
  problems: {
    label: 'Problems',
    headline: 'Problem archive',
    detail: 'Browse and solve',
    footer: 'Submit code',
  },
  board: {
    label: 'Board',
    headline: 'Community board',
    detail: 'Discussions and notices',
    footer: 'Posts',
  },
  workbooks: {
    label: 'Workbooks',
    headline: 'Practice workbooks',
    detail: 'Curated problem sets',
    footer: 'Study plans',
  },
  ranking: {
    label: 'Ranking',
    headline: 'User rankings',
    detail: 'Solved counts and progress',
    footer: 'Leaderboard',
  },
  categories: {
    label: 'Categories',
    headline: 'Problem categories',
    detail: 'Find topics faster',
    footer: 'Tags',
  },
  duels: {
    label: 'Duels',
    headline: 'One vs one',
    detail: 'Real-time solving matches',
    footer: 'Competitive practice',
  },
  'ai-ml': {
    label: 'AI/ML',
    headline: 'Neural network problems',
    detail: 'Implement ML building blocks',
    footer: 'Numerical judging',
  },
}

export default defineEventHandler(async (event) => {
  const slug =
    getRequestURL(event).pathname.match(/\/og\/pages\/([^/]+)\.png$/)?.[1] ??
    'home'
  const card = pageCards[slug] ?? pageCards.home

  let image = imageCache.get(slug)
  if (!image) {
    image = createContentOgPng({
      kind: 'page',
      ...card,
    })
    if (imageCache.size > 512) imageCache.clear()
    imageCache.set(slug, image)
  }

  setHeader(event, 'content-type', 'image/png')
  setHeader(event, 'cache-control', 'public, max-age=300, s-maxage=300')
  return await image
})

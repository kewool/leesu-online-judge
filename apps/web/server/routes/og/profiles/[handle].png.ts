import { defineEventHandler, getQuery, getRequestURL, setHeader } from 'h3'
import { createContentOgPng } from '../../../utils/og-image'

const imageCache = new Map<string, Promise<Buffer>>()

export default defineEventHandler(async (event) => {
  const rawHandle =
    getRequestURL(event).pathname.match(/\/og\/profiles\/([^/]+)\.png$/)?.[1] ??
    ''
  const handle = decodeURIComponent(rawHandle)
  const query = getQuery(event)
  const solved = typeof query.solved === 'string' ? query.solved : ''
  const submissions = typeof query.submissions === 'string' ? query.submissions : ''
  const detail = solved
    ? `${solved} solved`
    : submissions
      ? `${submissions} submissions`
      : 'User profile'
  const cacheKey = `${handle}:${detail}`

  let image = imageCache.get(cacheKey)
  if (!image) {
    image = createContentOgPng({
      kind: 'profile',
      label: 'Profile',
      headline: `User ${handle || 'unknown'}`,
      detail,
      footer: 'Ranking profile',
    })
    if (imageCache.size > 512) imageCache.clear()
    imageCache.set(cacheKey, image)
  }

  setHeader(event, 'content-type', 'image/png')
  setHeader(event, 'cache-control', 'public, max-age=300, s-maxage=300')
  return await image
})

import { defineEventHandler, getQuery, getRequestURL, setHeader } from 'h3'
import { createProblemOgPng } from '../../../utils/og-image'

const imageCache = new Map<string, Promise<Buffer>>()

export default defineEventHandler(async (event) => {
  const number =
    getRequestURL(event).pathname.match(/\/og\/problems\/([^/]+)\.png$/)?.[1] ??
    ''
  const query = getQuery(event)
  const tier = typeof query.tier === 'string' ? query.tier : undefined
  const cacheKey = `${number}:${tier ?? ''}`

  let image = imageCache.get(cacheKey)
  if (!image) {
    image = createProblemOgPng({ number, tier })
    if (imageCache.size > 512) imageCache.clear()
    imageCache.set(cacheKey, image)
  }

  setHeader(event, 'content-type', 'image/png')
  setHeader(event, 'cache-control', 'public, max-age=300, s-maxage=300')
  return await image
})

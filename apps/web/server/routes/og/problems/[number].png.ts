import { defineEventHandler, getQuery, getRequestURL, setHeader } from 'h3'
import { createProblemOgPng } from '../../../utils/og-image'

const imageCache = new Map<string, Promise<Buffer>>()

export default defineEventHandler(async (event) => {
  const number =
    getRequestURL(event).pathname.match(/\/og\/problems\/([^/]+)\.png$/)?.[1] ??
    ''
  const query = getQuery(event)
  const tier = typeof query.tier === 'string' ? query.tier : undefined
  const displayNumber =
    typeof query.display === 'string' && query.display ? query.display : number
  const track = typeof query.track === 'string' ? query.track : undefined
  const cacheKey = `${number}:${displayNumber}:${tier ?? ''}:${track ?? ''}`

  let image = imageCache.get(cacheKey)
  if (!image) {
    image = createProblemOgPng({ number: displayNumber, tier, track })
    if (imageCache.size > 512) imageCache.clear()
    imageCache.set(cacheKey, image)
  }

  setHeader(event, 'content-type', 'image/png')
  setHeader(event, 'cache-control', 'public, max-age=300, s-maxage=300')
  return await image
})

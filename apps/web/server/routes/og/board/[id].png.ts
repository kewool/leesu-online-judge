import { defineEventHandler, getQuery, getRequestURL, setHeader } from 'h3'
import { createContentOgPng } from '../../../utils/og-image'

const imageCache = new Map<string, Promise<Buffer>>()

export default defineEventHandler(async (event) => {
  const id =
    getRequestURL(event).pathname.match(/\/og\/board\/([^/]+)\.png$/)?.[1] ??
    ''
  const query = getQuery(event)
  const author = typeof query.author === 'string' ? query.author : ''
  const detail = author ? `By ${author}` : 'Board post'
  const cacheKey = `${id}:${detail}`

  let image = imageCache.get(cacheKey)
  if (!image) {
    image = createContentOgPng({
      kind: 'post',
      label: 'Discussion',
      headline: `Post #${id || '0'}`,
      detail,
      footer: 'Board',
    })
    if (imageCache.size > 512) imageCache.clear()
    imageCache.set(cacheKey, image)
  }

  setHeader(event, 'content-type', 'image/png')
  setHeader(event, 'cache-control', 'public, max-age=300, s-maxage=300')
  return await image
})

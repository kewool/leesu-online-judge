import { defineEventHandler, getQuery, getRequestURL, setHeader } from 'h3'
import { createContentOgPng } from '../../../utils/og-image'

const imageCache = new Map<string, Promise<Buffer>>()

export default defineEventHandler(async (event) => {
  const id =
    getRequestURL(event).pathname.match(/\/og\/workbooks\/([^/]+)\.png$/)?.[1] ??
    ''
  const query = getQuery(event)
  const count = typeof query.count === 'string' ? query.count : ''
  const detail = count ? `${count} problems` : 'Problem workbook'
  const cacheKey = `${id}:${detail}`

  let image = imageCache.get(cacheKey)
  if (!image) {
    image = createContentOgPng({
      kind: 'workbook',
      label: 'Workbook',
      headline: `Workbook #${id || '0'}`,
      detail,
      footer: 'Practice set',
    })
    if (imageCache.size > 512) imageCache.clear()
    imageCache.set(cacheKey, image)
  }

  setHeader(event, 'content-type', 'image/png')
  setHeader(event, 'cache-control', 'public, max-age=300, s-maxage=300')
  return await image
})

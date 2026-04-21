import { defineEventHandler, setHeader } from 'h3'
import { createDefaultOgPng } from '../../utils/og-image'

let cachedImage: Buffer | null = null

export default defineEventHandler((event) => {
  cachedImage ??= createDefaultOgPng()

  setHeader(event, 'content-type', 'image/png')
  setHeader(event, 'cache-control', 'public, max-age=31536000, immutable')
  return cachedImage
})

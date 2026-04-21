export type OgMeta = {
  title: string
  description: string
  url: string
  image: string
  type?: 'article' | 'profile' | 'website'
}

const siteName = 'Leesu Online Judge'
const defaultDescription =
  'Solve algorithm problems, submit code, and track progress on Leesu Online Judge.'
const defaultImagePath = '/og/default.png'

export function normalizeSiteUrl(value: string | undefined, fallback: string) {
  const siteUrl = (value || fallback).trim() || fallback
  return siteUrl.replace(/\/+$/, '')
}

export function absoluteUrl(siteUrl: string, value: string | undefined | null) {
  if (!value) return `${siteUrl}${defaultImagePath}`

  if (/^https?:\/\//i.test(value)) {
    return value
  }

  return `${siteUrl}${value.startsWith('/') ? value : `/${value}`}`
}

export function createDefaultOgMeta(siteUrl: string, path = '/') {
  return {
    title: siteName,
    description: defaultDescription,
    url: absoluteUrl(siteUrl, path),
    image: absoluteUrl(siteUrl, defaultImagePath),
    type: 'website' as const,
  }
}

export function cleanText(value: unknown, fallback = defaultDescription) {
  if (typeof value !== 'string') return fallback

  const text = value
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[#>*_\-~|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  return text || fallback
}

export function truncateText(value: string, maxLength = 160) {
  if (value.length <= maxLength) return value

  const sliced = value.slice(0, maxLength - 1).trimEnd()
  return `${sliced}...`
}

export function renderOgHtml(meta: OgMeta) {
  const title = escapeHtml(meta.title)
  const description = escapeHtml(truncateText(meta.description))
  const url = escapeHtml(meta.url)
  const image = escapeHtml(meta.image)
  const type = escapeHtml(meta.type ?? 'website')

  return [
    '<!doctype html>',
    '<html lang="ko">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${title}</title>`,
    `<meta name="description" content="${description}">`,
    `<meta property="og:site_name" content="${escapeHtml(siteName)}">`,
    `<meta property="og:title" content="${title}">`,
    `<meta property="og:description" content="${description}">`,
    `<meta property="og:type" content="${type}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:image" content="${image}">`,
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${title}">`,
    `<meta name="twitter:description" content="${description}">`,
    `<meta name="twitter:image" content="${image}">`,
    `<link rel="canonical" href="${url}">`,
    '</head>',
    '<body>',
    `<a href="${url}">${title}</a>`,
    '</body>',
    '</html>',
  ].join('')
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

import DOMPurify from 'isomorphic-dompurify'
import { marked } from 'marked'

const markdownSanitizeConfig = {
  USE_PROFILES: { html: true },
  ALLOW_DATA_ATTR: false,
  ALLOWED_ATTR: ['href', 'src', 'alt', 'title', 'class', 'target', 'rel'],
} as const

export function useMarkdown(source: string | null | undefined) {
  const rawHtml = marked.parse(source ?? '') as string
  return DOMPurify.sanitize(rawHtml, markdownSanitizeConfig)
}

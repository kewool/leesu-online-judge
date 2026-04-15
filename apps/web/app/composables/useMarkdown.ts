import { marked } from 'marked'

export function useMarkdown(source: string | null | undefined) {
  return marked.parse(source ?? '') as string
}

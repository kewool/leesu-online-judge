import DOMPurify from 'isomorphic-dompurify'
import { Marked } from 'marked'

const markdownSanitizeConfig = {
  USE_PROFILES: { html: true },
  ALLOW_DATA_ATTR: false,
  ALLOWED_ATTR: ['href', 'src', 'alt', 'title', 'class', 'target', 'rel'],
} as const

const markdown = new Marked()

markdown.use({
  tokenizer: {
    del(this: any, source: string) {
      const doubleTildeStrike =
        /^(~~)(?=[^\s~])((?:\\[\s\S]|[^\\])*?(?:\\[\s\S]|[^\s~\\]))\1(?=[^~]|$)/.exec(source)

      if (doubleTildeStrike) {
        return {
          type: 'del',
          raw: doubleTildeStrike[0],
          text: doubleTildeStrike[2],
          tokens: this.lexer.inlineTokens(doubleTildeStrike[2]),
        }
      }

      if (source.startsWith('~') && !source.startsWith('~~')) {
        return {
          type: 'text',
          raw: '~',
          text: '~',
          escaped: true,
        }
      }

      return false
    },
  },
})

export function useMarkdown(source: string | null | undefined) {
  const rawHtml = markdown.parse(source ?? '') as string
  return DOMPurify.sanitize(rawHtml, markdownSanitizeConfig)
}

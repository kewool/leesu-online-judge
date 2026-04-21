import DOMPurify from 'isomorphic-dompurify'
import { Marked } from 'marked'
import markedKatex from 'marked-katex-extension'

const markdownSanitizeConfig = {
  USE_PROFILES: { html: true },
  ALLOW_DATA_ATTR: false,
  ALLOWED_ATTR: ['href', 'src', 'alt', 'title', 'class', 'target', 'rel'],
} as const

const mathMarkdownSanitizeConfig = {
  ...markdownSanitizeConfig,
  ALLOWED_ATTR: [
    ...markdownSanitizeConfig.ALLOWED_ATTR,
    'aria-hidden',
    'style',
  ],
} as const

type MarkdownOptions = {
  math?: boolean
}

const markdown = createMarkdownRenderer()
const mathMarkdown = createMarkdownRenderer()

mathMarkdown.use(
  markedKatex({
    output: 'html',
    throwOnError: false,
    strict: false,
    nonStandard: true,
  }),
)

function createMarkdownRenderer() {
  const renderer = new Marked()

  renderer.use({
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

  return renderer
}

export function useMarkdown(source: string | null | undefined, options: MarkdownOptions = {}) {
  const renderer = options.math ? mathMarkdown : markdown
  const rawHtml = renderer.parse(source ?? '') as string
  return DOMPurify.sanitize(
    rawHtml,
    options.math ? mathMarkdownSanitizeConfig : markdownSanitizeConfig,
  )
}

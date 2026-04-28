import { defineEventHandler, getHeader, getRequestURL, setHeader } from 'h3'
import { useRuntimeConfig } from '#imports'
import {
  absoluteUrl,
  cleanText,
  createDefaultOgMeta,
  normalizeSiteUrl,
  renderOgHtml,
  truncateText,
  type OgMeta,
} from '../utils/og'

const socialCrawlerPattern =
  /(Discordbot|Twitterbot|facebookexternalhit|Facebot|Slackbot|KakaoTalk|TelegramBot|LinkedInBot|WhatsApp|SkypeUriPreview|Applebot|Pinterestbot|redditbot|BingPreview)/i

const ignoredPathPattern =
  /^\/(?:_nuxt|api|favicon\.ico|robots\.txt|brand\/|examples\/|og\/)/

type ProblemResponse = {
  problem?: {
    number: number
    track?: string | null
    trackNumber?: number | null
    title: string
    summary?: string | null
    description?: string | null
    statementMd?: string | null
    problemTier?: string | null
    acceptedCount?: number
    submissionCount?: number
  }
}

type PostResponse = {
  post?: {
    id: number
    title: string
    contentMd?: string | null
    board?: { title?: string | null }
    author?: { displayName?: string | null; handle?: string | null }
  }
}

type WorkbookResponse = {
  workbook?: {
    id: number
    title: string
    description?: string | null
    problemCount?: number
    owner?: { displayName?: string | null; handle?: string | null }
  }
}

type ProfileResponse = {
  user?: {
    handle: string
    displayName: string
    bio?: string | null
    avatarUrl?: string | null
    publicSolvedCount?: number
    solvedCount?: number
    acceptedCount?: number
    submissionCount?: number
  }
}

export default defineEventHandler(async (event) => {
  const method = event.node.req.method ?? 'GET'
  if (method !== 'GET' && method !== 'HEAD') return

  const userAgent = getHeader(event, 'user-agent') ?? ''
  if (!socialCrawlerPattern.test(userAgent)) return

  const requestUrl = getRequestURL(event)
  const path = normalizePath(requestUrl.pathname)
  if (ignoredPathPattern.test(path)) return

  const config = useRuntimeConfig(event)
  const requestOrigin = getRequestOrigin({
    forwardedHost: getHeader(event, 'x-forwarded-host'),
    forwardedProto: getHeader(event, 'x-forwarded-proto'),
    host: getHeader(event, 'host') || requestUrl.host,
    protocol: requestUrl.protocol,
  })
  const siteUrl = normalizeSiteUrl(config.public.siteUrl, requestOrigin)
  const apiBaseUrl = normalizeSiteUrl(
    config.apiInternalBaseUrl || config.public.apiBaseUrl,
    requestOrigin,
  )
  const acceptLanguage = getHeader(event, 'accept-language') ?? 'ko'

  const meta = await resolveOgMeta({
    apiBaseUrl,
    acceptLanguage,
    path,
    siteUrl,
  })

  setHeader(event, 'content-type', 'text/html; charset=utf-8')
  setHeader(event, 'cache-control', 'public, max-age=300, s-maxage=300')
  return renderOgHtml(meta)
})

async function resolveOgMeta(context: {
  apiBaseUrl: string
  acceptLanguage: string
  path: string
  siteUrl: string
}): Promise<OgMeta> {
  const problemMatch = /^\/problems\/([1-9][0-9]*)\/?$/.exec(context.path)
  if (problemMatch) {
    const response = await fetchApi<ProblemResponse>(
      context,
      `/problems/track/ALGORITHM/${problemMatch[1]}`,
    )
    const meta = buildProblemOgMeta(context, response?.problem, {
      labelNumber: response?.problem?.trackNumber ?? Number(problemMatch[1]),
    })
    if (meta) return meta
  }

  const aiMlProblemMatch = /^\/ai-ml\/problems\/([1-9][0-9]*)\/?$/.exec(
    context.path,
  )
  if (aiMlProblemMatch) {
    const response = await fetchApi<ProblemResponse>(
      context,
      `/problems/track/AI_ML/${aiMlProblemMatch[1]}`,
    )
    const meta = buildProblemOgMeta(context, response?.problem, {
      labelNumber: response?.problem?.trackNumber ?? Number(aiMlProblemMatch[1]),
      imageTrack: 'AI/ML',
    })
    if (meta) return meta
  }

  const postMatch = /^\/board\/([1-9][0-9]*)\/?$/.exec(context.path)
  if (postMatch) {
    const response = await fetchApi<PostResponse>(context, `/posts/${postMatch[1]}`)
    const post = response?.post
    if (post) {
      return {
        title: `${post.title} | Leesu Online Judge`,
        description: cleanText(
          post.contentMd,
          post.author?.displayName
            ? `Post by ${post.author.displayName}`
            : 'Read this post on Leesu Online Judge.',
        ),
        url: absoluteUrl(context.siteUrl, context.path),
        image: absoluteUrl(
          context.siteUrl,
          buildOgImagePath(`/og/board/${post.id}.png`, {
            author: post.author?.handle ?? post.author?.displayName,
          }),
        ),
        type: 'article',
      }
    }
  }

  const workbookMatch = /^\/workbooks\/([1-9][0-9]*)\/?$/.exec(context.path)
  if (workbookMatch) {
    const response = await fetchApi<WorkbookResponse>(
      context,
      `/workbooks/${workbookMatch[1]}`,
    )
    const workbook = response?.workbook
    if (workbook) {
      const count =
        typeof workbook.problemCount === 'number'
          ? `${workbook.problemCount} problems`
          : 'Problem workbook'
      return {
        title: `${workbook.title} | Leesu Online Judge`,
        description: cleanText(workbook.description, count),
        url: absoluteUrl(context.siteUrl, context.path),
        image: absoluteUrl(
          context.siteUrl,
          buildOgImagePath(`/og/workbooks/${workbook.id}.png`, {
            count:
              typeof workbook.problemCount === 'number'
                ? workbook.problemCount
                : undefined,
          }),
        ),
        type: 'website',
      }
    }
  }

  const profileMatch = /^\/profile\/([^/]+)\/?$/.exec(context.path)
  if (profileMatch) {
    const handle = decodeURIComponent(profileMatch[1])
    const response = await fetchApi<ProfileResponse>(
      context,
      `/users/profile/${encodeURIComponent(handle)}`,
    )
    const user = response?.user
    if (user) {
      const solvedCount = user.publicSolvedCount ?? user.solvedCount
      const summary =
        typeof solvedCount === 'number'
          ? `${solvedCount} solved / ${user.submissionCount ?? 0} submissions`
          : `@${user.handle} on Leesu Online Judge`
      return {
        title: `${user.displayName} (@${user.handle}) | Leesu Online Judge`,
        description: cleanText(user.bio, summary),
        url: absoluteUrl(context.siteUrl, context.path),
        image: absoluteUrl(
          context.siteUrl,
          buildOgImagePath(`/og/profiles/${encodeURIComponent(user.handle)}.png`, {
            solved: solvedCount,
            submissions: user.submissionCount,
          }),
        ),
        type: 'profile',
      }
    }
  }

  return resolveStaticOgMeta(context.siteUrl, context.path)
}

function buildProblemOgMeta(
  context: {
    path: string
    siteUrl: string
  },
  problem: ProblemResponse['problem'] | undefined,
  options: {
    labelNumber?: number | null
    imageTrack?: string
  } = {},
): OgMeta | null {
  if (!problem) return null

  const labelNumber = options.labelNumber ?? problem.number
  const title = `#${labelNumber} ${problem.title} | Leesu Online Judge`
  const baseDescription = cleanText(
    problem.summary || problem.description || problem.statementMd,
  )
  const stats = [
    options.imageTrack,
    problem.problemTier,
    typeof problem.acceptedCount === 'number'
      ? `${problem.acceptedCount} accepted`
      : '',
    typeof problem.submissionCount === 'number'
      ? `${problem.submissionCount} submissions`
      : '',
  ].filter(Boolean)

  return {
    title,
    description: stats.length
      ? `${stats.join(' / ')}. ${baseDescription}`
      : baseDescription,
    url: absoluteUrl(context.siteUrl, context.path),
    image: absoluteUrl(
      context.siteUrl,
      buildOgImagePath(`/og/problems/${problem.number}.png`, {
        tier: problem.problemTier ?? 'Unrated',
        ...(options.imageTrack ? { track: options.imageTrack } : {}),
        ...(labelNumber !== problem.number ? { display: labelNumber } : {}),
      }),
    ),
    type: 'article',
  }
}

function resolveStaticOgMeta(siteUrl: string, path: string): OgMeta {
  const defaults = createDefaultOgMeta(siteUrl, path)
  const pageMeta: Record<
    string,
    Pick<OgMeta, 'title' | 'description'> & { imageSlug: string }
  > = {
    '/': {
      title: 'Leesu Online Judge',
      description:
        'Solve algorithm problems, submit code, and track progress on Leesu Online Judge.',
      imageSlug: 'home',
    },
    '/problems': {
      title: 'Problems | Leesu Online Judge',
      description: 'Browse algorithm problems and submit solutions.',
      imageSlug: 'problems',
    },
    '/board': {
      title: 'Board | Leesu Online Judge',
      description: 'Read discussions, questions, and announcements.',
      imageSlug: 'board',
    },
    '/workbooks': {
      title: 'Workbooks | Leesu Online Judge',
      description: 'Practice with curated problem workbooks.',
      imageSlug: 'workbooks',
    },
    '/ranking': {
      title: 'Ranking | Leesu Online Judge',
      description: 'Check user rankings and progress.',
      imageSlug: 'ranking',
    },
    '/categories': {
      title: 'Categories | Leesu Online Judge',
      description: 'Browse problems by category.',
      imageSlug: 'categories',
    },
    '/duels': {
      title: '1vs1 | Leesu Online Judge',
      description: 'Match with another user and solve a problem in real time.',
      imageSlug: 'duels',
    },
    '/ai-ml': {
      title: 'AI/ML | Leesu Online Judge',
      description:
        'Solve neural network, numerical computing, and machine learning implementation problems.',
      imageSlug: 'ai-ml',
    },
  }

  const meta = pageMeta[path]
  if (!meta) return defaults

  return {
    ...defaults,
    title: meta.title,
    description: truncateText(meta.description),
    image: absoluteUrl(siteUrl, `/og/pages/${meta.imageSlug}.png`),
  }
}

function buildOgImagePath(
  path: string,
  params: Record<string, string | number | null | undefined>,
) {
  const query = new URLSearchParams()

  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') continue
    query.set(key, String(value))
  }

  const queryString = query.toString()
  return queryString ? `${path}?${queryString}` : path
}

async function fetchApi<T>(
  context: {
    apiBaseUrl: string
    acceptLanguage: string
  },
  path: string,
) {
  try {
    return await $fetch<T>(`${context.apiBaseUrl}${path}`, {
      headers: {
        'accept-language': context.acceptLanguage,
      },
    })
  } catch {
    return null
  }
}

function normalizePath(path: string) {
  if (!path || path === '/') return '/'
  return path.replace(/\/+$/, '') || '/'
}

function getRequestOrigin(input: {
  forwardedHost?: string
  forwardedProto?: string
  host: string
  protocol: string
}) {
  const proto =
    firstHeaderValue(input.forwardedProto) ||
    input.protocol.replace(/:$/, '') ||
    'https'
  const host = firstHeaderValue(input.forwardedHost) || input.host
  return `${proto}://${host}`
}

function firstHeaderValue(value?: string) {
  return value?.split(',')[0]?.trim()
}

import { defineEventHandler, getHeader, getRequestURL, setHeader } from 'h3'
import { useRuntimeConfig } from '#imports'
import {
  absoluteUrl,
  cleanText,
  createDefaultOgMeta,
  getOgDefaultDescription,
  getOgSiteName,
  normalizeSiteUrl,
  renderOgHtml,
  resolveOgLocale,
  truncateText,
  type OgMeta,
  type OgLocale,
} from '../utils/og'

const socialCrawlerPattern =
  /(Discordbot|Twitterbot|facebookexternalhit|Facebot|Slackbot|TelegramBot|LinkedInBot|WhatsApp|SkypeUriPreview|Applebot|Pinterestbot|redditbot|BingPreview)/i

const kakaoCrawlerPattern =
  /(kakaotalk-scrap|kakaobot|kakaostory|KakaoTalkBot)/i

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
  if (!isSocialCrawler(userAgent)) return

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
  const locale = resolveOgLocale(acceptLanguage)

  const meta = await resolveOgMeta({
    apiBaseUrl,
    acceptLanguage,
    locale,
    path,
    siteUrl,
  })

  setHeader(event, 'content-type', 'text/html; charset=utf-8')
  setHeader(event, 'cache-control', 'public, max-age=300, s-maxage=300')
  return renderOgHtml(meta)
})

function isSocialCrawler(userAgent: string) {
  if (kakaoCrawlerPattern.test(userAgent)) return true
  return socialCrawlerPattern.test(userAgent)
}

async function resolveOgMeta(context: {
  apiBaseUrl: string
  acceptLanguage: string
  locale: OgLocale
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
        title: withSiteTitle(post.title, context.locale),
        description: cleanText(
          post.contentMd,
          post.author?.displayName
            ? textByLocale(context.locale, {
                ko: `${post.author.displayName}님의 게시글`,
                en: `Post by ${post.author.displayName}`,
              })
            : textByLocale(context.locale, {
                ko: '리수 온라인 저지의 게시글을 확인해 보세요.',
                en: 'Read this post on Leesu Online Judge.',
              }),
        ),
        locale: context.locale,
        siteName: getOgSiteName(context.locale),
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
          ? textByLocale(context.locale, {
              ko: `${workbook.problemCount}문제`,
              en: `${workbook.problemCount} problems`,
            })
          : textByLocale(context.locale, {
              ko: '문제집',
              en: 'Problem workbook',
            })
      return {
        title: withSiteTitle(workbook.title, context.locale),
        description: cleanText(workbook.description, count),
        locale: context.locale,
        siteName: getOgSiteName(context.locale),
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
          ? textByLocale(context.locale, {
              ko: `${solvedCount}문제 해결 / 제출 ${user.submissionCount ?? 0}회`,
              en: `${solvedCount} solved / ${user.submissionCount ?? 0} submissions`,
            })
          : textByLocale(context.locale, {
              ko: `리수 온라인 저지의 @${user.handle}`,
              en: `@${user.handle} on Leesu Online Judge`,
            })
      return {
        title: withSiteTitle(`${user.displayName} (@${user.handle})`, context.locale),
        description: cleanText(user.bio, summary),
        locale: context.locale,
        siteName: getOgSiteName(context.locale),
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

  return resolveStaticOgMeta(context.siteUrl, context.path, context.locale)
}

function buildProblemOgMeta(
  context: {
    path: string
    locale: OgLocale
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
  const title = withSiteTitle(`#${labelNumber} ${problem.title}`, context.locale)
  const baseDescription = cleanText(
    problem.summary || problem.description || problem.statementMd,
    getOgDefaultDescription(context.locale),
  )
  const stats = [
    options.imageTrack,
    problem.problemTier,
    typeof problem.acceptedCount === 'number'
      ? textByLocale(context.locale, {
          ko: `정답 ${problem.acceptedCount}회`,
          en: `${problem.acceptedCount} accepted`,
        })
      : '',
    typeof problem.submissionCount === 'number'
      ? textByLocale(context.locale, {
          ko: `제출 ${problem.submissionCount}회`,
          en: `${problem.submissionCount} submissions`,
        })
      : '',
  ].filter(Boolean)

  return {
    title,
    description: stats.length
      ? `${stats.join(' / ')}. ${baseDescription}`
      : baseDescription,
    locale: context.locale,
    siteName: getOgSiteName(context.locale),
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

function resolveStaticOgMeta(siteUrl: string, path: string, locale: OgLocale): OgMeta {
  const defaults = createDefaultOgMeta(siteUrl, path, locale)
  const pageMeta: Record<
    string,
    { title: Record<OgLocale, string>; description: Record<OgLocale, string>; imageSlug: string }
  > = {
    '/': {
      title: { ko: '리수 온라인 저지', en: 'Leesu Online Judge' },
      description: {
        ko: '리수 온라인 저지에서 알고리즘 문제를 풀고, 코드를 제출하고, 성장 과정을 기록해 보세요.',
        en: 'Solve algorithm problems, submit code, and track progress on Leesu Online Judge.',
      },
      imageSlug: 'home',
    },
    '/problems': {
      title: { ko: '문제 | 리수 온라인 저지', en: 'Problems | Leesu Online Judge' },
      description: {
        ko: '알고리즘 문제를 둘러보고 풀이를 제출해 보세요.',
        en: 'Browse algorithm problems and submit solutions.',
      },
      imageSlug: 'problems',
    },
    '/board': {
      title: { ko: '게시판 | 리수 온라인 저지', en: 'Board | Leesu Online Judge' },
      description: {
        ko: '토론, 질문, 공지사항을 확인해 보세요.',
        en: 'Read discussions, questions, and announcements.',
      },
      imageSlug: 'board',
    },
    '/workbooks': {
      title: { ko: '문제집 | 리수 온라인 저지', en: 'Workbooks | Leesu Online Judge' },
      description: {
        ko: '선별된 문제집으로 연습해 보세요.',
        en: 'Practice with curated problem workbooks.',
      },
      imageSlug: 'workbooks',
    },
    '/ranking': {
      title: { ko: '랭킹 | 리수 온라인 저지', en: 'Ranking | Leesu Online Judge' },
      description: {
        ko: '사용자 랭킹과 성장 흐름을 확인해 보세요.',
        en: 'Check user rankings and progress.',
      },
      imageSlug: 'ranking',
    },
    '/categories': {
      title: { ko: '분류 | 리수 온라인 저지', en: 'Categories | Leesu Online Judge' },
      description: {
        ko: '분류별로 문제를 찾아보세요.',
        en: 'Browse problems by category.',
      },
      imageSlug: 'categories',
    },
    '/duels': {
      title: { ko: '1vs1 | 리수 온라인 저지', en: '1vs1 | Leesu Online Judge' },
      description: {
        ko: '다른 사용자와 실시간으로 문제를 풀어 보세요.',
        en: 'Match with another user and solve a problem in real time.',
      },
      imageSlug: 'duels',
    },
    '/ai-ml': {
      title: { ko: 'AI/ML | 리수 온라인 저지', en: 'AI/ML | Leesu Online Judge' },
      description: {
        ko: '신경망, 수치 계산, 머신러닝 구현 문제를 풀어 보세요.',
        en: 'Solve neural network, numerical computing, and machine learning implementation problems.',
      },
      imageSlug: 'ai-ml',
    },
  }

  const meta = pageMeta[path]
  if (!meta) return defaults

  return {
    ...defaults,
    title: meta.title[locale],
    description: truncateText(meta.description[locale]),
    image: absoluteUrl(siteUrl, `/og/pages/${meta.imageSlug}.png`),
  }
}

function withSiteTitle(title: string, locale: OgLocale) {
  return `${title} | ${getOgSiteName(locale)}`
}

function textByLocale(locale: OgLocale, value: Record<OgLocale, string>) {
  return value[locale]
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

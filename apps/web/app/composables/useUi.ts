import { LANGUAGE_LABELS } from './useLanguageCatalog'

const tierClasses: Record<string, string> = {
  Bronze: 'bg-amber-700/10 text-amber-700 border-amber-700/20',
  Silver: 'bg-slate-400/10 text-slate-500 border-slate-400/20',
  Gold: 'bg-yellow-500/10 text-yellow-600 border-yellow-500/20',
  Platinum: 'bg-teal-500/10 text-teal-600 border-teal-500/20',
  Diamond: 'bg-sky-500/10 text-sky-500 border-sky-500/20',
  Mithril: 'bg-blue-600/10 text-blue-700 border-blue-600/20',
  Astra: 'bg-indigo-500/10 text-indigo-600 border-indigo-500/20',
  Paragon: 'bg-fuchsia-500/10 text-fuchsia-600 border-fuchsia-500/20',
  Zenith: 'bg-rose-500/10 text-rose-600 border-rose-500/20',
}

const problemTierScale = [
  { index: 0, label: 'Bronze 5', family: 'Bronze', score: 100 },
  { index: 1, label: 'Bronze 4', family: 'Bronze', score: 120 },
  { index: 2, label: 'Bronze 3', family: 'Bronze', score: 140 },
  { index: 3, label: 'Bronze 2', family: 'Bronze', score: 160 },
  { index: 4, label: 'Bronze 1', family: 'Bronze', score: 180 },
  { index: 5, label: 'Silver 5', family: 'Silver', score: 210 },
  { index: 6, label: 'Silver 4', family: 'Silver', score: 240 },
  { index: 7, label: 'Silver 3', family: 'Silver', score: 270 },
  { index: 8, label: 'Silver 2', family: 'Silver', score: 300 },
  { index: 9, label: 'Silver 1', family: 'Silver', score: 340 },
  { index: 10, label: 'Gold 5', family: 'Gold', score: 380 },
  { index: 11, label: 'Gold 4', family: 'Gold', score: 430 },
  { index: 12, label: 'Gold 3', family: 'Gold', score: 480 },
  { index: 13, label: 'Gold 2', family: 'Gold', score: 540 },
  { index: 14, label: 'Gold 1', family: 'Gold', score: 600 },
  { index: 15, label: 'Platinum 5', family: 'Platinum', score: 670 },
  { index: 16, label: 'Platinum 4', family: 'Platinum', score: 750 },
  { index: 17, label: 'Platinum 3', family: 'Platinum', score: 840 },
  { index: 18, label: 'Platinum 2', family: 'Platinum', score: 940 },
  { index: 19, label: 'Platinum 1', family: 'Platinum', score: 1050 },
  { index: 20, label: 'Diamond 5', family: 'Diamond', score: 1170 },
  { index: 21, label: 'Diamond 4', family: 'Diamond', score: 1300 },
  { index: 22, label: 'Diamond 3', family: 'Diamond', score: 1440 },
  { index: 23, label: 'Diamond 2', family: 'Diamond', score: 1590 },
  { index: 24, label: 'Diamond 1', family: 'Diamond', score: 1750 },
  { index: 25, label: 'Mithril', family: 'Mithril', score: 1920 },
  { index: 26, label: 'Astra', family: 'Astra', score: 2110 },
  { index: 27, label: 'Paragon', family: 'Paragon', score: 2320 },
  { index: 28, label: 'Zenith', family: 'Zenith', score: 2550 },
] as const

const difficultyClasses: Record<'Easy' | 'Medium' | 'Hard', string> = {
  Easy: 'bg-green-500/10 text-green-600 border-green-500/20',
  Medium: 'bg-yellow-500/10 text-yellow-600 border-yellow-500/20',
  Hard: 'bg-red-500/10 text-red-600 border-red-500/20',
}

function getDifficultyTone(difficulty?: number | null) {
  if ((difficulty ?? 0) <= 1) return 'Easy'
  if ((difficulty ?? 0) <= 4) return 'Medium'
  return 'Hard'
}

function getTierClass(tier?: string | null) {
  const family = String(tier ?? '').trim().split(' ')[0]
  return tierClasses[family] || 'bg-muted text-muted-foreground border-border'
}

function hasProblemTier(value?: string | null) {
  return String(value ?? '').trim().length > 0
}

function getProblemTierMeta(value?: number | string | null) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const index = Math.min(problemTierScale.length - 1, Math.max(0, Math.round(value)))
    return problemTierScale[index]
  }

  const label = String(value ?? '').trim()
  return problemTierScale.find((item) => item.label === label) || null
}

function getProblemVisibilityLabel(value?: string | null) {
  const { text } = useLocale()
  const labels: Record<string, string> = {
    DRAFT: text('비공개 초안', 'Private draft'),
    PUBLIC: text('공개', 'Public'),
  }
  return labels[String(value ?? '').trim()] || value || text('비공개 초안', 'Private draft')
}

function getJudgeDataStatusLabel(value?: string | null) {
  const { text } = useLocale()
  const labels: Record<string, string> = {
    EMPTY: text('채점 데이터 미준비', 'Judge data not ready'),
    READY: text('채점 데이터 준비됨', 'Judge data ready'),
  }
  return labels[String(value ?? '').trim()] || value || text('채점 데이터 미준비', 'Judge data not ready')
}

function getProblemVerificationLabel(value?: string | null) {
  const { text } = useLocale()
  const labels: Record<string, string> = {
    PENDING: text('검증 필요', 'Verification required'),
    VERIFIED: text('검증 완료', 'Verified'),
  }
  return labels[String(value ?? '').trim()] || value || text('검증 필요', 'Verification required')
}

function getVerdictClass(status?: string | null, verdict?: string | null) {
  const key = verdict || status || 'PENDING'
  if (key === 'ACCEPTED') return 'bg-green-500/10 text-green-600 border-green-500/20'
  if (key === 'TIME_LIMIT_EXCEEDED' || key === 'MEMORY_LIMIT_EXCEEDED' || key === 'OUTPUT_LIMIT_EXCEEDED') {
    return 'bg-yellow-500/10 text-yellow-600 border-yellow-500/20'
  }
  if (key === 'PENDING' || key === 'RUNNING' || key === 'QUEUED') {
    return 'bg-blue-500/10 text-blue-600 border-blue-500/20'
  }
  if (key === 'PARTIAL') return 'bg-orange-500/10 text-orange-600 border-orange-500/20'
  if (key === 'COMPLETED') return 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20'
  if (
    key === 'FAILED' ||
    key === 'WRONG_ANSWER' ||
    key === 'RUNTIME_ERROR' ||
    key === 'COMPILATION_ERROR' ||
    key === 'SYSTEM_ERROR' ||
    key === 'CHECKER_ERROR' ||
    key === 'PRESENTATION_ERROR'
  ) {
    return 'bg-red-500/10 text-red-600 border-red-500/20'
  }
  return 'bg-muted text-muted-foreground'
}

function getVerdictLabel(status?: string | null, verdict?: string | null) {
  const { text } = useLocale()
  const labels: Record<string, string> = {
    ACCEPTED: text('정답', 'Accepted'),
    WRONG_ANSWER: text('오답', 'Wrong answer'),
    TIME_LIMIT_EXCEEDED: text('시간 초과', 'Time limit exceeded'),
    MEMORY_LIMIT_EXCEEDED: text('메모리 초과', 'Memory limit exceeded'),
    RUNTIME_ERROR: text('런타임 에러', 'Runtime error'),
    COMPILATION_ERROR: text('컴파일 에러', 'Compilation error'),
    OUTPUT_LIMIT_EXCEEDED: text('출력 초과', 'Output limit exceeded'),
    PRESENTATION_ERROR: text('출력 형식 오류', 'Presentation error'),
    SYSTEM_ERROR: text('시스템 에러', 'System error'),
    CHECKER_ERROR: text('체커 에러', 'Checker error'),
    PARTIAL: text('부분 점수', 'Partial score'),
    PENDING: text('채점 대기', 'Pending'),
    RUNNING: text('채점 중', 'Running'),
    QUEUED: text('대기 중', 'Queued'),
    COMPLETED: text('완료', 'Completed'),
    FAILED: text('실패', 'Failed'),
  }
  return labels[verdict || status || 'PENDING'] || verdict || status || text('결과 없음', 'No result')
}

function getLanguageLabel(languageKey?: string | null) {
  return LANGUAGE_LABELS[languageKey || ''] || languageKey || '-'
}

function formatSourceLength(value?: number | null) {
  if (!value || value <= 0) {
    return '-'
  }

  return `${value}B`
}

function getPaginationWindow(page: number, totalPages: number) {
  const windowSize = Math.min(5, totalPages)

  if (totalPages <= 5) {
    return Array.from({ length: windowSize }, (_, index) => index + 1)
  }

  if (page <= 3) {
    return [1, 2, 3, 4, 5]
  }

  if (page >= totalPages - 2) {
    return Array.from({ length: 5 }, (_, index) => totalPages - 4 + index)
  }

  return Array.from({ length: 5 }, (_, index) => page - 2 + index)
}

function formatDateTime(value: string | Date) {
  const { locale } = useLocale()
  const localeCode = locale.value === 'en' ? 'en-US' : 'ko-KR'
  return new Date(value).toLocaleString(localeCode, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}

function formatDate(value: string | Date) {
  const { locale } = useLocale()
  return new Date(value).toLocaleDateString(locale.value === 'en' ? 'en-US' : 'ko-KR')
}

function formatRelativeDate(value: string | Date) {
  const { locale } = useLocale()
  const localeCode = locale.value === 'en' ? 'en-US' : 'ko-KR'
  const date = new Date(value)
  const now = new Date()
  const diff = now.getTime() - date.getTime()

  if (diff < 86_400_000) {
    return date.toLocaleTimeString(localeCode, { hour: '2-digit', minute: '2-digit' })
  }

  return date.toLocaleDateString(localeCode)
}

export function useUi() {
  const { text } = useLocale()
  const difficultyLabels: Record<'Easy' | 'Medium' | 'Hard', string> = {
    Easy: text('쉬움', 'Easy'),
    Medium: text('보통', 'Medium'),
    Hard: text('어려움', 'Hard'),
  }

  return {
    difficultyClasses,
    difficultyLabels,
    tierClasses,
    problemTierScale,
    getProblemTierMeta,
    getProblemVisibilityLabel,
    getJudgeDataStatusLabel,
    getProblemVerificationLabel,
    getTierClass,
    hasProblemTier,
    getDifficultyTone,
    getVerdictClass,
    getVerdictLabel,
    getLanguageLabel,
    formatSourceLength,
    getPaginationWindow,
    formatDate,
    formatDateTime,
    formatRelativeDate,
  }
}

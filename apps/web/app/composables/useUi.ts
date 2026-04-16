const verdictLabels: Record<string, string> = {
  ACCEPTED: '정답',
  WRONG_ANSWER: '오답',
  TIME_LIMIT_EXCEEDED: '시간 초과',
  MEMORY_LIMIT_EXCEEDED: '메모리 초과',
  RUNTIME_ERROR: '런타임 에러',
  COMPILATION_ERROR: '컴파일 에러',
  OUTPUT_LIMIT_EXCEEDED: '출력 초과',
  PRESENTATION_ERROR: '출력 형식 오류',
  SYSTEM_ERROR: '시스템 에러',
  PARTIAL: '부분 점수',
  PENDING: '채점 대기',
  RUNNING: '채점 중',
  QUEUED: '대기 중',
  COMPLETED: '완료',
  FAILED: '실패',
}

const tierClasses: Record<string, string> = {
  Bronze: 'bg-amber-700/10 text-amber-700 border-amber-700/20',
  Silver: 'bg-slate-400/10 text-slate-500 border-slate-400/20',
  Gold: 'bg-yellow-500/10 text-yellow-600 border-yellow-500/20',
  Platinum: 'bg-teal-500/10 text-teal-600 border-teal-500/20',
  Diamond: 'bg-sky-500/10 text-sky-500 border-sky-500/20',
  Meteorite: 'bg-rose-500/10 text-rose-600 border-rose-500/20',
  Mithril: 'bg-indigo-500/10 text-indigo-600 border-indigo-500/20',
  Demigod: 'bg-fuchsia-500/10 text-fuchsia-600 border-fuchsia-500/20',
  Eternity: 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20',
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
  { index: 25, label: 'Meteorite', family: 'Meteorite', score: 1920 },
  { index: 26, label: 'Mithril', family: 'Mithril', score: 2110 },
  { index: 27, label: 'Demigod', family: 'Demigod', score: 2320 },
  { index: 28, label: 'Eternity', family: 'Eternity', score: 2550 },
] as const

const visibilityLabels: Record<string, string> = {
  DRAFT: '비공개 초안',
  PUBLIC: '공개',
}

const judgeDataStatusLabels: Record<string, string> = {
  EMPTY: '채점 데이터 미준비',
  READY: '채점 데이터 준비됨',
}

const verificationStatusLabels: Record<string, string> = {
  PENDING: '검증 필요',
  VERIFIED: '검증 완료',
}

const difficultyClasses: Record<'Easy' | 'Medium' | 'Hard', string> = {
  Easy: 'bg-green-500/10 text-green-600 border-green-500/20',
  Medium: 'bg-yellow-500/10 text-yellow-600 border-yellow-500/20',
  Hard: 'bg-red-500/10 text-red-600 border-red-500/20',
}

const difficultyLabels: Record<'Easy' | 'Medium' | 'Hard', string> = {
  Easy: '쉬움',
  Medium: '보통',
  Hard: '어려움',
}

const languageLabels: Record<string, string> = {
  cpp17: 'C++17',
  python3: 'Python 3',
  java17: 'Java 17',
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
  return visibilityLabels[String(value ?? '').trim()] || value || '비공개 초안'
}

function getJudgeDataStatusLabel(value?: string | null) {
  return judgeDataStatusLabels[String(value ?? '').trim()] || value || '채점 데이터 미준비'
}

function getProblemVerificationLabel(value?: string | null) {
  return verificationStatusLabels[String(value ?? '').trim()] || value || '검증 필요'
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
    key === 'PRESENTATION_ERROR'
  ) {
    return 'bg-red-500/10 text-red-600 border-red-500/20'
  }
  return 'bg-muted text-muted-foreground'
}

function getVerdictLabel(status?: string | null, verdict?: string | null) {
  return verdictLabels[verdict || status || 'PENDING'] || verdict || status || '결과 없음'
}

function getLanguageLabel(languageKey?: string | null) {
  return languageLabels[languageKey || ''] || languageKey || '-'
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
  return new Date(value).toLocaleString('ko-KR', {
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
  return new Date(value).toLocaleDateString('ko-KR')
}

function formatRelativeDate(value: string | Date) {
  const date = new Date(value)
  const now = new Date()
  const diff = now.getTime() - date.getTime()

  if (diff < 86_400_000) {
    return date.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })
  }

  return date.toLocaleDateString('ko-KR')
}

export function useUi() {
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
    getPaginationWindow,
    formatDate,
    formatDateTime,
    formatRelativeDate,
  }
}

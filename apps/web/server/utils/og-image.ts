import sharp from 'sharp'

const width = 1200
const height = 630

type ContentOgKind = 'post' | 'workbook' | 'profile' | 'page'

type CardInput = {
  accent: string
  eyebrow: string
  title: string
  subtitle: string
  meta: string
  footer?: string | null
  variant?: 'problem' | 'content'
}

export function createDefaultOgPng() {
  return createContentOgPng({
    kind: 'page',
    label: 'Leesu',
    headline: 'Online Judge',
    detail: 'Algorithm platform',
    footer: 'Home',
  })
}

export function createProblemOgPng(input: {
  number: string
  tier?: string | null
  track?: string | null
}) {
  const problemNumber = sanitizeText(input.number, 12) || '0'
  const tier = sanitizeText(input.tier, 18) || 'Unrated'
  const track = sanitizeText(input.track, 18)

  return renderCard({
    accent: getTierColor(tier),
    eyebrow: track ? `${track} PROBLEM` : 'PROBLEM',
    title: `#${problemNumber}`,
    subtitle: tier.toUpperCase(),
    meta: track ? `${track} track problem` : 'Tiered problem',
    footer: 'Leesu Online Judge',
    variant: 'problem',
  })
}

export function createContentOgPng(input: {
  kind: ContentOgKind
  label: string
  headline: string
  detail?: string | null
  footer?: string | null
}) {
  return renderCard({
    accent: getContentColor(input.kind),
    eyebrow: sanitizeText(input.label, 24) || 'LEESU',
    title: sanitizeText(input.headline, 34) || 'Online Judge',
    subtitle: sanitizeText(input.detail, 54) || 'Leesu Online Judge',
    meta: sanitizeText(input.footer, 32) || 'Share preview',
    footer: 'Leesu Online Judge',
  })
}

async function renderCard(input: CardInput) {
  const svg = createCardSvg(input)
  return await sharp(Buffer.from(svg)).png().toBuffer()
}

async function renderDefaultCard() {
  return await sharp(Buffer.from(createDefaultSvg())).png().toBuffer()
}

function createDefaultSvg() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="defaultBg" x1="0" y1="0" x2="${width}" y2="${height}" gradientUnits="userSpaceOnUse">
      <stop stop-color="#020617"/>
      <stop offset="0.52" stop-color="#0f172a"/>
      <stop offset="1" stop-color="#312e81"/>
    </linearGradient>
    <linearGradient id="defaultCard" x1="84" y1="72" x2="1116" y2="558" gradientUnits="userSpaceOnUse">
      <stop stop-color="#111827"/>
      <stop offset="0.56" stop-color="#0b1020"/>
      <stop offset="1" stop-color="#020617"/>
    </linearGradient>
    <linearGradient id="defaultAccent" x1="132" y1="418" x2="672" y2="418" gradientUnits="userSpaceOnUse">
      <stop stop-color="#8b5cf6"/>
      <stop offset="1" stop-color="#14b8a6"/>
    </linearGradient>
    <linearGradient id="logo" x1="12" y1="12" x2="84" y2="84" gradientUnits="userSpaceOnUse">
      <stop stop-color="#7c3aed"/>
      <stop offset="1" stop-color="#a855f7"/>
    </linearGradient>
    <filter id="defaultShadow" x="0" y="0" width="${width}" height="${height}" color-interpolation-filters="sRGB">
      <feDropShadow dx="0" dy="26" stdDeviation="28" flood-color="#020617" flood-opacity="0.45"/>
    </filter>
  </defs>

  <rect width="${width}" height="${height}" fill="url(#defaultBg)"/>
  <circle cx="1058" cy="94" r="260" fill="#7c3aed" opacity="0.24"/>
  <circle cx="88" cy="560" r="230" fill="#14b8a6" opacity="0.18"/>
  <path d="M438 72H874L694 558H258L438 72Z" fill="#1e1b4b" opacity="0.22"/>
  <path d="M840 72H1116L936 558H660L840 72Z" fill="#0f766e" opacity="0.10"/>

  <rect x="58" y="58" width="1084" height="514" rx="40" fill="#ffffff" opacity="0.08"/>
  <rect x="82" y="82" width="1036" height="466" rx="32" fill="url(#defaultCard)" filter="url(#defaultShadow)"/>
  <rect x="100" y="100" width="1000" height="430" rx="26" stroke="#ffffff" stroke-opacity="0.09" stroke-width="1"/>

  ${renderLogo(132, 108, 86)}
  <text x="238" y="154" fill="#f8fafc" font-family="${fontStack()}" font-size="48" font-weight="900" letter-spacing="1">LEESU</text>
  <text x="241" y="187" fill="#c4b5fd" font-family="${fontStack()}" font-size="20" font-weight="800" letter-spacing="6">ONLINE JUDGE</text>

  <text x="132" y="316" fill="#f8fafc" font-family="${fontStack()}" font-size="92" font-weight="900" letter-spacing="-4">Online Judge</text>
  <text x="136" y="388" fill="#cbd5e1" font-family="${fontStack()}" font-size="30" font-weight="700">문제를 풀고, 제출하고, 랭킹을 확인하세요.</text>

  <rect x="132" y="414" width="540" height="10" rx="5" fill="url(#defaultAccent)" opacity="0.95"/>
  <text x="136" y="486" fill="#94a3b8" font-family="${fontStack()}" font-size="22" font-weight="800" letter-spacing="0.5">Problems · Submissions · Rankings</text>
  <text x="136" y="516" fill="#64748b" font-family="${fontStack()}" font-size="17" font-weight="700" letter-spacing="0.7">Leesu Online Judge</text>

  <g transform="translate(786 157)">
    <rect x="0" y="0" width="282" height="316" rx="34" fill="#ffffff" opacity="0.07"/>
    <rect x="18" y="18" width="246" height="280" rx="28" stroke="#ffffff" stroke-opacity="0.12"/>
    <circle cx="141" cy="94" r="60" fill="#8b5cf6" opacity="0.18"/>
    <circle cx="141" cy="94" r="40" stroke="#a78bfa" stroke-width="2" opacity="0.45"/>
    <text x="141" y="109" text-anchor="middle" fill="#f8fafc" font-family="${fontStack()}" font-size="42" font-weight="900">AC</text>

    <rect x="50" y="176" width="182" height="2" rx="1" fill="#ffffff" opacity="0.13"/>
    <rect x="55" y="210" width="48" height="52" rx="16" fill="#14b8a6" opacity="0.72"/>
    <rect x="117" y="188" width="48" height="74" rx="16" fill="#8b5cf6" opacity="0.78"/>
    <rect x="179" y="222" width="48" height="40" rx="16" fill="#38bdf8" opacity="0.62"/>
    <text x="141" y="286" text-anchor="middle" fill="#cbd5e1" font-family="${fontStack()}" font-size="20" font-weight="800">Accepted</text>
  </g>
</svg>`
}

function createCardSvg(input: CardInput) {
  const accent = input.accent
  const accentSoft = hexToRgba(accent, 0.2)
  const accentStrong = hexToRgba(accent, 0.88)
  const isProblem = input.variant === 'problem'
  const titleFontSize = isProblem ? 104 : fitFontSize(input.title, 88, 58, 780)
  const title = escapeSvg(truncateForWidth(input.title, titleFontSize, 780))
  const subtitleFontSize = fitFontSize(input.subtitle, isProblem ? 46 : 42, 28, 620)
  const subtitle = escapeSvg(
    truncateForWidth(input.subtitle, subtitleFontSize, 620),
  )
  const eyebrow = escapeSvg(input.eyebrow.toUpperCase())
  const meta = escapeSvg(truncateForWidth(input.meta, 25, 760))
  const footer = escapeSvg(
    truncateForWidth(input.footer || 'Leesu Online Judge', 18, 760),
  )

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="${width}" y2="${height}" gradientUnits="userSpaceOnUse">
      <stop stop-color="#020617"/>
      <stop offset="0.48" stop-color="#111827"/>
      <stop offset="1" stop-color="#312e81"/>
    </linearGradient>
    <linearGradient id="card" x1="92" y1="82" x2="1110" y2="548" gradientUnits="userSpaceOnUse">
      <stop stop-color="#0f172a"/>
      <stop offset="1" stop-color="#020617"/>
    </linearGradient>
    <linearGradient id="logo" x1="12" y1="12" x2="84" y2="84" gradientUnits="userSpaceOnUse">
      <stop stop-color="#7c3aed"/>
      <stop offset="1" stop-color="#a855f7"/>
    </linearGradient>
    <linearGradient id="accent" x1="136" y1="416" x2="670" y2="416" gradientUnits="userSpaceOnUse">
      <stop stop-color="${accent}"/>
      <stop offset="1" stop-color="${accent}" stop-opacity="0.32"/>
    </linearGradient>
    <filter id="softShadow" x="0" y="0" width="${width}" height="${height}" color-interpolation-filters="sRGB">
      <feDropShadow dx="0" dy="24" stdDeviation="26" flood-color="#020617" flood-opacity="0.42"/>
    </filter>
  </defs>

  <rect width="${width}" height="${height}" fill="url(#bg)"/>
  <circle cx="1060" cy="88" r="250" fill="${accent}" opacity="0.22"/>
  <circle cx="76" cy="560" r="220" fill="#14b8a6" opacity="0.20"/>
  <path d="M944 110C1016 138 1068 196 1090 272" stroke="${accent}" stroke-width="18" stroke-linecap="round" opacity="0.28"/>
  <path d="M1012 118C1060 152 1094 198 1110 256" stroke="#ffffff" stroke-width="2" stroke-linecap="round" opacity="0.16"/>

  <rect x="58" y="58" width="1084" height="514" rx="38" fill="#ffffff" opacity="0.09"/>
  <rect x="82" y="82" width="1036" height="466" rx="30" fill="url(#card)" filter="url(#softShadow)"/>
  <rect x="100" y="100" width="1000" height="430" rx="24" stroke="#ffffff" stroke-opacity="0.08" stroke-width="1"/>

  ${renderLogo(132, 108, 86)}
  <text x="238" y="154" fill="#f8fafc" font-family="${fontStack()}" font-size="48" font-weight="900" letter-spacing="1">LEESU</text>
  <text x="241" y="187" fill="#c4b5fd" font-family="${fontStack()}" font-size="20" font-weight="800" letter-spacing="6">ONLINE JUDGE</text>

  <text x="136" y="242" fill="${accent}" font-family="${fontStack()}" font-size="22" font-weight="900" letter-spacing="6">${eyebrow}</text>
  <text x="136" y="${isProblem ? 354 : 342}" fill="#f8fafc" font-family="${fontStack()}" font-size="${titleFontSize}" font-weight="900" letter-spacing="${isProblem ? -4 : -3}">${title}</text>

  <rect x="136" y="382" width="700" height="82" rx="29" fill="url(#accent)" opacity="0.96"/>
  <rect x="136" y="382" width="700" height="82" rx="29" stroke="#ffffff" stroke-opacity="0.14"/>
  <text x="176" y="437" fill="#ffffff" font-family="${fontStack()}" font-size="${subtitleFontSize}" font-weight="900" letter-spacing="-1">${subtitle}</text>

  <text x="140" y="504" fill="#94a3b8" font-family="${fontStack()}" font-size="25" font-weight="700" letter-spacing="1.4">${meta}</text>
  <text x="140" y="524" fill="#64748b" font-family="${fontStack()}" font-size="18" font-weight="700" letter-spacing="0.8">${footer}</text>

  <g opacity="0.92">
    <rect x="862" y="322" width="30" height="96" rx="15" fill="${accentStrong}"/>
    <rect x="910" y="282" width="30" height="136" rx="15" fill="${accentStrong}" opacity="0.82"/>
    <rect x="958" y="236" width="30" height="182" rx="15" fill="${accentStrong}" opacity="0.72"/>
    <rect x="1006" y="196" width="30" height="222" rx="15" fill="${accentStrong}" opacity="0.62"/>
    <rect x="1054" y="154" width="30" height="264" rx="15" fill="${accentStrong}" opacity="0.52"/>
  </g>
  <circle cx="926" cy="172" r="72" fill="${accentSoft}"/>
  <circle cx="926" cy="172" r="42" stroke="${accent}" stroke-opacity="0.38" stroke-width="2"/>
</svg>`
}

function renderLogo(x: number, y: number, size: number) {
  const scale = size / 96

  return `<g transform="translate(${x} ${y}) scale(${scale})">
    <rect x="10" y="10" width="76" height="76" rx="24" fill="url(#logo)"/>
    <path d="M31 28C31 24.6863 33.6863 22 37 22H43V58H63V64C63 67.3137 60.3137 70 57 70H37C33.6863 70 31 67.3137 31 64V28Z" fill="white"/>
    <path d="M54 28L67 38.5L54 49" stroke="white" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
  </g>`
}

function fontStack() {
  return 'Noto Sans CJK KR, Noto Sans KR, DejaVu Sans, sans-serif'
}

function sanitizeText(value: unknown, maxLength: number) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
}

function fitFontSize(
  value: string,
  maxFontSize: number,
  minFontSize: number,
  maxWidth: number,
) {
  for (let fontSize = maxFontSize; fontSize >= minFontSize; fontSize -= 2) {
    if (estimateTextWidth(value, fontSize) <= maxWidth) {
      return fontSize
    }
  }

  return minFontSize
}

function truncateForWidth(value: string, fontSize: number, maxWidth: number) {
  if (estimateTextWidth(value, fontSize) <= maxWidth) {
    return value
  }

  let output = ''
  for (const char of value) {
    const next = `${output}${char}...`
    if (estimateTextWidth(next, fontSize) > maxWidth) {
      break
    }
    output += char
  }

  return `${output.trimEnd()}...`
}

function estimateTextWidth(value: string, fontSize: number) {
  let total = 0

  for (const char of value) {
    const codePoint = char.codePointAt(0) ?? 0
    if (char === ' ') total += fontSize * 0.34
    else if (codePoint > 0x2e80) total += fontSize * 0.92
    else if (/[ilI1]/.test(char)) total += fontSize * 0.34
    else if (/[mwMW]/.test(char)) total += fontSize * 0.82
    else total += fontSize * 0.58
  }

  return total
}

function escapeSvg(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function getTierColor(tier: string) {
  const family = tier.trim().split(' ')[0]
  const colors: Record<string, string> = {
    Bronze: '#b45309',
    Silver: '#94a3b8',
    Gold: '#eab308',
    Platinum: '#14b8a6',
    Diamond: '#0ea5e9',
    Mithril: '#2563eb',
    Astra: '#6366f1',
    Paragon: '#d946ef',
    Zenith: '#f43f5e',
    Unrated: '#64748b',
  }

  return colors[family] ?? colors.Unrated
}

function getContentColor(kind: ContentOgKind) {
  const colors: Record<ContentOgKind, string> = {
    post: '#3b82f6',
    workbook: '#14b8a6',
    profile: '#d946ef',
    page: '#6366f1',
  }

  return colors[kind]
}

function hexToRgba(hex: string, alpha: number) {
  const normalized = hex.replace('#', '')
  const red = Number.parseInt(normalized.slice(0, 2), 16)
  const green = Number.parseInt(normalized.slice(2, 4), 16)
  const blue = Number.parseInt(normalized.slice(4, 6), 16)

  return `rgba(${red}, ${green}, ${blue}, ${alpha})`
}

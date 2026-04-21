import { deflateSync } from 'node:zlib'

const width = 1200
const height = 630

type Color = [number, number, number]

export function createDefaultOgPng() {
  const raw = createCanvas()

  fillCircle(raw, 1104, 94, 150, [168, 85, 247])
  fillCircle(raw, 90, 544, 126, [20, 184, 166])
  drawBaseCard(raw)
  drawBrandMark(raw, 130, 128, 116)

  drawText(raw, 'LEESU', 286, 130, 16, [255, 255, 255])
  drawText(raw, 'ONLINE JUDGE', 292, 238, 7, [196, 181, 253])
  drawText(raw, 'ALGORITHM PROBLEMS', 136, 342, 6, [226, 232, 240])
  drawText(raw, 'SUBMISSIONS / RANKINGS / CONTEST TOOLS', 138, 404, 4, [
    148,
    163,
    184,
  ])

  drawPill(raw, 742, 360, 'C++17', [20, 184, 166], 3)
  drawPill(raw, 866, 360, 'PYTHON', [59, 130, 246], 3)
  drawPill(raw, 1010, 360, 'FAST', [245, 158, 11], 3)
  fillRect(raw, 136, 482, 928, 2, [99, 102, 241])

  return encodePng(raw)
}

export function createProblemOgPng(input: {
  number: string
  tier?: string | null
}) {
  const raw = createCanvas()
  const problemNumber = sanitizeLabel(input.number, 12) || '0'
  const tier = sanitizeLabel(input.tier, 18) || 'Unrated'
  const tierColor = getTierColor(tier)

  fillCircle(raw, 1040, 104, 176, tierColor)
  fillCircle(raw, 84, 546, 124, [20, 184, 166])
  drawBaseCard(raw)
  drawBrandMark(raw, 134, 124, 92)

  drawText(raw, 'PROBLEM', 260, 128, 8, [196, 181, 253])
  drawText(raw, `#${problemNumber}`, 260, 196, 12, [255, 255, 255])

  const badgeWidth = Math.min(820, Math.max(330, textWidth(tier, 13) + 72))
  fillRoundedRect(raw, 136, 324, badgeWidth, 128, 34, tierColor, 0.24)
  fillRoundedRect(raw, 136, 324, badgeWidth, 128, 34, [255, 255, 255], 0.08)
  drawText(raw, tier.toUpperCase(), 172, 342, 13, [255, 255, 255])

  const footerLabel = 'TIERED PROBLEM'
  drawText(raw, 'LEESU ONLINE JUDGE', 140, 498, 5, [148, 163, 184])
  drawText(
    raw,
    footerLabel,
    1102 - textWidth(footerLabel, 5),
    498,
    5,
    [226, 232, 240],
  )

  drawTierBars(raw, 848, 160, tierColor)

  return encodePng(raw)
}

function createCanvas() {
  const channels = 3
  const stride = width * channels + 1
  const raw = Buffer.alloc(stride * height)

  for (let y = 0; y < height; y += 1) {
    const row = y * stride
    raw[row] = 0

    for (let x = 0; x < width; x += 1) {
      const t = x / (width - 1)
      const glowA = Math.max(0, 1 - distance(x, y, 980, 88) / 560)
      const glowB = Math.max(0, 1 - distance(x, y, 170, 560) / 420)
      const offset = row + 1 + x * channels
      raw[offset] = clampColor(10 + 30 * t + 90 * glowA + 20 * glowB)
      raw[offset + 1] = clampColor(16 + 14 * t + 22 * glowA + 54 * glowB)
      raw[offset + 2] = clampColor(30 + 64 * t + 126 * glowA + 78 * glowB)
    }
  }

  return raw
}

function drawBaseCard(raw: Buffer) {
  fillRoundedRect(raw, 58, 58, 1084, 514, 36, [255, 255, 255], 0.1)
  fillRoundedRect(raw, 82, 82, 1036, 466, 28, [5, 10, 24], 0.82)
  fillRoundedRect(raw, 98, 98, 1004, 434, 22, [15, 23, 42], 0.64)
}

function drawBrandMark(raw: Buffer, x: number, y: number, size: number) {
  const scale = size / 96
  fillRoundedGradientRect(
    raw,
    x + Math.round(10 * scale),
    y + Math.round(10 * scale),
    Math.round(76 * scale),
    Math.round(76 * scale),
    Math.round(24 * scale),
    [124, 58, 237],
    [168, 85, 247],
  )
  fillLeesuL(raw, x, y, scale, [255, 255, 255])
  drawThickLine(
    raw,
    x + 54 * scale,
    y + 28 * scale,
    x + 67 * scale,
    y + 38.5 * scale,
    6 * scale,
    [255, 255, 255],
  )
  drawThickLine(
    raw,
    x + 67 * scale,
    y + 38.5 * scale,
    x + 54 * scale,
    y + 49 * scale,
    6 * scale,
    [255, 255, 255],
  )
}

function drawTierBars(raw: Buffer, x: number, y: number, color: Color) {
  for (let index = 0; index < 5; index += 1) {
    const barHeight = 46 + index * 24
    fillRoundedRect(
      raw,
      x + index * 44,
      y + 190 - barHeight,
      26,
      barHeight,
      13,
      color,
      0.2 + index * 0.08,
    )
  }
}

function drawPill(
  raw: Buffer,
  x: number,
  y: number,
  label: string,
  color: Color,
  scale: number,
) {
  const pillWidth = textWidth(label, scale) + 40
  fillRoundedRect(raw, x, y, pillWidth, 52, 26, color, 0.22)
  drawText(raw, label, x + 20, y + 16, scale, [226, 232, 240])
}

function fillLeesuL(
  raw: Buffer,
  x: number,
  y: number,
  scale: number,
  color: Color,
) {
  const minX = Math.floor(x + 30 * scale)
  const maxX = Math.ceil(x + 64 * scale)
  const minY = Math.floor(y + 21 * scale)
  const maxY = Math.ceil(y + 71 * scale)

  for (let py = minY; py <= maxY; py += 1) {
    const logoY = (py + 0.5 - y) / scale
    let left: number | null = null
    let right: number | null = null

    if (logoY >= 22 && logoY < 28) {
      const dy = logoY - 28
      left = 37 - Math.sqrt(Math.max(0, 36 - dy * dy))
      right = 43
    } else if (logoY >= 28 && logoY < 58) {
      left = 31
      right = 43
    } else if (logoY >= 58 && logoY < 64) {
      left = 31
      right = 63
    } else if (logoY >= 64 && logoY <= 70) {
      const dy = logoY - 64
      left = 37 - Math.sqrt(Math.max(0, 36 - dy * dy))
      right = 57 + Math.sqrt(Math.max(0, 36 - dy * dy))
    }

    if (left === null || right === null) continue

    for (let px = minX; px <= maxX; px += 1) {
      const logoX = (px + 0.5 - x) / scale
      if (logoX < left || logoX > right) continue
      setPixel(raw, px, py, color)
    }
  }
}

function drawThickLine(
  raw: Buffer,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  thickness: number,
  color: Color,
) {
  const radius = thickness / 2
  const minX = Math.floor(Math.min(x1, x2) - radius)
  const maxX = Math.ceil(Math.max(x1, x2) + radius)
  const minY = Math.floor(Math.min(y1, y2) - radius)
  const maxY = Math.ceil(Math.max(y1, y2) + radius)
  const dx = x2 - x1
  const dy = y2 - y1
  const lengthSquared = dx * dx + dy * dy

  for (let py = minY; py <= maxY; py += 1) {
    for (let px = minX; px <= maxX; px += 1) {
      const t =
        lengthSquared === 0
          ? 0
          : Math.max(
              0,
              Math.min(
                1,
                ((px + 0.5 - x1) * dx + (py + 0.5 - y1) * dy) /
                  lengthSquared,
              ),
            )
      const closestX = x1 + dx * t
      const closestY = y1 + dy * t
      const distanceX = px + 0.5 - closestX
      const distanceY = py + 0.5 - closestY
      if (distanceX * distanceX + distanceY * distanceY > radius * radius) {
        continue
      }
      setPixel(raw, px, py, color)
    }
  }
}

function fillRect(
  raw: Buffer,
  x: number,
  y: number,
  rectWidth: number,
  rectHeight: number,
  color: Color,
) {
  const channels = 3
  const stride = width * channels + 1
  const maxY = Math.min(height, y + rectHeight)
  const maxX = Math.min(width, x + rectWidth)

  for (let py = Math.max(0, y); py < maxY; py += 1) {
    const row = py * stride
    for (let px = Math.max(0, x); px < maxX; px += 1) {
      const offset = row + 1 + px * channels
      raw[offset] = color[0]
      raw[offset + 1] = color[1]
      raw[offset + 2] = color[2]
    }
  }
}

function fillRoundedRect(
  raw: Buffer,
  x: number,
  y: number,
  rectWidth: number,
  rectHeight: number,
  radius: number,
  color: Color,
  alpha = 1,
) {
  const channels = 3
  const stride = width * channels + 1
  const maxY = Math.min(height, y + rectHeight)
  const maxX = Math.min(width, x + rectWidth)

  for (let py = Math.max(0, y); py < maxY; py += 1) {
    const row = py * stride
    for (let px = Math.max(0, x); px < maxX; px += 1) {
      const dx = Math.max(
        x + radius - px,
        0,
        px - (x + rectWidth - radius - 1),
      )
      const dy = Math.max(
        y + radius - py,
        0,
        py - (y + rectHeight - radius - 1),
      )
      if (dx * dx + dy * dy > radius * radius) continue

      blendPixel(raw, row + 1 + px * channels, color, alpha)
    }
  }
}

function fillRoundedGradientRect(
  raw: Buffer,
  x: number,
  y: number,
  rectWidth: number,
  rectHeight: number,
  radius: number,
  from: Color,
  to: Color,
) {
  const maxY = Math.min(height, y + rectHeight)
  const maxX = Math.min(width, x + rectWidth)

  for (let py = Math.max(0, y); py < maxY; py += 1) {
    for (let px = Math.max(0, x); px < maxX; px += 1) {
      const dx = Math.max(
        x + radius - px,
        0,
        px - (x + rectWidth - radius - 1),
      )
      const dy = Math.max(
        y + radius - py,
        0,
        py - (y + rectHeight - radius - 1),
      )
      if (dx * dx + dy * dy > radius * radius) continue

      const t =
        ((px - x) / Math.max(1, rectWidth) +
          (py - y) / Math.max(1, rectHeight)) /
        2
      setPixel(raw, px, py, [
        clampColor(from[0] * (1 - t) + to[0] * t),
        clampColor(from[1] * (1 - t) + to[1] * t),
        clampColor(from[2] * (1 - t) + to[2] * t),
      ])
    }
  }
}

function fillCircle(
  raw: Buffer,
  cx: number,
  cy: number,
  radius: number,
  color: Color,
) {
  const channels = 3
  const stride = width * channels + 1
  const maxY = Math.min(height, cy + radius)
  const maxX = Math.min(width, cx + radius)
  const radiusSquared = radius * radius

  for (let y = Math.max(0, cy - radius); y < maxY; y += 1) {
    const row = y * stride
    for (let x = Math.max(0, cx - radius); x < maxX; x += 1) {
      const dx = x - cx
      const dy = y - cy
      const distanceSquared = dx * dx + dy * dy
      if (distanceSquared > radiusSquared) continue

      const alpha = Math.max(0, 1 - distanceSquared / radiusSquared) * 0.38
      blendPixel(raw, row + 1 + x * channels, color, alpha)
    }
  }
}

function setPixel(raw: Buffer, x: number, y: number, color: Color) {
  if (x < 0 || x >= width || y < 0 || y >= height) return

  const channels = 3
  const stride = width * channels + 1
  const offset = y * stride + 1 + x * channels
  raw[offset] = color[0]
  raw[offset + 1] = color[1]
  raw[offset + 2] = color[2]
}

function drawText(
  raw: Buffer,
  text: string,
  x: number,
  y: number,
  scale: number,
  color: Color,
) {
  let cursorX = x

  for (const char of text.toUpperCase()) {
    if (char === ' ') {
      cursorX += scale * 4
      continue
    }

    const glyph = font[char] ?? font['?']
    for (let row = 0; row < glyph.length; row += 1) {
      for (let column = 0; column < glyph[row].length; column += 1) {
        if (glyph[row][column] !== '1') continue
        fillRect(
          raw,
          cursorX + column * scale,
          y + row * scale,
          scale,
          scale,
          color,
        )
      }
    }

    cursorX += (glyph[0].length + 1) * scale
  }
}

function textWidth(text: string, scale: number) {
  let width = 0
  for (const char of text.toUpperCase()) {
    if (char === ' ') {
      width += scale * 4
      continue
    }
    const glyph = font[char] ?? font['?']
    width += (glyph[0].length + 1) * scale
  }
  return width
}

function sanitizeLabel(value: unknown, maxLength: number) {
  return String(value ?? '')
    .replace(/[^a-zA-Z0-9#+./ _-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
}

function getTierColor(tier: string): Color {
  const family = tier.trim().split(' ')[0]
  const colors: Record<string, Color> = {
    Bronze: [180, 83, 9],
    Silver: [148, 163, 184],
    Gold: [234, 179, 8],
    Platinum: [20, 184, 166],
    Diamond: [14, 165, 233],
    Mithril: [37, 99, 235],
    Astra: [99, 102, 241],
    Paragon: [217, 70, 239],
    Zenith: [244, 63, 94],
    Unrated: [100, 116, 139],
  }

  return colors[family] ?? colors.Unrated
}

function blendPixel(raw: Buffer, offset: number, color: Color, alpha: number) {
  raw[offset] = clampColor(raw[offset] * (1 - alpha) + color[0] * alpha)
  raw[offset + 1] = clampColor(raw[offset + 1] * (1 - alpha) + color[1] * alpha)
  raw[offset + 2] = clampColor(raw[offset + 2] * (1 - alpha) + color[2] * alpha)
}

function clampColor(value: number) {
  return Math.max(0, Math.min(255, Math.round(value)))
}

function distance(x: number, y: number, cx: number, cy: number) {
  return Math.hypot(x - cx, y - cy)
}

function encodePng(raw: Buffer) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    createChunk('IHDR', ihdr),
    createChunk('IDAT', deflateSync(raw, { level: 9 })),
    createChunk('IEND', Buffer.alloc(0)),
  ])
}

function createChunk(type: string, data: Buffer) {
  const typeBuffer = Buffer.from(type, 'ascii')
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)

  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0)

  return Buffer.concat([length, typeBuffer, data, crc])
}

function crc32(buffer: Buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

const font: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '10101', '01010'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '10000', '11110', '00001', '00001', '11110'],
  '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  '#': ['01010', '01010', '11111', '01010', '11111', '01010', '01010'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  '/': ['00001', '00001', '00010', '00100', '01000', '10000', '10000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '_': ['00000', '00000', '00000', '00000', '00000', '00000', '11111'],
  '?': ['01110', '10001', '00001', '00010', '00100', '00000', '00100'],
}

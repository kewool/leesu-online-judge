import { deflateSync } from 'node:zlib'
import { defineEventHandler, setHeader } from 'h3'

const width = 1200
const height = 630
let cachedImage: Buffer | null = null

export default defineEventHandler((event) => {
  cachedImage ??= createPng()

  setHeader(event, 'content-type', 'image/png')
  setHeader(event, 'cache-control', 'public, max-age=31536000, immutable')
  return cachedImage
})

function createPng() {
  const channels = 3
  const stride = width * channels + 1
  const raw = Buffer.alloc(stride * height)

  for (let y = 0; y < height; y += 1) {
    const row = y * stride
    raw[row] = 0

    for (let x = 0; x < width; x += 1) {
      const t = (x / (width - 1) + y / (height - 1)) / 2
      const glow = Math.max(0, 1 - distance(x, y, 860, 170) / 520)
      const offset = row + 1 + x * channels
      raw[offset] = Math.round(8 + 226 * t + 34 * glow)
      raw[offset + 1] = Math.round(17 + 167 * t + 36 * glow)
      raw[offset + 2] = Math.round(31 + 44 * t + 42 * glow)
    }
  }

  fillRect(raw, 90, 96, 132, 132, [42, 82, 92])
  fillRect(raw, 126, 138, 20, 47, [255, 255, 255])
  fillRect(raw, 126, 169, 62, 17, [255, 255, 255])
  fillRect(raw, 166, 138, 22, 18, [242, 184, 75])

  fillRect(raw, 94, 304, 610, 18, [255, 255, 255])
  fillRect(raw, 94, 354, 430, 14, [216, 229, 234])
  fillRect(raw, 94, 482, 730, 10, [206, 218, 224])
  fillRect(raw, 94, 516, 520, 10, [206, 218, 224])

  fillRect(raw, 820, 162, 210, 10, [255, 255, 255])
  fillRect(raw, 820, 202, 270, 10, [255, 255, 255])
  fillRect(raw, 820, 242, 170, 10, [255, 255, 255])
  fillRect(raw, 72, 510, 1060, 4, [255, 255, 255])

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

function fillRect(
  raw: Buffer,
  x: number,
  y: number,
  rectWidth: number,
  rectHeight: number,
  color: [number, number, number],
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

function distance(x: number, y: number, cx: number, cy: number) {
  return Math.hypot(x - cx, y - cy)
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

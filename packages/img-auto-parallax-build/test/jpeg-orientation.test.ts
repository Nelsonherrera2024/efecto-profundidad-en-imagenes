import { Buffer } from 'node:buffer'
import jpeg from 'jpeg-js'
import { expect, it } from 'vitest'
import { decodeImage } from '../src/node'

const data = Uint8Array.from([10, 45, 90, 140, 195, 245].flatMap(v => [v, v, v, 255]))
const photo = jpeg.encode({ width: 3, height: 2, data }, 100).data

function withExif(tiff: Buffer): Buffer {
  const prefix = Buffer.from('ffe10000457869660000', 'hex')
  prefix.writeUInt16BE(prefix.length - 2 + tiff.length, 2)
  return Buffer.concat([
    photo.subarray(0, 2),
    prefix,
    tiff,
    photo.subarray(2),
  ])
}

it.each([
  [1, 'ABCDEF'],
  [2, 'CBAFED'],
  [3, 'FEDCBA'],
  [4, 'DEFABC'],
  [5, 'ADBECF'],
  [6, 'DAEBFC'],
  [7, 'FCEBDA'],
  [8, 'CFBEAD'],
] as const)('orients the JPEG pixels for EXIF orientation %i', (orientation, order) => {
  const tiff = orientation % 2
    ? Buffer.from('49492a0008000000010012010300010000000000000000000000', 'hex')
    : Buffer.from('4d4d002a00000008000101120003000000010000000000000000', 'hex')
  tiff[orientation % 2
    ? 18
    : 19] = orientation
  const image = decodeImage(withExif(tiff))
  const original = decodeImage(photo)
  expect([image.width, image.height]).toEqual(orientation < 5
    ? [3, 2]
    : [2, 3])
  const expected = Array.from(order).flatMap((letter) => {
    const start = (letter.charCodeAt(0) - 65) * 4
    return Array.from(original.data.subarray(start, start + 4))
  })
  expect(Array.from(image.data)).toEqual(expected)
})

it('keeps the stored pixel order when the EXIF directory is truncated', () => {
  const truncated = Buffer.from('49492a00ffffffff', 'hex')
  expect(decodeImage(withExif(truncated))).toEqual(decodeImage(photo))
})

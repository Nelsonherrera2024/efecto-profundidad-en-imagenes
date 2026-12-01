import type { RawImageData } from 'jpeg-js'

/** jpeg-js removes "Exif\0" from APP1, leaving the second NUL and the TIFF header. */
function readOrientation(exif?: Uint8Array): number {
  if (!exif || exif[0] !== 0 || exif.byteLength < 9)
    return 1
  const view = new DataView(exif.buffer, exif.byteOffset + 1, exif.byteLength - 1)
  const order = view.getUint16(0)
  const little = order === 0x4949
  if ((!little && order !== 0x4D4D) || view.getUint16(2, little) !== 42)
    return 1

  const directory = view.getUint32(4, little)
  if (directory < 8 || directory + 2 > view.byteLength)
    return 1
  const count = view.getUint16(directory, little)
  for (let i = 0; i < count; i++) {
    const entry = directory + 2 + i * 12
    if (entry + 12 > view.byteLength)
      break
    // Orientation is one inline SHORT in the primary image's directory.
    if (view.getUint16(entry, little) === 0x0112 && view.getUint16(entry + 2, little) === 3 && view.getUint32(entry + 4, little) === 1)
      return view.getUint16(entry + 8, little)
  }
  return 1
}

export function orientJpeg(image: RawImageData<Uint8Array> & { exifBuffer?: Uint8Array }): RawImageData<Uint8Array> {
  const orientation = readOrientation(image.exifBuffer)
  if (orientation < 2 || orientation > 8)
    return { width: image.width, height: image.height, data: image.data }

  const transpose = orientation >= 5
  const width = transpose ? image.height : image.width
  const height = transpose ? image.width : image.height
  const flipX = [2, 3, 6, 7].includes(orientation)
  const flipY = [3, 4, 7, 8].includes(orientation)
  // Move each decoded RGBA pixel as a unit.
  const source = new Uint32Array(image.data.buffer, image.data.byteOffset, image.width * image.height)
  const pixels = new Uint32Array(source.length)
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const dx = transpose ? y : x
      const dy = transpose ? x : y
      const column = flipX
        ? width - 1 - dx
        : dx
      const row = flipY
        ? height - 1 - dy
        : dy
      pixels[row * width + column] = source[y * image.width + x]!
    }
  }
  return {
    width,
    height,
    data: new Uint8Array(pixels.buffer),
  }
}

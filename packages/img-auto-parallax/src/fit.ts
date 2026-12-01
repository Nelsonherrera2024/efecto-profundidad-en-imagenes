export type ObjectFit = 'fill' | 'contain' | 'cover' | 'none' | 'scale-down'

/** One axis of `object-position`: a fraction of the free space, plus a length in CSS px. */
interface PositionAxis {
  readonly fraction: number
  readonly px: number
}

export type ObjectPosition = readonly [PositionAxis, PositionAxis]

/** `object-position: 50% 50%`, the default. */
export const CENTRED: ObjectPosition = [
  { fraction: 0.5, px: 0 },
  { fraction: 0.5, px: 0 },
]

/** Canvas uv to image uv: `image = canvas * scale + offset`. Values outside 0..1 are letterbox. */
export interface FitTransform {
  scale: [number, number]
  offset: [number, number]
}

/**
 * How an image lays out in its box, like a replaced element with `object-fit` and
 * `object-position`. `box` and `image` are in CSS px (the image at its natural size);
 * only `none`, `scale-down` and pixel offsets depend on the absolute sizes.
 */
export function fitTransform(
  fit: ObjectFit,
  box: readonly [number, number],
  image: readonly [number, number],
  position: ObjectPosition = CENTRED,
): FitTransform {
  const [bw, bh] = box
  const [iw, ih] = image
  if (!(bw > 0 && bh > 0 && iw > 0 && ih > 0)) {
    return {
      scale: [1, 1],
      offset: [0, 0],
    }
  }
  const contain = Math.min(bw / iw, bh / ih)
  const factor = fit === 'contain'
    ? contain
    : fit === 'cover'
      ? Math.max(bw / iw, bh / ih)
      : fit === 'none'
        ? 1
        : fit === 'scale-down'
          ? Math.min(1, contain)
          : undefined
  const rendered = factor === undefined
    ? [bw, bh] as const
    : [iw * factor, ih * factor] as const
  const axis = (b: number, r: number, { fraction, px }: PositionAxis): [number, number] => [
    b / r,
    // The image's left (top) edge sits at fraction * (b - r) + px in the box.
    (fraction * (r - b) - px) / r,
  ]
  const [sx, ox] = axis(bw, rendered[0], position[0])
  const [sy, oy] = axis(bh, rendered[1], position[1])
  return {
    scale: [sx, sy],
    offset: [ox, oy],
  }
}

const KEYWORDS: Record<string, number> = {
  left: 0,
  top: 0,
  center: 0.5,
  right: 1,
  bottom: 1,
}

/** One computed `object-position` component: `25%`, `10px`, a keyword, or `calc(100% - 10px)`. */
function parseAxis(token: string): PositionAxis | undefined {
  if (token in KEYWORDS)
    return { fraction: KEYWORDS[token]!, px: 0 }
  const body = token.startsWith('calc(') && token.endsWith(')')
    ? token.slice(5, -1)
    : token
  let fraction = 0
  let px = 0
  let rest = body.trim()
  let sign = 1
  while (rest) {
    const term = /^(-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|px)?\s*/i.exec(rest)
    if (!term)
      return undefined
    const value = Number(term[1]) * sign
    if (term[2] === '%')
      fraction += value / 100
    else if (term[2] === 'px' || value === 0)
      px += value
    else
      return undefined
    rest = rest.slice(term[0].length)
    if (!rest)
      break
    const operator = /^([+-])\s+/.exec(rest)
    if (!operator)
      return undefined
    sign = operator[1] === '-'
      ? -1
      : 1
    rest = rest.slice(operator[0].length)
  }
  return { fraction, px }
}

/**
 * The computed `object-position` (`getComputedStyle(el).objectPosition`), which browsers
 * resolve to two components. Anything unrecognised falls back to centred.
 */
export function parseObjectPosition(value: string): ObjectPosition {
  const tokens = value.trim().toLowerCase().match(/calc\([^)]*\)|\S+/g) ?? []
  if (tokens.length === 1)
    tokens.push('center')
  if (tokens.length !== 2)
    return CENTRED
  // A vertical keyword first (`top left`) swaps the axes.
  const swap = tokens[0] === 'top' || tokens[0] === 'bottom' || tokens[1] === 'left' || tokens[1] === 'right'
  const [first, second] = swap
    ? [tokens[1]!, tokens[0]!]
    : [tokens[0]!, tokens[1]!]
  const x = parseAxis(first)
  const y = parseAxis(second)
  return x && y
    ? [x, y]
    : CENTRED
}

export type ObjectFit = 'fill' | 'contain' | 'cover' | 'none' | 'scale-down'

/**
 * Canvas uv to image uv for an `object-fit`, centred (`object-position: 50% 50%`).
 * Values outside 0..1 are letterbox.
 */
export function fitTransform(
  fit: ObjectFit,
  box: readonly [number, number],
  image: readonly [number, number],
): { scale: [number, number], offset: [number, number] } {
  const boxAspect = box[0] / Math.max(box[1], 1)
  const imageAspect = image[0] / Math.max(image[1], 1)
  if (fit === 'fill' || !Number.isFinite(boxAspect) || !Number.isFinite(imageAspect)) {
    return {
      scale: [1, 1],
      offset: [0, 0],
    }
  }
  // `none` crops like cover for photos larger than the box; `scale-down` letterboxes like contain.
  const crop = fit === 'cover' || fit === 'none'
  const wider = boxAspect > imageAspect
  // Fraction of the image visible along the cropped axis (cover), or the box spanned by the image (contain).
  const ratio = wider
    ? imageAspect / boxAspect
    : boxAspect / imageAspect
  const s = crop
    ? ratio
    : 1 / ratio
  const scale: [number, number] = (crop
    ? wider
    : !wider)
    ? [1, s]
    : [s, 1]
  return {
    scale,
    offset: [(1 - scale[0]) / 2, (1 - scale[1]) / 2],
  }
}

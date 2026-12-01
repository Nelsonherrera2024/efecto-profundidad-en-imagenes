// Internal: the helpers img-auto-parallax-build shares with the browser runtime.
// Not part of the public API; it may change in any release.
export { depthMapPath, jointBilateralUpsample, nearnessToRgba, normalizeDepth, resizeRgba } from './depth-map'
export { DEFAULT_MODEL, resolveModel } from './models'
export type { DepthModelOption, DepthModelSpec } from './models'
export { fitWithin, inferenceSize, MAX_COLOUR_SIDE, rgbaToNchw } from './preprocess'

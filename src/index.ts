import { ImgAutoParallaxElement } from './element'

export { DEFAULTS, ImgAutoParallaxElement } from './element'
export type { ParallaxIdle, ParallaxLayer, ParallaxState, ParallaxTrigger, ParallaxView } from './element'
export { getGyroPermission, onGyroPermissionChange, prefersGyro, requestGyroPermission } from './gyro'
export type { GyroPermission } from './gyro'
export { DEFAULT_MODEL, listModels, MODEL_PRESETS, registerModel } from './models'
export type { DepthModelOption, DepthModelPreset, DepthModelSpec } from './models'
export { configure, hasWebGpu, isSupported, preload } from './runtime'
export type { ImgAutoParallaxConfig, ModelProgress } from './runtime'

export const DEFAULT_TAG = 'img-auto-parallax'

/**
 * Register the custom element (idempotent). Pass a different tag to avoid
 * clashes; each tag gets its own subclass, as custom elements require.
 */
export function defineImgAutoParallax(tag: string = DEFAULT_TAG): CustomElementConstructor {
  const existing = customElements.get(tag)
  if (existing)
    return existing
  const ctor = tag === DEFAULT_TAG
    ? ImgAutoParallaxElement
    : class extends ImgAutoParallaxElement {}
  customElements.define(tag, ctor)
  return ctor
}

declare global {
  interface HTMLElementTagNameMap {
    'img-auto-parallax': ImgAutoParallaxElement
  }
}

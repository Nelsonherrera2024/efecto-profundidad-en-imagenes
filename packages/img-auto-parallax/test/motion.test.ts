// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { createParallaxMotion } from '../src/motion'

describe('createParallaxMotion', () => {
  it('steers manually, clamps, applies multiplier and smoothing, and releases', () => {
    const onChange = vi.fn()
    const motion = createParallaxMotion({
      trigger: 'manual',
      smoothing: 0,
      multiplier: {
        x: 0.5,
        manual: { y: -1 },
      },
      onChange,
    })

    motion.setPointer(2, 0.4)
    expect(onChange).toHaveBeenCalled()
    expect(motion.engaged).toBe(true)

    const frame = motion.step(16)
    expect(frame.pointer[0]).toBeCloseTo(0.5)
    expect(frame.pointer[1]).toBeCloseTo(-0.4)
    expect(frame.engaged).toBe(true)

    motion.setPointer(null)
    expect(motion.engaged).toBe(false)
    const rest = motion.step(32)
    expect(rest.pointer).toEqual([0, 0])
  })

  it('eases smoothly over time when smoothing > 0', () => {
    const motion = createParallaxMotion({
      trigger: 'manual',
      smoothing: 200,
    })
    motion.setPointer(1, 0)
    const first = motion.step(0)
    expect(first.pointer[0]).toBeGreaterThan(0)
    expect(first.pointer[0]).toBeLessThan(1)
    expect(first.active).toBe(true)

    const second = motion.step(100)
    expect(second.pointer[0]).toBeGreaterThan(first.pointer[0])
    expect(second.pointer[0]).toBeLessThan(1)
  })

  it('sways when idle="sway", unengaged, and visible', () => {
    const motion = createParallaxMotion({
      trigger: 'manual',
      idle: 'sway',
      smoothing: 0,
      visible: true,
    })
    const f1 = motion.step(100)
    expect(f1.active).toBe(true)
    expect(Math.abs(f1.pointer[0]) + Math.abs(f1.pointer[1])).toBeGreaterThan(0)

    motion.setVisible(false)
    motion.reset()
    const f2 = motion.step(200)
    expect(f2.active).toBe(false)
    expect(f2.pointer).toEqual([0, 0])
  })

  it('gates focus blur on hover and supports peek/snapBlur', () => {
    const motion = createParallaxMotion({
      trigger: 'manual',
      focusBlur: 0.5,
      focusBlurOn: 'hover',
      smoothing: 0,
    })
    expect(motion.peek().blur).toBe(0)
    motion.snapBlur(1)
    expect(motion.peek().blur).toBe(1)

    // Without a pointer over the element, focusBlurOn="hover" eases blur back toward 0.
    const stepped = motion.step(16)
    expect(stepped.blur).toBeLessThan(1)
    expect(stepped.active).toBe(true)
  })

  it('handles self-hover pointer events on an attached element', () => {
    const el = document.createElement('div')
    el.getBoundingClientRect = () => ({
      left: 100,
      top: 50,
      width: 200,
      height: 100,
      right: 300,
      bottom: 150,
      x: 100,
      y: 50,
      toJSON: () => ({}),
    })
    document.body.append(el)

    const motion = createParallaxMotion({
      element: el,
      trigger: 'hover',
      smoothing: 0,
    })
    motion.connect()

    el.dispatchEvent(new PointerEvent('pointermove', { clientX: 250, clientY: 100, pointerType: 'mouse' }))
    const frame = motion.step(16)
    expect(frame.pointer[0]).toBeCloseTo(0.5)
    expect(frame.pointer[1]).toBeCloseTo(0)
    expect(frame.focusPoint[0]).toBeCloseTo(0.75)
    expect(frame.focusPoint[1]).toBeCloseTo(0.5)

    el.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }))
    expect(motion.engaged).toBe(false)

    motion.dispose()
    el.remove()
  })

  it('keeps frames active while GPU focus pull settles after focusDepth changes', () => {
    const motion = createParallaxMotion({
      trigger: 'manual',
      focusDepth: 0,
      focusBlur: 0.8,
      focusBlurOn: 'always',
    })
    expect(motion.step(0).active).toBe(false)

    motion.configure({ focusDepth: 1 })
    expect(motion.step(100).active).toBe(true)
    expect(motion.step(899).active).toBe(true)
    expect(motion.step(900).active).toBe(false)

    // No focus pull needed while blur is off or gated out by hover.
    motion.configure({ focusBlur: 0 })
    motion.configure({ focusDepth: 0.2 })
    expect(motion.step(1000).active).toBe(false)

    motion.configure({ focusBlur: 0.8, focusBlurOn: 'hover' })
    motion.snapBlur(0)
    motion.configure({ focusDepth: 0.6 })
    expect(motion.step(1100).active).toBe(false)
  })

  it('keeps frames active when hover moves focusPoint with multiplier locked to 0', () => {
    const el = document.createElement('div')
    el.getBoundingClientRect = () => ({
      left: 0,
      top: 0,
      width: 200,
      height: 100,
      right: 200,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })
    document.body.append(el)

    const motion = createParallaxMotion({
      element: el,
      trigger: 'hover',
      multiplier: 0,
      focusBlur: 0.8,
      smoothing: 0,
    })
    motion.connect()

    el.dispatchEvent(new PointerEvent('pointermove', { clientX: 20, clientY: 50, pointerType: 'mouse' }))
    // Advance until follow easing and initial focus settle finish.
    let now = 0
    for (let i = 0; i < 200; i++) {
      now += 20
      if (!motion.step(now).active)
        break
    }
    expect(motion.step(now + 20).active).toBe(false)

    // Moving to a new spot changes focusPoint even though pointer stays [0, 0].
    el.dispatchEvent(new PointerEvent('pointermove', { clientX: 160, clientY: 50, pointerType: 'mouse' }))
    const moved = motion.step(now + 40)
    expect(moved.pointer).toEqual([0, 0])
    expect(moved.focusPoint[0]).toBeCloseTo(0.8)
    expect(moved.active).toBe(true)
    expect(motion.step(now + 839).active).toBe(true)
    expect(motion.step(now + 840).active).toBe(false)

    motion.dispose()
    el.remove()
  })
})

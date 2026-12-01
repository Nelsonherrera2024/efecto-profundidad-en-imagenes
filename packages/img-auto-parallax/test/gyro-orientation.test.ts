import { expect, it, onTestFinished, vi } from 'vitest'
import { subscribeGyro } from '../src/gyro'

function tilt(beta: number, gamma: number): void {
  window.dispatchEvent(Object.assign(new Event('deviceorientation'), { beta, gamma }))
}

it('recalibrates after screen rotation and follows the new screen axes', () => {
  const orientation = { angle: 0 }
  vi.stubGlobal('screen', { orientation })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })

  const listener = vi.fn()
  onTestFinished(subscribeGyro(listener))
  tilt(35, 5)
  tilt(35, 15)
  expect(listener.mock.lastCall?.[0]).toBeGreaterThan(0)
  expect(listener.mock.lastCall?.[1]).toBe(0)

  orientation.angle = 90
  tilt(12, -30)
  expect(listener).toHaveBeenLastCalledWith(0, 0)
  tilt(20, -25)
  expect(listener.mock.lastCall?.[0]).toBeGreaterThan(0)
  expect(listener.mock.lastCall?.[1]).toBeLessThan(0)
})

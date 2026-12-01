import process from 'node:process'
import { expect, it, vi } from 'vitest'
import { precompute } from '../src/node'

vi.mock('../src/node', () => ({
  precompute: vi.fn().mockResolvedValue({ generated: [], cached: [] }),
}))

it.each([
  { args: [], resolution: undefined },
  {
    args: ['--resolution', '392'],
    resolution: 392,
  },
  {
    args: ['--resolution', 'full'],
    resolution: 'full',
  },
])('passes resolution $resolution to precompute', async ({ args, resolution }) => {
  vi.resetModules()
  const argv = process.argv
  process.argv = [
    'node',
    'cli',
    'precompute',
    'photo.jpg',
    ...args,
  ]
  try {
    await import('../src/cli')
    expect(precompute).toHaveBeenLastCalledWith(['photo.jpg'], expect.objectContaining({ resolution }))
  }
  finally {
    process.argv = argv
  }
})

import type { LabController } from './video-lab'
import { mountDomLab } from './dom-lab'
import { mountVideoLab } from './video-lab'
import './style.css'

type TabId = 'video' | 'dom'

const panels: Record<TabId, HTMLElement> = {
  video: document.getElementById('panel-video')!,
  dom: document.getElementById('panel-dom')!,
}

const controllers: Partial<Record<TabId, LabController>> = {}
let current: TabId | undefined

function ensureController(id: TabId): LabController {
  if (!controllers[id]) {
    controllers[id] = id === 'video'
      ? mountVideoLab(panels[id])
      : mountDomLab(panels[id])
  }
  return controllers[id]!
}

function selectTab(id: TabId): void {
  if (current === id)
    return
  if (current)
    controllers[current]?.deactivate()
  current = id
  for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-tab]'))
    btn.setAttribute('aria-selected', String(btn.dataset.tab === id))
  for (const [key, panel] of Object.entries(panels) as [TabId, HTMLElement][])
    panel.hidden = key !== id
  ensureController(id).activate()
}

for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
  btn.addEventListener('click', () => {
    selectTab(btn.dataset.tab as TabId)
  })
}

const initial = new URLSearchParams(location.search).get('tab') === 'dom'
  ? 'dom'
  : 'video'
selectTab(initial)

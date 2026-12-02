import type { DepthModelPreset, DepthProcessor, ModelSession, ParallaxMotion, ParallaxRenderer, ParallaxViewport } from 'img-auto-parallax/primitives'
import {
  createDepthProcessor,
  createParallaxMotion,
  createParallaxRenderer,
  createParallaxViewport,
  getModelSession,
  hasWebGpu,
} from 'img-auto-parallax/primitives'

export interface LabController {
  activate: () => void
  deactivate: () => void
  dispose: () => void
}

type DepthRate = 'live' | '10' | '5' | '2' | 'frozen'

export function mountVideoLab(container: HTMLElement): LabController {
  container.innerHTML = /* html */ `
    <div class="lab-grid">
      <div class="panel">
        <div class="panel-head">
          <span>video + decoupled depth · img-auto-parallax/primitives</span>
          <span class="status-pill"><span class="dot" data-dot></span><span data-status>idle</span></span>
        </div>
        <div class="stage stage-video" data-stage>
          <canvas data-canvas></canvas>
          <div class="hud">
            <span class="hud-chip" data-hud-fps>render: -- fps</span>
            <span class="hud-chip" data-hud-depth>depth: -- ms</span>
            <span class="hud-chip" data-hud-size>video: --</span>
          </div>
        </div>
      </div>

      <div class="panel controls">
        <div class="control-group">
          <div class="control-label"><span>Source</span></div>
          <div class="btn-row">
            <button type="button" class="btn active" data-src="sample">Sample 1080p</button>
            <button type="button" class="btn" data-src="webcam">Webcam</button>
            <label class="btn btn-file">
              Upload video
              <input type="file" accept="video/*" data-file />
            </label>
          </div>
        </div>

        <div class="control-group">
          <div class="control-label"><span>Playback</span></div>
          <div class="btn-row">
            <button type="button" class="btn" data-play>Pause</button>
            <button type="button" class="btn" data-view="image">Video</button>
            <button type="button" class="btn" data-view="depth">Depth</button>
          </div>
        </div>

        <div class="control-group">
          <div class="control-label"><span>Depth model</span></div>
          <select data-model>
            <option value="fastdepth" selected>FastDepth (5 MB · fast for video)</option>
            <option value="depth-anything">Depth Anything V2 Small (19 MB · sharp)</option>
          </select>
        </div>

        <div class="control-group">
          <div class="control-label"><span>Depth cadence</span></div>
          <select data-rate>
            <option value="live" selected>Live (continuous)</option>
            <option value="10">10 fps</option>
            <option value="5">5 fps</option>
            <option value="2">2 fps</option>
            <option value="frozen">Freeze depth (60 fps colour only)</option>
          </select>
        </div>

        <div class="control-group">
          <div class="control-label">
            <span>Strength</span>
            <span class="control-value" data-val-strength>0.035</span>
          </div>
          <input type="range" min="0" max="0.12" step="0.005" value="0.035" data-strength />
        </div>

        <div class="control-group">
          <div class="control-label">
            <span>Focus depth</span>
            <span class="control-value" data-val-focus>0.50</span>
          </div>
          <input type="range" min="0" max="1" step="0.02" value="0.5" data-focus />
        </div>

        <div class="control-group">
          <div class="control-label">
            <span>Focus blur</span>
            <span class="control-value" data-val-blur>0.00</span>
          </div>
          <input type="range" min="0" max="1" step="0.05" value="0" data-blur />
        </div>

        <div class="control-group">
          <div class="control-label">
            <span>Model resolution</span>
            <span class="control-value" data-val-res>256 px</span>
          </div>
          <input type="range" min="128" max="518" step="14" value="256" data-res />
        </div>

        <label class="checkbox-row">
          <span>Refine depth edges (JBU + sharpen)</span>
          <input type="checkbox" checked data-refine />
        </label>

        <label class="checkbox-row">
          <span>Idle sway</span>
          <input type="checkbox" checked data-sway />
        </label>

        <p class="note">
          Colour uploads straight to WebGPU via <code>copyExternalImageToTexture</code> every video frame,
          while depth runs asynchronously via <code>session.estimateDepth()</code> with zero display-res CPU readback.
        </p>
      </div>
    </div>
  `

  const stage = container.querySelector<HTMLElement>('[data-stage]')!
  const canvas = container.querySelector<HTMLCanvasElement>('[data-canvas]')!
  const statusEl = container.querySelector<HTMLElement>('[data-status]')!
  const dotEl = container.querySelector<HTMLElement>('[data-dot]')!
  const hudFps = container.querySelector<HTMLElement>('[data-hud-fps]')!
  const hudDepth = container.querySelector<HTMLElement>('[data-hud-depth]')!
  const hudSize = container.querySelector<HTMLElement>('[data-hud-size]')!
  const playBtn = container.querySelector<HTMLButtonElement>('[data-play]')!
  const fileInput = container.querySelector<HTMLInputElement>('[data-file]')!
  const modelSelect = container.querySelector<HTMLSelectElement>('[data-model]')!
  const rateSelect = container.querySelector<HTMLSelectElement>('[data-rate]')!
  const strengthInput = container.querySelector<HTMLInputElement>('[data-strength]')!
  const focusInput = container.querySelector<HTMLInputElement>('[data-focus]')!
  const blurInput = container.querySelector<HTMLInputElement>('[data-blur]')!
  const resInput = container.querySelector<HTMLInputElement>('[data-res]')!
  const refineInput = container.querySelector<HTMLInputElement>('[data-refine]')!
  const swayInput = container.querySelector<HTMLInputElement>('[data-sway]')!

  const video = document.createElement('video')
  video.muted = true
  video.loop = true
  video.playsInline = true
  video.crossOrigin = 'anonymous'

  let active = false
  let disposed = false
  let initialized = false
  let modelName: DepthModelPreset = 'fastdepth'
  let depthRate: DepthRate = 'live'
  let depthView = false
  let strength = Number(strengthInput.value)
  let focusDepth = Number(focusInput.value)
  let focusBlur = Number(blurInput.value)
  let resolution = Number(resInput.value)
  let refine = refineInput.checked
  let objectUrl: string | undefined
  let webcamStream: MediaStream | undefined

  let session: ModelSession | undefined
  let viewport: ParallaxViewport | undefined
  let renderer: ParallaxRenderer | undefined
  let depth: DepthProcessor | undefined
  let motion: ParallaxMotion | undefined

  let raf: number | undefined
  let depthTimer: ReturnType<typeof setTimeout> | undefined
  let estimating = false
  let modelToken = 0
  let switchingModel = false
  let lastVideoTime = -1
  let isLiveStream = false
  let hasColour = false
  let renderFrames = 0
  let renderWindowStart = performance.now()
  let depthCount = 0
  let depthWindowStart = performance.now()
  let lastDepthMs = 0

  function setStatus(text: string, state: 'idle' | 'ok' | 'warn' = 'idle'): void {
    statusEl.textContent = text
    dotEl.className = state === 'idle'
      ? 'dot'
      : `dot ${state}`
  }

  function stopMedia(): void {
    if (webcamStream) {
      for (const track of webcamStream.getTracks())
        track.stop()
      webcamStream = undefined
    }
    video.srcObject = null
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl)
      objectUrl = undefined
    }
    isLiveStream = false
    lastVideoTime = -1
    hasColour = false
  }

  async function loadSample(): Promise<void> {
    stopMedia()
    video.src = '/6878291-hd_1920_1080_25fps.mp4'
    video.loop = true
    await video.play().catch(() => {})
    updatePlayButton()
  }

  async function loadWebcam(): Promise<void> {
    stopMedia()
    setStatus('requesting camera…', 'warn')
    try {
      webcamStream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      })
      isLiveStream = true
      video.srcObject = webcamStream
      await video.play()
      setStatus(`live · ${modelName}`, 'ok')
      updatePlayButton()
    }
    catch (error) {
      setStatus(`camera error: ${error instanceof Error
        ? error.message
        : String(error)}`, 'warn')
    }
  }

  async function loadFile(file: File): Promise<void> {
    stopMedia()
    objectUrl = URL.createObjectURL(file)
    video.src = objectUrl
    video.loop = true
    await video.play().catch(() => {})
    updatePlayButton()
  }

  function updatePlayButton(): void {
    playBtn.textContent = video.paused ? 'Play' : 'Pause'
  }

  async function loadSession(nextModel: DepthModelPreset): Promise<void> {
    const token = ++modelToken
    modelName = nextModel
    switchingModel = true
    clearTimeout(depthTimer)
    setStatus(`loading ${nextModel}…`, 'warn')
    const nextSession = await getModelSession(nextModel)
    if (disposed || token !== modelToken)
      return
    session = nextSession
    switchingModel = false
    if (!viewport) {
      viewport = createParallaxViewport(nextSession.gpu, canvas, {
        host: stage,
        dpr: [1, 2],
        alphaMode: 'premultiplied',
      })
      renderer = createParallaxRenderer(nextSession.gpu, 'labs-video')
      depth = createDepthProcessor(nextSession.gpu, 'labs-video-depth')
      motion = createParallaxMotion({
        element: stage,
        trigger: 'hover',
        idle: swayInput.checked ? 'sway' : 'none',
        smoothing: 150,
        focusBlur,
      })
      motion.connect()
    }
    setStatus(`live · ${nextModel}`, 'ok')
    scheduleDepth(0)
  }

  function uploadVideoColour(): boolean {
    if (!renderer || video.readyState < 2 || !video.videoWidth || !video.videoHeight)
      return false
    if (isLiveStream || video.currentTime !== lastVideoTime || !hasColour) {
      lastVideoTime = video.currentTime
      renderer.setColour(video)
      hasColour = true
      hudSize.textContent = `video: ${video.videoWidth}×${video.videoHeight}`
    }
    return hasColour
  }

  function scheduleDepth(delayMs: number): void {
    clearTimeout(depthTimer)
    if (!active || disposed || depthRate === 'frozen')
      return
    depthTimer = setTimeout(() => {
      void runDepthPass()
    }, delayMs)
  }

  async function runDepthPass(): Promise<void> {
    if (!active || disposed || estimating || switchingModel || depthRate === 'frozen')
      return
    if (!session || !renderer || !depth)
      return
    if (!uploadVideoColour()) {
      scheduleDepth(100)
      return
    }
    estimating = true
    const currentSession = session
    const start = performance.now()
    try {
      await currentSession.estimateDepth(video, { resolution }, (depthBuffer, depthSize) => {
        if (!disposed && depth && renderer)
          depth.fromModelBuffer(depthBuffer, currentSession.model, depthSize, renderer.colour, { refine })
      })
      lastDepthMs = performance.now() - start
      depthCount += 1
      const elapsed = performance.now() - depthWindowStart
      if (elapsed >= 800) {
        const dfps = (depthCount * 1000) / elapsed
        hudDepth.textContent = `depth: ${lastDepthMs.toFixed(0)} ms (${dfps.toFixed(1)} fps)`
        depthCount = 0
        depthWindowStart = performance.now()
      }
      else {
        hudDepth.textContent = `depth: ${lastDepthMs.toFixed(0)} ms`
      }
    }
    catch (error) {
      console.warn('[labs/video] depth pass failed:', error)
    }
    finally {
      estimating = false
    }
    const rate = rateSelect.value as DepthRate
    if (!active || disposed || rate === 'frozen')
      return
    const minInterval = rate === 'live'
      ? 0
      : 1000 / Number(rate)
    const wait = Math.max(0, minInterval - lastDepthMs)
    scheduleDepth(wait)
  }

  function tick(now: number): void {
    raf = undefined
    if (!active || disposed)
      return
    if (viewport && renderer && depth && motion) {
      uploadVideoColour()
      const frame = motion.step(now)
      if (hasColour && depth.hasDepth) {
        renderer.draw(viewport.surface, depth, {
          pointer: frame.pointer,
          strength,
          focus: focusDepth,
          depthView,
          blur: focusBlur * frame.blur,
          focusPoint: frame.focusPoint,
          follow: frame.follow,
          dt: frame.dt,
          fit: viewport.fitTransform([video.videoWidth, video.videoHeight]),
        })
        renderFrames += 1
        const elapsed = now - renderWindowStart
        if (elapsed >= 600) {
          hudFps.textContent = `render: ${Math.round((renderFrames * 1000) / elapsed)} fps`
          renderFrames = 0
          renderWindowStart = now
        }
      }
    }
    raf = requestAnimationFrame(tick)
  }

  // ---- wire UI controls ----

  const sourceButtons = [
    ...container.querySelectorAll<HTMLButtonElement>('[data-src]'),
  ]
  function markActiveSource(which: string): void {
    for (const btn of sourceButtons)
      btn.classList.toggle('active', btn.dataset.src === which)
  }

  for (const btn of sourceButtons) {
    btn.addEventListener('click', () => {
      const src = btn.dataset.src
      markActiveSource(src ?? '')
      if (src === 'sample')
        void loadSample()
      else if (src === 'webcam')
        void loadWebcam()
    })
  }

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0]
    if (!file)
      return
    markActiveSource('')
    void loadFile(file)
  })

  playBtn.addEventListener('click', () => {
    if (video.paused) {
      void video.play().then(updatePlayButton)
    }
    else {
      video.pause()
      updatePlayButton()
    }
  })

  const viewButtons = [
    ...container.querySelectorAll<HTMLButtonElement>('[data-view]'),
  ]
  function syncViewButtons(): void {
    for (const btn of viewButtons)
      btn.classList.toggle('active', (btn.dataset.view === 'depth') === depthView)
  }
  syncViewButtons()
  for (const btn of viewButtons) {
    btn.addEventListener('click', () => {
      depthView = btn.dataset.view === 'depth'
      syncViewButtons()
    })
  }

  modelSelect.addEventListener('change', () => {
    void loadSession(modelSelect.value as DepthModelPreset)
  })

  rateSelect.addEventListener('change', () => {
    depthRate = rateSelect.value as DepthRate
    if (depthRate === 'frozen') {
      clearTimeout(depthTimer)
      hudDepth.textContent = 'depth: frozen'
    }
    else {
      scheduleDepth(0)
    }
  })

  strengthInput.addEventListener('input', () => {
    strength = Number(strengthInput.value)
    container.querySelector('[data-val-strength]')!.textContent = strength.toFixed(3)
  })
  focusInput.addEventListener('input', () => {
    focusDepth = Number(focusInput.value)
    container.querySelector('[data-val-focus]')!.textContent = focusDepth.toFixed(2)
  })
  blurInput.addEventListener('input', () => {
    focusBlur = Number(blurInput.value)
    container.querySelector('[data-val-blur]')!.textContent = focusBlur.toFixed(2)
    motion?.configure({ focusBlur })
  })
  resInput.addEventListener('input', () => {
    resolution = Number(resInput.value)
    container.querySelector('[data-val-res]')!.textContent = `${resolution} px`
  })
  refineInput.addEventListener('change', () => {
    refine = refineInput.checked
  })
  swayInput.addEventListener('change', () => {
    motion?.configure({
      idle: swayInput.checked ? 'sway' : 'none',
    })
  })

  async function init(): Promise<void> {
    if (initialized)
      return
    initialized = true
    if (!hasWebGpu()) {
      setStatus('WebGPU unavailable', 'warn')
      return
    }
    await loadSample()
    await loadSession(modelName)
  }

  return {
    activate() {
      if (active || disposed)
        return
      active = true
      motion?.setVisible(true)
      void init()
      if (video.src && video.paused)
        void video.play().then(updatePlayButton).catch(() => {})
      if (session)
        scheduleDepth(0)
      renderFrames = 0
      renderWindowStart = performance.now()
      raf ??= requestAnimationFrame(tick)
    },
    deactivate() {
      active = false
      motion?.setVisible(false)
      clearTimeout(depthTimer)
      if (raf !== undefined)
        cancelAnimationFrame(raf)
      raf = undefined
      if (!video.paused)
        video.pause()
      updatePlayButton()
    },
    dispose() {
      disposed = true
      this.deactivate()
      stopMedia()
      motion?.dispose()
      renderer?.dispose()
      depth?.dispose()
      viewport?.dispose()
    },
  }
}

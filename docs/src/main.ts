import { configure, defineImgAutoParallax } from 'img-auto-parallax'
import { ViteSSG } from 'vite-ssg/single-page'
import App from './App.vue'
import { trackProgress } from './composables/settings'
import './styles/main.css'
import 'virtual:uno.css'

// Prerendered at build time (vite-ssg), then hydrated in the browser.
export const createApp = ViteSSG(App, ({ isClient }) => {
  if (!isClient)
    return
  configure({ onProgress: trackProgress })
  // Define before hydrating so Vue sets the element's properties directly.
  defineImgAutoParallax()
})

import { configure, defineImgAutoParallax } from 'img-auto-parallax'
import { createApp } from 'vue'
import App from './App.vue'
import { trackProgress } from './composables/settings'
import './styles/main.css'
import 'virtual:uno.css'

configure({ onProgress: trackProgress })
// Define before mounting so Vue sets the element's properties directly.
defineImgAutoParallax()

createApp(App).mount('#app')

/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue'

  const component: DefineComponent
  export default component
}

declare module 'virtual:code' {
  const compiled: Record<string, { html: string[], text: string[] }>
  export const preStyle: string
  export default compiled
}

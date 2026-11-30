/**
 * Highlights every snippet in src/code/templates.ts at build time and serves
 * them as `virtual:code`: plain HTML lines plus their text. Shiki only runs
 * here, in Node, and is never part of the client bundle.
 */
import type { ThemedToken } from 'shiki'
import type { Plugin } from 'vite'
import type { CodeTemplate } from '../src/code/templates'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHighlighter } from 'shiki'

const VIRTUAL_ID = 'virtual:code'
const RESOLVED_ID = `\0${VIRTUAL_ID}`
const TEMPLATES = fileURLToPath(new URL('../src/code/templates.ts', import.meta.url))
const THEMES = { light: 'vitesse-light', dark: 'vitesse-dark' } as const

/** Slot markers become `\u0000name\u0000` in the output; a line slot becomes `\u0001name`. */
const SLOT = /SLOT_(\w+)/g

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function styleOf(token: ThemedToken): string {
  const style = token.htmlStyle ?? {}
  return Object.entries(style).map(([key, value]) => `${key}:${value}`).join(';')
}

async function compile(): Promise<string> {
  // Fresh import each time, so edits to the templates show up in dev.
  const mod = await import(`${pathToFileURL(TEMPLATES).href}?t=${Date.now()}`) as { default: Record<string, CodeTemplate> }
  const templates = mod.default
  const langs = [
    ...new Set(Object.values(templates).map(t => t.lang)),
  ]
  const highlighter = await createHighlighter({
    themes: Object.values(THEMES),
    langs,
  })

  const compiled: Record<string, { html: string[], text: string[] }> = {}
  for (const [key, template] of Object.entries(templates)) {
    const markers: [marker: string, name: string][] = [
      ...template.code.matchAll(SLOT),
    ].map(m => [m[0], m[1]!])
    for (const [name, marker] of Object.entries(template.markers ?? {}))
      markers.push([marker, name])

    const { tokens } = highlighter.codeToTokens(template.code, { lang: template.lang, themes: THEMES, defaultColor: false })
    const lines = template.line === undefined
      ? tokens
      : [tokens[template.line]!]
    const html: string[] = []
    const text: string[] = []
    for (const line of lines) {
      const source = line.map(t => t.content).join('')
      const lineSlot = /^\s*SLOT_(\w+)\s*$/.exec(source)
      if (lineSlot) {
        html.push(`\u0001${lineSlot[1]}`)
        text.push(`\u0001${lineSlot[1]}`)
        continue
      }
      let lineHtml = ''
      let lineText = ''
      for (const token of line) {
        let content = token.content
        for (const [marker, name] of markers)
          content = content.split(marker).join(`\u0000${name}\u0000`)
        const escaped = escapeHtml(content)
        const style = styleOf(token)
        lineHtml += style
          ? `<span style="${style}">${escaped}</span>`
          : escaped
        lineText += content
      }
      html.push(lineHtml)
      text.push(lineText)
    }
    // A marker split across tokens would never be filled in: fail loudly.
    const joined = text.join('\n')
    for (const [marker, name] of markers) {
      if (!joined.includes(`\u0000${name}\u0000`) && !joined.includes(`\u0001${name}`))
        throw new Error(`[code] "${marker}" in template "${key}" was split by the highlighter; move it into a string or text.`)
    }
    compiled[key] = { html, text }
  }

  const dark = highlighter.getTheme(THEMES.dark)
  const light = highlighter.getTheme(THEMES.light)
  const preStyle = `--shiki-light:${light.fg};--shiki-dark:${dark.fg}`
  highlighter.dispose()
  return `export const preStyle = ${JSON.stringify(preStyle)}\nexport default ${JSON.stringify(compiled)}\n`
}

export function code(): Plugin {
  let cached: Promise<string> | undefined
  return {
    name: 'docs:code',
    resolveId(id) {
      return id === VIRTUAL_ID
        ? RESOLVED_ID
        : undefined
    },
    load(id) {
      if (id !== RESOLVED_ID)
        return
      this.addWatchFile(TEMPLATES)
      cached ??= compile()
      return cached
    },
    handleHotUpdate({ file, server }) {
      if (file !== TEMPLATES)
        return
      cached = undefined
      const mod = server.moduleGraph.getModuleById(RESOLVED_ID)
      if (mod)
        server.moduleGraph.invalidateModule(mod)
      server.ws.send({ type: 'full-reload' })
      return []
    },
  }
}

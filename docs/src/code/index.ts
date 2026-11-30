import compiled, { preStyle } from 'virtual:code'

export { preStyle }

/** Highlighted lines (HTML) and their plain text, for copying. */
export interface Code {
  html: string[]
  text: string[]
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

const VALUE_SLOT = /\0(\w+)\0/g

/**
 * A compiled snippet with its slots filled: `values` for inline `SLOT_x` markers,
 * `lines` for lines that are only `SLOT_x` (replaced by whole lines).
 */
export function code(key: string, values: Record<string, string | number> = {}, lines: Record<string, Code[]> = {}): Code {
  const template = compiled[key]
  if (!template)
    throw new Error(`[code] unknown snippet "${key}"`)
  const out: Code = { html: [], text: [] }
  template.html.forEach((html, index) => {
    if (html.startsWith('\u0001')) {
      for (const part of lines[html.slice(1)] ?? []) {
        out.html.push(...part.html)
        out.text.push(...part.text)
      }
      return
    }
    out.html.push(html.replace(VALUE_SLOT, (_, name: string) => escapeHtml(String(values[name] ?? ''))))
    out.text.push(template.text[index]!.replace(VALUE_SLOT, (_, name: string) => String(values[name] ?? '')))
  })
  return out
}

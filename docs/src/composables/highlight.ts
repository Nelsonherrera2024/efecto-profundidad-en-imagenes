import { createHighlighter } from 'shiki'

export type CodeLang = 'html' | 'vue' | 'tsx' | 'ts' | 'bash' | 'css'

let highlighter: ReturnType<typeof createHighlighter> | undefined

/** Shiki with Vitesse light/dark, switched by CSS variables. */
export async function highlight(code: string, lang: CodeLang): Promise<string> {
  highlighter ??= createHighlighter({
    themes: ['vitesse-dark', 'vitesse-light'],
    langs: [
      'html',
      'vue',
      'tsx',
      'ts',
      'bash',
      'css',
    ],
  })
  const instance = await highlighter
  return instance.codeToHtml(code, {
    lang,
    themes: { light: 'vitesse-light', dark: 'vitesse-dark' },
    defaultColor: false,
  })
}

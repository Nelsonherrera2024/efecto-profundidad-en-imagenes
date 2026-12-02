import { onMounted, ref, useId } from 'vue'

/**
 * Whether the browser has interest invokers (`interestfor`), which open a
 * `popover="hint"` on hover and keyboard focus. Unknown until mounted, so the
 * prerendered page and hydration agree; browsers without it get a `title`.
 */
const supported = ref<boolean>()

/**
 * Native hover hints: `trigger(key, text)` gives the attributes for the element
 * that shows hint `key` (a button or link), and `id(key)` the id for its
 * `<span popover="hint" class="hint">`, which anchors to whichever trigger opened it.
 */
export function useHint(): {
  id: (key: string) => string
  trigger: (key: string, text: string | undefined) => Record<string, string>
  native: () => boolean
} {
  const base = useId()
  onMounted(() => {
    supported.value ??= 'interestForElement' in HTMLButtonElement.prototype
  })
  const id = (key: string): string => `${base}-hint-${key}`
  return {
    id,
    trigger: (key, text): Record<string, string> => {
      if (!text)
        return {}
      return supported.value === false
        ? { title: text }
        : {
            interestfor: id(key),
          }
    },
    native: () => supported.value !== false,
  }
}

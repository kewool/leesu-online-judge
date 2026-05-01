import { ref, watch, type Ref } from 'vue'

export function slugifyAscii(value: string, maxLength = 64) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, maxLength)
}

export function useAutoSlug(source: () => string, slug: Ref<string>, maxLength = 64) {
  const lastAutoSlug = ref('')

  watch(source, (value) => {
    const current = slug.value.trim()
    if (current && current !== lastAutoSlug.value) return

    const next = slugifyAscii(value, maxLength)
    lastAutoSlug.value = next
    slug.value = next
  })
}

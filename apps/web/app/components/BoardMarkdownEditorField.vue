<script setup lang="ts">
import '@toast-ui/editor/dist/toastui-editor.css'
import '@toast-ui/editor/dist/theme/toastui-editor-dark.css'

const props = withDefaults(
  defineProps<{
    id?: string
    label?: string
    modelValue?: string
    placeholder?: string
    height?: string
    required?: boolean
    uploadImage?: ((file: File) => Promise<string>) | null
  }>(),
  {
    id: undefined,
    label: undefined,
    modelValue: '',
    placeholder: '',
    height: '360px',
    required: false,
    uploadImage: null,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const { text } = useLocale()
const { isDark } = useTheme()
const rootRef = ref<HTMLElement | null>(null)
const editor = shallowRef<any>(null)
const uploadError = ref('')
let syncingFromEditor = false

const toolbarItems = computed(() => {
  const base: any[] = [
    ['heading', 'bold', 'italic', 'strike'],
    ['hr', 'quote'],
    ['ul', 'ol', 'task'],
    ['table', 'link'],
    ['code', 'codeblock'],
  ]

  if (props.uploadImage) {
    base[3] = ['table', 'image', 'link']
  }

  return base
})

function parseUploadedImageMarkdown(markdown: string) {
  const match = markdown.match(/^!\[(.*)]\((.*)\)$/)
  if (!match) {
    return { url: markdown, alt: 'image' }
  }
  return { alt: match[1] || 'image', url: match[2] }
}

async function createEditor() {
  if (!rootRef.value) return

  try {
    const { default: Editor } = await import('@toast-ui/editor')
    editor.value?.destroy?.()
    rootRef.value.innerHTML = ''

    editor.value = new Editor({
      el: rootRef.value,
      height: props.height,
      initialValue: props.modelValue ?? '',
      initialEditType: 'markdown',
      previewStyle: 'vertical',
      placeholder: props.placeholder,
      autofocus: false,
      usageStatistics: false,
      theme: isDark.value ? 'dark' : 'light',
      toolbarItems: toolbarItems.value,
      hooks: {
        addImageBlobHook: async (blob: Blob | File, callback: (url: string, altText?: string) => void) => {
          if (!props.uploadImage) {
            uploadError.value = text('이 화면에서는 이미지 업로드를 사용할 수 없습니다.', 'Image upload is not available here.')
            return false
          }

          uploadError.value = ''
          try {
            const file = blob instanceof File ? blob : new File([blob], 'image.png', { type: blob.type })
            const markdown = await props.uploadImage(file)
            const image = parseUploadedImageMarkdown(markdown)
            callback(image.url, image.alt)
          } catch (error: any) {
            uploadError.value =
              error?.data?.message ??
              error?.message ??
              text('이미지를 업로드하지 못했습니다.', 'Failed to upload the image.')
          }
          return false
        },
      },
      events: {
        change: () => {
          const nextValue = editor.value?.getMarkdown?.() ?? ''
          syncingFromEditor = true
          emit('update:modelValue', nextValue)
          nextTick(() => {
            syncingFromEditor = false
          })
        },
      },
    })
  } catch (error: any) {
    uploadError.value =
      error?.message ??
      text('에디터를 불러오지 못했습니다.', 'Failed to load the editor.')
  }
}

watch(
  () => props.modelValue,
  (value) => {
    if (syncingFromEditor || !editor.value) return
    if ((editor.value.getMarkdown?.() ?? '') !== (value ?? '')) {
      editor.value.setMarkdown(value ?? '', false)
    }
  },
)

watch(isDark, async () => {
  const current = editor.value?.getMarkdown?.() ?? props.modelValue ?? ''
  emit('update:modelValue', current)
  await nextTick()
  await createEditor()
})

onMounted(createEditor)

onBeforeUnmount(() => {
  editor.value?.destroy?.()
  editor.value = null
})
</script>

<template>
  <div class="space-y-2">
    <label v-if="label && id" :for="id" class="text-sm font-medium">{{ label }}</label>
    <div v-else-if="label" class="text-sm font-medium">{{ label }}</div>

    <div
      :id="id"
      ref="rootRef"
      class="loj-board-editor overflow-hidden rounded-md border border-input bg-background"
    />

    <div v-if="uploadError" class="ui-alert ui-alert-destructive">
      {{ uploadError }}
    </div>
  </div>
</template>

<style>
.loj-board-editor .toastui-editor-defaultUI {
  border: 0;
  font-family: inherit;
}

.loj-board-editor .toastui-editor-toolbar,
.loj-board-editor .toastui-editor-defaultUI-toolbar {
  border-color: var(--border);
}

.loj-board-editor .toastui-editor-md-container,
.loj-board-editor .toastui-editor-ww-container,
.loj-board-editor .toastui-editor-md-preview,
.loj-board-editor .toastui-editor-contents {
  font-family: inherit;
}

.dark .loj-board-editor .toastui-editor-defaultUI,
.dark .loj-board-editor .toastui-editor-toolbar,
.dark .loj-board-editor .toastui-editor-defaultUI-toolbar {
  border-color: var(--border);
}
</style>

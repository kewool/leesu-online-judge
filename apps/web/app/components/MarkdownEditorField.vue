<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    id?: string
    label?: string
    modelValue?: string
    placeholder?: string
    minHeightClass?: string
    required?: boolean
    enableMath?: boolean
    uploadImage?: ((file: File) => Promise<string>) | null
  }>(),
  {
    id: undefined,
    placeholder: '',
    minHeightClass: 'min-h-[160px]',
    required: false,
    enableMath: false,
    uploadImage: null,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const { text } = useLocale()
const mode = ref<'write' | 'preview'>('write')
const previewHtml = computed(() => useMarkdown(props.modelValue, { math: props.enableMath }))
const textareaRef = ref<HTMLTextAreaElement | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)
const isUploading = ref(false)
const uploadError = ref('')

function openImagePicker() {
  if (!props.uploadImage || isUploading.value) {
    return
  }

  uploadError.value = ''
  fileInputRef.value?.click()
}

async function handleImageSelected(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]

  if (!file || !props.uploadImage) {
    return
  }

  isUploading.value = true
  uploadError.value = ''

  try {
    const markdown = await props.uploadImage(file)
    insertMarkdown(markdown)
  } catch (error: any) {
    uploadError.value =
      error?.data?.message ??
      error?.message ??
      text('이미지를 업로드하지 못했습니다.', 'Failed to upload the image.')
  } finally {
    isUploading.value = false
    input.value = ''
  }
}

function insertMarkdown(markdown: string) {
  const textarea = textareaRef.value
  const currentValue = props.modelValue ?? ''

  if (!textarea) {
    emit('update:modelValue', [currentValue, markdown].filter(Boolean).join('\n\n'))
    return
  }

  const start = textarea.selectionStart ?? currentValue.length
  const end = textarea.selectionEnd ?? currentValue.length
  const before = currentValue.slice(0, start)
  const after = currentValue.slice(end)
  const leading = before && !before.endsWith('\n') ? '\n\n' : ''
  const trailing = after && !after.startsWith('\n') ? '\n\n' : ''
  const nextValue = `${before}${leading}${markdown}${trailing}${after}`

  emit('update:modelValue', nextValue)

  nextTick(() => {
    const cursor = before.length + leading.length + markdown.length
    textarea.focus()
    textarea.setSelectionRange(cursor, cursor)
  })
}
</script>

<template>
  <div class="space-y-2">
    <div class="flex items-center justify-between gap-3">
      <label v-if="label && id" :for="id" class="text-sm font-medium">{{ label }}</label>
      <div v-else-if="label" class="text-sm font-medium">{{ label }}</div>
      <div v-else />

      <div class="flex items-center gap-2">
        <input
          ref="fileInputRef"
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
          class="hidden"
          @change="handleImageSelected"
        >

        <button
          v-if="uploadImage"
          type="button"
          class="ui-button ui-button-outline ui-button-size-sm"
          :disabled="isUploading"
          @click="openImagePicker"
        >
          {{ isUploading ? text('업로드 중...', 'Uploading...') : text('이미지 업로드', 'Upload image') }}
        </button>

        <div class="ui-tabs-list">
          <button
            type="button"
            :class="['ui-tabs-trigger', mode === 'write' ? 'ui-tabs-trigger-active' : '']"
            @click="mode = 'write'"
          >
            {{ text('쓰기', 'Write') }}
          </button>
          <button
            type="button"
            :class="['ui-tabs-trigger', mode === 'preview' ? 'ui-tabs-trigger-active' : '']"
            @click="mode = 'preview'"
          >
            {{ text('미리보기', 'Preview') }}
          </button>
        </div>
      </div>
    </div>

    <div v-show="mode === 'write'">
      <textarea
        ref="textareaRef"
        :id="id"
        :value="modelValue"
        :required="required"
        :placeholder="placeholder"
        :class="['ui-textarea', minHeightClass]"
        @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
      />
    </div>

    <div
      v-show="mode === 'preview'"
      :class="[
        'ui-markdown rounded-md border border-border bg-muted/20 p-4',
        minHeightClass,
      ]"
      v-html="previewHtml"
    />

    <div v-if="uploadError" class="ui-alert ui-alert-destructive">
      {{ uploadError }}
    </div>
  </div>
</template>

<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    id?: string
    label?: string
    modelValue?: string
    placeholder?: string
    minHeightClass?: string
    required?: boolean
  }>(),
  {
    id: undefined,
    placeholder: '',
    minHeightClass: 'min-h-[160px]',
    required: false,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const { text } = useLocale()
const mode = ref<'write' | 'preview'>('write')
const previewHtml = computed(() => useMarkdown(props.modelValue))
</script>

<template>
  <div class="space-y-2">
    <div class="flex items-center justify-between gap-3">
      <label v-if="label && id" :for="id" class="text-sm font-medium">{{ label }}</label>
      <div v-else-if="label" class="text-sm font-medium">{{ label }}</div>
      <div v-else />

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

    <div v-show="mode === 'write'">
      <textarea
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
  </div>
</template>

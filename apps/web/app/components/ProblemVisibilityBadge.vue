<script setup lang="ts">
const props = defineProps<{
  visibility?: string | null
}>()

const { getProblemVisibilityLabel } = useUi()

const normalizedVisibility = computed(() => String(props.visibility ?? '').trim())
const shouldShow = computed(
  () => normalizedVisibility.value.length > 0 && normalizedVisibility.value !== 'PUBLIC',
)
</script>

<template>
  <span
    v-if="shouldShow"
    class="ui-badge ui-badge-outline border-yellow-500/20 bg-yellow-500/10 text-yellow-700"
  >
    {{ getProblemVisibilityLabel(normalizedVisibility) }}
  </span>
</template>

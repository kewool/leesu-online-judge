<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    name?: string | null
    avatarUrl?: string | null
    sizeClass?: string
    textClass?: string
  }>(),
  {
    name: '',
    avatarUrl: null,
    sizeClass: 'size-10',
    textClass: 'text-sm',
  },
)

const initial = computed(() => props.name?.trim().slice(0, 1).toUpperCase() || 'U')
const imageFailed = ref(false)
const imageUrl = computed(() => {
  if (!props.avatarUrl || imageFailed.value) {
    return null
  }

  return props.avatarUrl
})

watch(
  () => props.avatarUrl,
  () => {
    imageFailed.value = false
  },
)
</script>

<template>
  <span :class="['ui-avatar overflow-hidden rounded-full', sizeClass]">
    <img
      v-if="imageUrl"
      :key="imageUrl"
      :src="imageUrl"
      alt=""
      class="h-full w-full object-cover"
      loading="lazy"
      decoding="async"
      @error="imageFailed = true"
    />
    <span
      v-else
      :class="['inline-flex h-full w-full items-center justify-center font-medium', textClass]"
    >
      {{ initial }}
    </span>
  </span>
</template>

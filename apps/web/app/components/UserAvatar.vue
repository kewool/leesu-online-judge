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
</script>

<template>
  <span :class="['ui-avatar overflow-hidden rounded-full', sizeClass]">
    <img
      v-if="avatarUrl"
      :src="avatarUrl"
      alt=""
      class="h-full w-full object-cover"
      loading="lazy"
      decoding="async"
    />
    <span
      v-else
      :class="['inline-flex h-full w-full items-center justify-center font-medium', textClass]"
    >
      {{ initial }}
    </span>
  </span>
</template>

<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    size?: 'sm' | 'md' | 'lg'
    showText?: boolean
  }>(),
  {
    size: 'md',
    showText: true,
  },
)

const sizeClasses = computed(() => {
  if (props.size === 'sm') {
    return {
      mark: 'size-8',
      title: 'text-base',
      subtitle: 'text-[10px]',
      gap: 'gap-2.5',
    }
  }

  if (props.size === 'lg') {
    return {
      mark: 'size-11',
      title: 'text-xl',
      subtitle: 'text-xs',
      gap: 'gap-3.5',
    }
  }

  return {
    mark: 'size-9',
    title: 'text-lg',
    subtitle: 'text-[11px]',
    gap: 'gap-3',
  }
})
</script>

<template>
  <span :class="['inline-flex min-w-0 max-w-full items-center', sizeClasses.gap]">
    <img src="/brand/leesu-mark.svg" alt="" :class="[sizeClasses.mark, 'shrink-0']" />
    <span v-if="showText" class="flex min-w-0 flex-col overflow-hidden leading-none">
      <span :class="[sizeClasses.title, 'truncate font-black tracking-tight text-foreground']">Leesu</span>
      <span
        :class="[
          sizeClasses.subtitle,
          'truncate font-semibold uppercase tracking-[0.18em] text-muted-foreground sm:tracking-[0.22em]',
        ]"
      >
        Online Judge
      </span>
    </span>
  </span>
</template>

<script setup lang="ts">
defineProps<{
  tier?: string | null
}>()

const { getTierClass, hasProblemTier } = useUi()
</script>

<template>
  <span
    v-if="hasProblemTier(tier)"
    :class="[
      'ui-badge ui-badge-outline min-w-[5.25rem] justify-center font-semibold tabular-nums',
      getTierClass(tier),
    ]"
    :title="tier ?? undefined"
  >
    {{ tier }}
  </span>
</template>

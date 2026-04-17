<script setup lang="ts">
const props = defineProps<{
  current: 'users' | 'reports' | 'similarity' | 'automation'
}>()

const { text } = useLocale()

const links = computed(() => [
  {
    key: 'users' as const,
    href: '/admin/users',
    label: text('사용자 관리', 'User management'),
  },
  {
    key: 'reports' as const,
    href: '/admin/post-reports',
    label: text('게시글 신고', 'Post reports'),
  },
  {
    key: 'similarity' as const,
    href: '/admin/code-similarity',
    label: text('유사도 검토', 'Similarity review'),
  },
  {
    key: 'automation' as const,
    href: '/admin/automation-reviews',
    label: text('자동화 검토', 'Automation review'),
  },
])
</script>

<template>
  <div class="mb-6">
    <div class="ui-tabs-list">
      <NuxtLink
        v-for="link in links"
        :key="link.key"
        :to="link.href"
        :class="['ui-tabs-trigger', props.current === link.key ? 'ui-tabs-trigger-active' : '']"
      >
        {{ link.label }}
      </NuxtLink>
    </div>
  </div>
</template>

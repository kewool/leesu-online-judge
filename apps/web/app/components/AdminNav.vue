<script setup lang="ts">
const props = defineProps<{
  current:
    | 'users'
    | 'categories'
    | 'reports'
    | 'similarity'
    | 'automation'
    | 'judging'
    | 'solved-ac'
}>()

const { text } = useLocale()
const { user } = useSession()

const isAdmin = computed(() => user.value?.role === 'ADMIN')

const links = computed(() => {
  const items = [
    {
      key: 'users' as const,
      href: '/admin/users',
      label: text('사용자 관리', 'User management'),
    },
    {
      key: 'judging' as const,
      href: '/admin/judging',
      label: text('채점 현황', 'Judging monitor'),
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
  ]

  if (isAdmin.value) {
    items.splice(1, 0, {
      key: 'categories' as const,
      href: '/admin/categories',
      label: text('카테고리 관리', 'Category management'),
    })
    items.splice(3, 0, {
      key: 'solved-ac' as const,
      href: '/admin/solved-ac',
      label: 'solved.ac',
    })
  }

  return items
})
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

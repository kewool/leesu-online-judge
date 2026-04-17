<script setup lang="ts">
const { text } = useLocale()
</script>

<template>
  <footer class="border-t border-border bg-background">
    <div class="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-8 md:flex-row md:items-center md:justify-between">
      <div class="min-w-0 space-y-1">
        <div>
          <BrandLogo size="lg" />
        </div>
        <div class="text-sm text-muted-foreground">
          {{ text('문제 풀이를 사랑하는 개발자들을 위해 만들어졌습니다.', 'Built for developers who love solving problems.') }}
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
        <NuxtLink to="/terms" class="transition-colors hover:text-foreground">{{ text('이용약관', 'Terms') }}</NuxtLink>
        <NuxtLink to="/privacy" class="transition-colors hover:text-foreground">{{ text('개인정보처리방침', 'Privacy') }}</NuxtLink>
      </div>
    </div>
  </footer>
</template>

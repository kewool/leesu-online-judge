<script setup lang="ts">
const { text } = useLocale();
const currentYear = new Date().getFullYear();
</script>

<template>
  <footer class="border-t border-border bg-background">
    <div
      class="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-8 md:flex-row md:items-start md:justify-between"
    >
      <div class="min-w-0 space-y-3">
        <div>
          <BrandLogo size="lg" />
        </div>
        <div class="text-sm text-muted-foreground">
          {{ text("우리는 낭만을 응원합니다.", "We root for romance.") }}
        </div>
        <div class="text-xs text-muted-foreground">
          &copy; {{ currentYear }} Leesu Online Judge. All rights reserved.
        </div>
      </div>
      <div
        class="flex shrink-0 flex-wrap items-center gap-4 text-sm text-muted-foreground"
      >
        <NuxtLink to="/terms" class="transition-colors hover:text-foreground">{{
          text("이용약관", "Terms")
        }}</NuxtLink>
        <NuxtLink
          to="/privacy"
          class="transition-colors hover:text-foreground"
          >{{ text("개인정보처리방침", "Privacy") }}</NuxtLink
        >
      </div>
    </div>
  </footer>
</template>

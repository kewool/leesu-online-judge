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
        <div
          class="flex flex-wrap gap-x-4 gap-y-1 text-xs leading-5 text-muted-foreground"
        >
          <span>{{
            text("상호: [removed]", "Business: [removed]")
          }}</span>
          <span>{{
            text("대표: [removed]", "Representative: [removed]")
          }}</span>
          <span>{{
            text(
              "사업자등록번호: [removed]",
              "Business registration no.: [removed]",
            )
          }}</span>
          <span>
            {{ text("문의:", "Support:") }}
            <a href="mailto:[removed]" class="hover:text-foreground"
              >[removed]</a
            >
          </span>
          <span>
            {{ text("개인정보 문의:", "Privacy:") }}
            <a href="mailto:[removed]" class="hover:text-foreground"
              >[removed]</a
            >
          </span>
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

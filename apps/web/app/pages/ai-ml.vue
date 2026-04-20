<script setup lang="ts">
definePageMeta({ titleText: { ko: 'AI/ML', en: 'AI/ML' } })

const { text } = useLocale()
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main class="page-container">
      <section class="ui-card">
        <div class="ui-card-header">
          <div class="ui-card-title text-2xl">AI/ML</div>
          <div class="ui-card-description">
            {{ text('준비중입니다.', 'Coming soon.') }}
          </div>
        </div>
      </section>
    </main>

    <AppFooter />
  </div>
</template>

<script setup lang="ts">
definePageMeta({
  validate: (route) => /^[1-9][0-9]*$/.test(String(route.params.id ?? '')),
})
</script>

<template>
  <NuxtPage />
</template>

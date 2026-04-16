<script setup lang="ts">
const props = defineProps<{
  page: number
  pageSize: number
  total: number
}>()

const emit = defineEmits<{
  'update:page': [value: number]
}>()

const { getPaginationWindow } = useUi()
const { text } = useLocale()

const totalPages = computed(() => Math.max(1, Math.ceil(props.total / props.pageSize)))
const pageNumbers = computed(() => getPaginationWindow(props.page, totalPages.value))
const startItem = computed(() => {
  if (props.total === 0) return 0
  return (props.page - 1) * props.pageSize + 1
})
const endItem = computed(() => Math.min(props.page * props.pageSize, props.total))

function setPage(value: number) {
  if (value < 1 || value > totalPages.value || value === props.page) return
  emit('update:page', value)
}
</script>

<template>
  <div v-if="totalPages > 1" class="pagination-responsive">
    <p class="text-xs text-muted-foreground sm:text-sm">
      {{ text('총 {total}개 중 {start}~{end}개 표시', 'Showing {start}-{end} of {total}', { total, start: startItem, end: endItem }) }}
    </p>
    <div class="pagination-controls-responsive">
      <button
        type="button"
        class="ui-button ui-button-outline ui-button-size-sm hidden sm:inline-flex"
        :disabled="page === 1"
        @click="setPage(1)"
      >
        {{ text('처음', 'First') }}
      </button>
      <button
        type="button"
        class="ui-button ui-button-outline ui-button-size-sm"
        :disabled="page === 1"
        @click="setPage(page - 1)"
      >
        {{ text('이전', 'Prev') }}
      </button>
      <button
        v-for="pageNumber in pageNumbers"
        :key="pageNumber"
        type="button"
        :class="[
          'ui-button ui-button-size-sm w-9',
          page === pageNumber ? 'ui-button-default' : 'ui-button-outline',
        ]"
        @click="setPage(pageNumber)"
      >
        {{ pageNumber }}
      </button>
      <button
        type="button"
        class="ui-button ui-button-outline ui-button-size-sm"
        :disabled="page === totalPages"
        @click="setPage(page + 1)"
      >
        {{ text('다음', 'Next') }}
      </button>
      <button
        type="button"
        class="ui-button ui-button-outline ui-button-size-sm hidden sm:inline-flex"
        :disabled="page === totalPages"
        @click="setPage(totalPages)"
      >
        {{ text('마지막', 'Last') }}
      </button>
    </div>
  </div>
</template>

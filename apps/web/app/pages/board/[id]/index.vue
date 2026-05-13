<script setup lang="ts">
import {
  ArrowLeft,
  Calendar,
  Edit,
  Eye,
  Flag,
  Heart,
  MessageSquare,
  Trash2,
  User,
} from 'lucide-vue-next'

definePageMeta({ titleText: { ko: '게시글', en: 'Post' } })

const route = useRoute()
const { user, fetchMe } = useSession()
const { text } = useLocale()
const { formatDateTime } = useUi()
const { getProblemDisplayNumber, getProblemPath, rememberProblemReturn } = useProblemNavigation()
const loginRedirectPath = computed(() => buildLoginRedirectPath(route.fullPath))

await fetchMe()

const { data, refresh } = await useAsyncData(
  () => `board-post-${String(route.params.id)}`,
  () => useApi<any>(`/posts/${route.params.id}`),
)

const post = computed(() => data.value?.post)
const canManagePost = computed(() => {
  if (!user.value || !post.value) return false

  return (
    user.value.id === post.value.author?.id ||
    user.value.role === 'ADMIN' ||
    user.value.role === 'MODERATOR'
  )
})
const isNoticePost = computed(() => post.value?.board?.kind === 'NOTICE')
const canCommentOnPost = computed(() => {
  if (!user.value || !post.value) return false
  if (!isNoticePost.value) return true

  return user.value.role === 'ADMIN' || user.value.role === 'MODERATOR'
})
const canReport = computed(() => !!user.value && !!post.value?.viewerCanReport)
const reportStatus = computed(() => post.value?.viewerReportStatus ?? null)

const commentText = ref('')
const editingCommentId = ref<string | null>(null)
const editingCommentText = ref('')
const reportReason = ref('')
const showReportForm = ref(false)
const isSubmitting = ref(false)
const isCommentSaving = ref(false)
const deletingCommentId = ref<string | null>(null)
const isDeleting = ref(false)
const isReporting = ref(false)
const isLikeSaving = ref(false)
const error = ref('')
const reportError = ref('')
const reportSuccess = ref('')

function getReportStatusLabel(status?: string | null) {
  if (status === 'RESOLVED') return text('조치 완료', 'Resolved')
  if (status === 'DISMISSED') return text('기각됨', 'Dismissed')
  return text('신고 접수됨', 'Reported')
}

function getReportStatusClass(status?: string | null) {
  if (status === 'RESOLVED') {
    return 'bg-red-500/10 text-red-600 border-red-500/20'
  }

  if (status === 'DISMISSED') {
    return 'bg-green-500/10 text-green-600 border-green-500/20'
  }

  return 'bg-yellow-500/10 text-yellow-600 border-yellow-500/20'
}

async function addComment() {
  if (!canCommentOnPost.value || !commentText.value.trim()) return

  isSubmitting.value = true
  error.value = ''

  try {
    await useApi(`/posts/${route.params.id}/comments`, {
      method: 'POST',
      body: {
        contentMd: commentText.value,
      },
    })
    commentText.value = ''
    await refresh()
  } catch {
    error.value = text('댓글 등록에 실패했습니다.', 'Failed to add the comment.')
  } finally {
    isSubmitting.value = false
  }
}

function canManageComment(comment: any) {
  if (comment.canEdit || comment.canDelete) return true
  if (!user.value) return false

  return (
    user.value.id === comment.author?.id ||
    user.value.role === 'ADMIN' ||
    user.value.role === 'MODERATOR'
  )
}

function startEditComment(comment: any) {
  editingCommentId.value = comment.id
  editingCommentText.value = comment.contentMd
  error.value = ''
}

function cancelEditComment() {
  editingCommentId.value = null
  editingCommentText.value = ''
}

async function updateComment(comment: any) {
  if (!editingCommentText.value.trim() || isCommentSaving.value) return

  isCommentSaving.value = true
  error.value = ''

  try {
    await useApi(`/posts/${route.params.id}/comments/${comment.id}`, {
      method: 'PATCH',
      body: {
        contentMd: editingCommentText.value,
      },
    })
    cancelEditComment()
    await refresh()
  } catch {
    error.value = text('댓글 수정에 실패했습니다.', 'Failed to update the comment.')
  } finally {
    isCommentSaving.value = false
  }
}

async function deleteComment(comment: any) {
  if (
    !import.meta.client ||
    !window.confirm(text('이 댓글을 삭제하시겠습니까?', 'Delete this comment?'))
  ) {
    return
  }

  deletingCommentId.value = comment.id
  error.value = ''

  try {
    await useApi(`/posts/${route.params.id}/comments/${comment.id}`, {
      method: 'DELETE',
    })
    if (editingCommentId.value === comment.id) {
      cancelEditComment()
    }
    await refresh()
  } catch {
    error.value = text('댓글 삭제에 실패했습니다.', 'Failed to delete the comment.')
  } finally {
    deletingCommentId.value = null
  }
}

async function submitReport() {
  if (!reportReason.value.trim()) return

  isReporting.value = true
  reportError.value = ''
  reportSuccess.value = ''

  try {
    await useApi(`/posts/${route.params.id}/reports`, {
      method: 'POST',
      body: {
        reason: reportReason.value,
      },
    })
    reportReason.value = ''
    showReportForm.value = false
    reportSuccess.value = text('신고를 접수했습니다.', 'The report has been submitted.')
    await refresh()
  } catch (caught: any) {
    reportError.value =
      caught?.data?.message ??
      text('게시글 신고에 실패했습니다.', 'Failed to submit the report.')
  } finally {
    isReporting.value = false
  }
}

async function deletePost() {
  if (
    !import.meta.client ||
    !window.confirm(text('이 게시글을 삭제하시겠습니까?', 'Delete this post?'))
  ) {
    return
  }

  isDeleting.value = true
  try {
    await useApi(`/posts/${route.params.id}`, { method: 'DELETE' })
    await navigateTo('/board')
  } finally {
    isDeleting.value = false
  }
}

async function toggleLike() {
  if (!post.value || isLikeSaving.value) return

  if (!user.value) {
    await navigateTo(loginRedirectPath.value)
    return
  }

  isLikeSaving.value = true

  try {
    const result = await useApi<any>(`/posts/${route.params.id}/like`, {
      method: post.value.likedByMe ? 'DELETE' : 'POST',
    })
    post.value.likedByMe = result.likedByMe
    post.value.likeCount = result.likeCount
  } finally {
    isLikeSaving.value = false
  }
}
</script>

<template>
  <div class="min-h-screen bg-background">
    <AppHeader />

    <main v-if="post" class="mx-auto max-w-4xl px-4 py-8">
      <NuxtLink
        to="/board"
        class="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft class="h-4 w-4" />
        {{ text('게시판으로 돌아가기', 'Back to board') }}
      </NuxtLink>

      <article class="mb-8">
        <div class="mb-4 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div class="mb-2 flex flex-wrap items-center gap-2">
              <span class="ui-badge ui-badge-secondary">{{ post.board.title }}</span>
              <NuxtLink
                v-if="post.problem"
                :to="getProblemPath(post.problem)"
                class="ui-badge ui-badge-outline hover:border-foreground/30"
                @click="rememberProblemReturn(post.problem)"
              >
                #{{ getProblemDisplayNumber(post.problem) }} {{ post.problem.title }}
                <ProblemVisibilityBadge :visibility="post.problem.visibility" />
              </NuxtLink>
            </div>
            <h1 class="text-2xl font-bold">{{ post.title }}</h1>
          </div>

          <div v-if="canManagePost" class="flex w-full flex-wrap gap-2 sm:w-auto">
            <NuxtLink
              :to="`/board/${post.id}/edit`"
              class="ui-button ui-button-outline ui-button-size-sm"
            >
              <Edit class="h-4 w-4" />
              {{ text('수정', 'Edit') }}
            </NuxtLink>
            <button
              type="button"
              class="ui-button ui-button-destructive ui-button-size-sm"
              :disabled="isDeleting"
              @click="deletePost"
            >
              <Trash2 class="h-4 w-4" />
              {{ isDeleting ? text('삭제 중...', 'Deleting...') : text('삭제', 'Delete') }}
            </button>
          </div>
        </div>

        <div class="mb-6 flex flex-wrap gap-4 text-sm text-muted-foreground">
          <div class="flex items-center gap-1">
            <User class="h-4 w-4" />
            <NuxtLink :to="`/profile/${post.author.handle}`" class="hover:underline">
              {{ post.author.displayName }}
            </NuxtLink>
          </div>
          <div class="flex items-center gap-1">
            <Calendar class="h-4 w-4" />
            {{ formatDateTime(post.createdAt) }}
          </div>
          <div class="flex items-center gap-1">
            <Eye class="h-4 w-4" />
            {{ text('조회 {count}', 'Views {count}', { count: post.viewCount }) }}
          </div>
          <button
            type="button"
            class="ui-button ui-button-outline ui-button-size-sm"
            :disabled="isLikeSaving"
            @click="toggleLike"
          >
            <Heart :class="['h-4 w-4', post.likedByMe ? 'fill-rose-500 text-rose-500' : '']" />
            {{ text('좋아요 {count}', 'Likes {count}', { count: post.likeCount }) }}
          </button>
          <span
            v-if="reportStatus"
            :class="['ui-badge ui-badge-outline', getReportStatusClass(reportStatus)]"
          >
            {{ getReportStatusLabel(reportStatus) }}
          </span>
        </div>

        <div
          class="ui-markdown border border-border bg-muted/30 p-4 sm:p-6"
          v-html="useMarkdown(post.contentMd)"
        />
      </article>

      <section
        v-if="canReport"
        class="mb-8 border border-border bg-muted/30 p-4"
      >
        <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div class="font-medium">{{ text('게시글 신고', 'Report post') }}</div>
            <div class="text-sm text-muted-foreground">
              {{
                reportStatus
                  ? text(
                      '이미 신고한 게시글도 사유를 다시 제출하면 재검토 상태로 바뀝니다.',
                      'You can resubmit a reason to move the report back to pending review.',
                    )
                  : text(
                      '운영진 검토가 필요한 경우에만 신고해 주세요.',
                      'Only report posts that require moderator review.',
                    )
              }}
            </div>
          </div>
          <button
            type="button"
            class="ui-button ui-button-outline ui-button-size-default"
            @click="showReportForm = !showReportForm"
          >
            <Flag class="h-4 w-4" />
            {{
              showReportForm
                ? text('신고 닫기', 'Close report form')
                : text('신고하기', 'Report')
            }}
          </button>
        </div>

        <div v-if="reportSuccess" class="ui-alert mt-4 border-green-500/20 bg-green-500/10 text-green-600">
          {{ reportSuccess }}
        </div>
        <div v-if="reportError" class="ui-alert ui-alert-destructive mt-4">
          {{ reportError }}
        </div>

        <div v-if="showReportForm" class="mt-4 space-y-3">
          <textarea
            v-model="reportReason"
            class="ui-textarea min-h-[120px]"
            :placeholder="
              text(
                '신고 사유를 구체적으로 적어 주세요.',
                'Describe why this post should be reviewed.',
              )
            "
          />
          <div class="flex justify-end">
            <button
              type="button"
              class="ui-button ui-button-default ui-button-size-default"
              :disabled="isReporting || !reportReason.trim()"
              @click="submitReport"
            >
              {{
                isReporting
                  ? text('신고 중...', 'Submitting...')
                  : text('신고 접수', 'Submit report')
              }}
            </button>
          </div>
        </div>
      </section>

      <div class="ui-separator" />

      <section>
        <h2 class="mb-4 flex items-center gap-2 text-lg font-semibold">
          <MessageSquare class="h-5 w-5" />
          {{ text('댓글 ({count})', 'Comments ({count})', { count: post.commentCount }) }}
        </h2>

        <div v-if="canCommentOnPost" class="mb-6">
          <textarea
            v-model="commentText"
            :placeholder="text('댓글을 작성해 보세요.', 'Write a comment.')"
            class="ui-textarea mb-2 min-h-[100px]"
          />
          <div v-if="error" class="mb-2 text-sm text-destructive">{{ error }}</div>
          <button
            type="button"
            class="ui-button ui-button-default ui-button-size-default w-full sm:w-auto"
            :disabled="isSubmitting || !commentText.trim()"
            @click="addComment"
          >
            {{
              isSubmitting
                ? text('등록 중...', 'Submitting...')
                : text('댓글 등록', 'Add comment')
            }}
          </button>
        </div>

        <div v-else-if="user && isNoticePost" class="mb-6 border border-border bg-muted/50 p-4 text-center text-sm text-muted-foreground">
          {{ text('공지사항에는 운영자만 댓글을 작성할 수 있습니다.', 'Only moderators and administrators can comment on notices.') }}
        </div>

        <div v-else class="mb-6 border border-border bg-muted/50 p-4 text-center">
          <p class="mb-2 text-muted-foreground">
            {{ text('댓글을 작성하려면 로그인해야 합니다.', 'You need to log in to comment.') }}
          </p>
          <NuxtLink :to="loginRedirectPath" class="ui-button ui-button-outline ui-button-size-sm">
            {{ text('로그인', 'Log in') }}
          </NuxtLink>
        </div>

        <div v-if="(post.comments?.length ?? 0) === 0" class="ui-empty">
          {{ text('아직 댓글이 없습니다.', 'There are no comments yet.') }}
        </div>

        <div v-else class="space-y-4">
          <div v-for="comment in post.comments" :key="comment.id" class="border border-border p-4">
            <div class="mb-2 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div class="flex min-w-0 flex-wrap items-center gap-2">
                <NuxtLink :to="`/profile/${comment.author.handle}`" class="font-medium hover:underline">
                  {{ comment.author.displayName }}
                </NuxtLink>
                <span class="text-xs text-muted-foreground">
                  {{ formatDateTime(comment.createdAt) }}
                </span>
                <span
                  v-if="comment.updatedAt !== comment.createdAt"
                  class="text-xs text-muted-foreground"
                >
                  {{ text('수정됨', 'Edited') }}
                </span>
              </div>
              <div v-if="canManageComment(comment)" class="flex items-center gap-2">
                <button
                  v-if="editingCommentId !== comment.id"
                  type="button"
                  class="ui-button ui-button-ghost ui-button-size-sm"
                  @click="startEditComment(comment)"
                >
                  <Edit class="h-4 w-4" />
                  {{ text('수정', 'Edit') }}
                </button>
                <button
                  type="button"
                  class="ui-button ui-button-ghost ui-button-size-sm text-destructive hover:text-destructive"
                  :disabled="deletingCommentId === comment.id"
                  @click="deleteComment(comment)"
                >
                  <Trash2 class="h-4 w-4" />
                  {{ deletingCommentId === comment.id ? text('삭제 중...', 'Deleting...') : text('삭제', 'Delete') }}
                </button>
              </div>
            </div>
            <div v-if="editingCommentId === comment.id" class="space-y-2">
              <textarea
                v-model="editingCommentText"
                class="ui-textarea min-h-[100px]"
              />
              <div class="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  class="ui-button ui-button-outline ui-button-size-sm"
                  :disabled="isCommentSaving"
                  @click="cancelEditComment"
                >
                  {{ text('취소', 'Cancel') }}
                </button>
                <button
                  type="button"
                  class="ui-button ui-button-default ui-button-size-sm"
                  :disabled="isCommentSaving || !editingCommentText.trim()"
                  @click="updateComment(comment)"
                >
                  {{ isCommentSaving ? text('저장 중...', 'Saving...') : text('저장', 'Save') }}
                </button>
              </div>
            </div>
            <div v-else class="whitespace-pre-wrap text-sm">{{ comment.contentMd }}</div>
          </div>
        </div>
      </section>
    </main>

    <main v-else class="page-container">
      <div class="ui-empty">{{ text('게시글을 찾을 수 없습니다.', 'Post not found.') }}</div>
    </main>
  </div>
</template>

<script setup lang="ts">
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  GripHorizontal,
  Vote,
} from "lucide-vue-next";

type DifficultyVoteOverview = {
  distribution: Array<{
    tierIndex: number;
    label: string;
    family: string;
    count: number;
  }>;
  items: Array<{
    user: {
      handle: string;
      displayName: string;
      avatarUrl: string | null;
    };
    tierIndex: number;
    tierLabel: string;
    tierFamily: string;
    updatedAt: string;
  }>;
  pagination: {
    page: number;
    pageSize: number;
    total: number;
  };
};

const props = defineProps<{
  problemNumber: number;
  currentTier: string | null;
  voteCount: number;
  initialVote?: number | null;
  canVote: boolean;
  maxVoteIndex?: number | null;
}>();

const emit = defineEmits<{
  updated: [problem: any];
}>();

const { text } = useLocale();
const { formatDateTime, getProblemTierMeta, getTierClass, problemTierScale } =
  useUi();

const activeTab = ref<"vote" | "status">(props.canVote ? "vote" : "status");
const userSelectedTab = ref(false);
const selectedIndex = ref(0);
const isSaving = ref(false);
const message = ref("");
const messageTone = ref<"success" | "error">("success");

const statusData = ref<DifficultyVoteOverview | null>(null);
const statusLoading = ref(false);
const statusLoaded = ref(false);
const statusError = ref("");
const statusPage = ref(1);
const statusPageSize = 10;
const votePanelRef = ref<HTMLElement | null>(null);
const measuredVotePanelHeight = ref<number | null>(null);
let votePanelResizeObserver: ResizeObserver | null = null;

const maxSelectableIndex = computed(() => {
  if (!props.canVote) {
    return problemTierScale.length - 1;
  }

  const rawValue = props.maxVoteIndex ?? problemTierScale.length - 1;
  return Math.min(problemTierScale.length - 1, Math.max(0, rawValue));
});

const effectiveInitialVote = computed(() => {
  const rawValue = props.initialVote ?? 0;
  return Math.min(maxSelectableIndex.value, Math.max(0, rawValue));
});

watch(
  () => [effectiveInitialVote.value, props.problemNumber] as const,
  () => {
    selectedIndex.value = effectiveInitialVote.value;
  },
  { immediate: true },
);

watch(
  () => props.problemNumber,
  () => {
    statusData.value = null;
    statusLoaded.value = false;
    statusError.value = "";
    statusPage.value = 1;
  },
);

watch(
  () => props.canVote,
  (canVote) => {
    if (userSelectedTab.value) {
      return;
    }

    activeTab.value = canVote ? "vote" : "status";
  },
);

watch(
  activeTab,
  async (tab) => {
    if (tab === "status") {
      await loadStatus();
    }
  },
  { immediate: true },
);

watch(statusPage, async () => {
  if (activeTab.value === "status" || statusLoaded.value) {
    await loadStatus(true);
  }
});

watch(
  () =>
    [
      activeTab.value,
      selectedIndex.value,
      message.value,
      props.canVote,
    ] as const,
  async () => {
    await nextTick();
    observeVotePanelHeight();
  },
  { flush: "post" },
);

onMounted(async () => {
  await nextTick();
  observeVotePanelHeight();
});

onBeforeUnmount(() => {
  votePanelResizeObserver?.disconnect();
  votePanelResizeObserver = null;
});

const selectedTier = computed(() => getProblemTierMeta(selectedIndex.value));
const maxSelectableTier = computed(() =>
  getProblemTierMeta(maxSelectableIndex.value),
);
const isVoteRangeLimited = computed(
  () => props.canVote && maxSelectableIndex.value < problemTierScale.length - 1,
);
const currentTierLabel = computed(
  () => props.currentTier || text("등급 없음", "Not rated yet"),
);
const hasChanged = computed(() => {
  if (props.initialVote === null || props.initialVote === undefined) {
    return true;
  }

  return effectiveInitialVote.value !== selectedIndex.value;
});

const distribution = computed(() => statusData.value?.distribution ?? []);
const distributionMaxCount = computed(() =>
  Math.max(1, ...distribution.value.map((entry) => entry.count)),
);
const statusItems = computed(() => statusData.value?.items ?? []);
const statusPagination = computed(
  () =>
    statusData.value?.pagination ?? {
      page: 1,
      pageSize: statusPageSize,
      total: 0,
    },
);
const statusPanelStyle = computed(() => ({
  height: measuredVotePanelHeight.value
    ? `${measuredVotePanelHeight.value}px`
    : "22rem",
}));

function updateMeasuredVotePanelHeight() {
  const element = votePanelRef.value;
  if (!element) {
    return;
  }

  measuredVotePanelHeight.value = Math.ceil(
    element.getBoundingClientRect().height,
  );
}

function observeVotePanelHeight() {
  if (!import.meta.client || !votePanelRef.value) {
    return;
  }

  votePanelResizeObserver?.disconnect();
  votePanelResizeObserver = new ResizeObserver(updateMeasuredVotePanelHeight);
  votePanelResizeObserver.observe(votePanelRef.value);
  updateMeasuredVotePanelHeight();
}

function move(delta: number) {
  selectedIndex.value = Math.min(
    maxSelectableIndex.value,
    Math.max(0, selectedIndex.value + delta),
  );
}

function handleSliderInput(event: Event) {
  const nextValue = Number((event.target as HTMLInputElement).value);
  selectedIndex.value = Math.min(
    maxSelectableIndex.value,
    Math.max(0, Math.round(nextValue)),
  );
}

function selectTab(tab: "vote" | "status") {
  userSelectedTab.value = true;
  activeTab.value = tab;
}

async function loadStatus(force = false) {
  if (statusLoading.value || (statusLoaded.value && !force)) {
    return;
  }

  statusLoading.value = true;
  statusError.value = "";

  try {
    statusData.value = await useApi<DifficultyVoteOverview>(
      `/problems/${props.problemNumber}/difficulty-votes?page=${statusPage.value}&pageSize=${statusPageSize}`,
    );
    statusLoaded.value = true;
  } catch (error: any) {
    statusError.value =
      error?.data?.message ??
      text("투표 현황을 불러오지 못했습니다.", "Failed to load vote status.");
  } finally {
    statusLoading.value = false;
  }
}

async function submitVote() {
  if (!props.canVote || isSaving.value) {
    return;
  }

  isSaving.value = true;
  message.value = "";

  try {
    const response = await useApi<any>(
      `/problems/${props.problemNumber}/difficulty-vote`,
      {
        method: "POST",
        body: {
          tierIndex: selectedIndex.value,
        },
      },
    );

    messageTone.value = "success";
    message.value = text(
      "난이도 투표가 반영되었습니다.",
      "Your difficulty vote has been saved.",
    );
    emit("updated", response.problem);

    if (statusLoaded.value || activeTab.value === "status") {
      await loadStatus(true);
    }
  } catch (error: any) {
    messageTone.value = "error";
    message.value =
      error?.data?.message ??
      text(
        "난이도 투표를 저장하지 못했습니다.",
        "Failed to save your difficulty vote.",
      );
  } finally {
    isSaving.value = false;
  }
}
</script>

<template>
  <div class="ui-card">
    <div class="ui-card-header">
      <div class="ui-card-title flex items-center gap-2">
        <Vote class="h-5 w-5" />
        {{ text("난이도 투표", "Difficulty vote") }}
      </div>
      <div class="ui-card-description">
        {{
          text("현재 등급 {tier}", "Current rating {tier}", {
            tier: currentTierLabel,
          })
        }}
        <template v-if="voteCount > 0">
          · {{ text("투표 {count}개", "{count} votes", { count: voteCount }) }}
        </template>
      </div>
    </div>

    <div class="ui-card-content space-y-5">
      <div class="ui-tabs-list w-full justify-start">
        <button
          type="button"
          :class="[
            'ui-tabs-trigger',
            activeTab === 'vote' ? 'ui-tabs-trigger-active' : '',
          ]"
          @click="selectTab('vote')"
        >
          <Vote class="h-4 w-4" />
          {{ text("투표", "Vote") }}
        </button>
        <button
          type="button"
          :class="[
            'ui-tabs-trigger',
            activeTab === 'status' ? 'ui-tabs-trigger-active' : '',
          ]"
          @click="selectTab('status')"
        >
          <BarChart3 class="h-4 w-4" />
          {{ text("투표 현황", "Vote status") }}
        </button>
      </div>

      <div class="relative">
        <div
          ref="votePanelRef"
          :aria-hidden="activeTab !== 'vote'"
          :class="[
            'space-y-5',
            activeTab === 'vote'
              ? ''
              : 'pointer-events-none invisible absolute inset-x-0 top-0',
          ]"
        >
          <div class="flex items-center justify-center">
            <div
              :class="[
                'flex h-20 w-20 flex-col items-center justify-center rounded-full border text-center',
                getTierClass(selectedTier.label),
              ]"
            >
              <span class="text-xs font-semibold">{{
                selectedTier.family
              }}</span>
              <span class="text-sm font-bold">{{
                selectedTier.label.replace(`${selectedTier.family} `, "")
              }}</span>
            </div>
          </div>

          <div class="text-center">
            <div class="text-lg font-semibold">{{ selectedTier.label }}</div>
          </div>

          <div class="space-y-3">
            <div class="flex items-center gap-3">
              <button
                type="button"
                class="ui-button ui-button-outline ui-button-size-sm"
                :disabled="!props.canVote || isSaving || selectedIndex === 0"
                @click="move(-1)"
              >
                <ChevronLeft class="h-4 w-4" />
              </button>

              <div class="flex-1">
                <div
                  class="mb-2 flex items-center justify-center text-muted-foreground"
                >
                  <GripHorizontal class="h-4 w-4" />
                </div>
                <input
                  type="range"
                  :value="selectedIndex"
                  min="0"
                  :max="maxSelectableIndex"
                  step="1"
                  class="h-2 w-full cursor-pointer accent-foreground"
                  :disabled="!props.canVote || isSaving"
                  @input="handleSliderInput"
                />
                <div
                  class="mt-2 flex items-center justify-between text-xs text-muted-foreground"
                >
                  <span>Bronze 5</span>
                  <span v-if="!isVoteRangeLimited">Zenith</span>
                  <span>{{ maxSelectableTier.label }}</span>
                </div>
              </div>

              <button
                type="button"
                class="ui-button ui-button-outline ui-button-size-sm"
                :disabled="
                  !props.canVote ||
                  isSaving ||
                  selectedIndex >= maxSelectableIndex
                "
                @click="move(1)"
              >
                <ChevronRight class="h-4 w-4" />
              </button>
            </div>

            <div
              class="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground"
            >
              <span>
                {{
                  text("현재 등급: {tier}", "Current rating: {tier}", {
                    tier: currentTierLabel,
                  })
                }}
              </span>
              <span
                v-if="
                  props.initialVote !== null && props.initialVote !== undefined
                "
              >
                {{
                  text("내 투표: {tier}", "My vote: {tier}", {
                    tier: getProblemTierMeta(props.initialVote).label,
                  })
                }}
              </span>
            </div>
          </div>

          <div
            v-if="message"
            class="text-sm"
            :class="
              messageTone === 'success' ? 'text-green-600' : 'text-destructive'
            "
          >
            {{ message }}
          </div>

          <div class="flex flex-wrap items-center justify-between gap-3">
            <p v-if="!props.canVote" class="text-sm text-muted-foreground">
              {{
                text(
                  "정답을 받은 뒤에만 투표할 수 있습니다.",
                  "You can vote after getting an accepted solution.",
                )
              }}
            </p>
            <p v-else class="text-sm text-muted-foreground">
              {{
                text(
                  "체감 난이도를 선택하세요.",
                  "Choose the difficulty you felt.",
                )
              }}
            </p>
            <button
              type="button"
              class="ui-button ui-button-default ui-button-size-sm"
              :disabled="!props.canVote || isSaving || !hasChanged"
              @click="submitVote"
            >
              {{
                isSaving
                  ? text("저장 중...", "Saving...")
                  : text("투표 반영", "Save vote")
              }}
            </button>
          </div>
        </div>

        <div
          v-if="activeTab === 'status'"
          class="overflow-hidden"
          :style="statusPanelStyle"
        >
          <div v-if="statusError" class="ui-alert ui-alert-destructive">
            {{ statusError }}
          </div>

          <div v-else-if="statusLoading && !statusLoaded" class="ui-empty">
            {{ text("투표 현황을 불러오는 중입니다.", "Loading vote status.") }}
          </div>

          <div
            v-else
            class="grid h-full min-h-0 gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]"
          >
            <div class="flex min-h-0 flex-col gap-4">
              <div class="flex items-center justify-between">
                <h3 class="text-base font-semibold">
                  {{ text("분포", "Distribution") }}
                </h3>
                <span class="text-sm text-muted-foreground">
                  {{
                    text("총 {count}표", "{count} votes", {
                      count: statusPagination.total,
                    })
                  }}
                </span>
              </div>

              <div
                v-if="distribution.every((entry) => entry.count === 0)"
                class="ui-empty"
              >
                {{
                  text(
                    "아직 등록된 투표가 없습니다.",
                    "There are no votes yet.",
                  )
                }}
              </div>

              <div v-else class="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
                <div
                  v-for="entry in distribution"
                  :key="entry.tierIndex"
                  class="rounded-lg border border-border p-3"
                >
                  <div class="mb-2 flex items-center justify-between gap-3">
                    <span
                      :class="[
                        'ui-badge ui-badge-outline',
                        getTierClass(entry.label),
                      ]"
                    >
                      {{ entry.label }}
                    </span>
                    <span class="text-sm text-muted-foreground">
                      {{
                        text("{count}표", "{count} votes", {
                          count: entry.count,
                        })
                      }}
                    </span>
                  </div>
                  <div class="h-2 rounded-full bg-muted">
                    <div
                      class="h-2 rounded-full bg-foreground/80 transition-[width]"
                      :style="{
                        width: `${(entry.count / distributionMaxCount) * 100}%`,
                      }"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div class="flex min-h-0 flex-col gap-4">
              <div class="flex items-center justify-between">
                <h3 class="text-base font-semibold">
                  {{ text("투표한 사용자", "Voters") }}
                </h3>
                <span class="text-sm text-muted-foreground">
                  {{ text("최신순", "Newest first") }}
                </span>
              </div>

              <div v-if="statusItems.length === 0" class="ui-empty">
                {{
                  text(
                    "표시할 투표가 없습니다.",
                    "There are no votes to display.",
                  )
                }}
              </div>

              <div v-else class="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
                <div
                  v-for="entry in statusItems"
                  :key="`${entry.user.handle}-${entry.updatedAt}`"
                  class="rounded-lg border border-border p-4"
                >
                  <div class="flex items-start justify-between gap-3">
                    <div>
                      <NuxtLink
                        :to="`/profile/${entry.user.handle}`"
                        class="font-medium hover:underline"
                      >
                        {{ entry.user.displayName }}
                      </NuxtLink>
                      <div class="mt-1 text-xs text-muted-foreground">
                        @{{ entry.user.handle }}
                      </div>
                    </div>
                    <span
                      :class="[
                        'ui-badge ui-badge-outline shrink-0',
                        getTierClass(entry.tierLabel),
                      ]"
                    >
                      {{ entry.tierLabel }}
                    </span>
                  </div>
                  <div class="mt-3 text-xs text-muted-foreground">
                    {{ formatDateTime(entry.updatedAt) }}
                  </div>
                </div>

                <PaginationControls
                  v-model:page="statusPage"
                  :page-size="statusPagination.pageSize"
                  :total="statusPagination.total"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

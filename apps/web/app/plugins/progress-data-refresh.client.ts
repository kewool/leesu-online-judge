const PROGRESS_STALE_AFTER_MS = 30 * 1000;

function isProgressAwareRoute(path: string) {
  return (
    path === "/" ||
    path === "/problems" ||
    path.startsWith("/problems/") ||
    path === "/ai-ml" ||
    path.startsWith("/ai-ml/problems/") ||
    path === "/workbooks" ||
    path.startsWith("/workbooks/") ||
    path.startsWith("/categories") ||
    path.startsWith("/profile/")
  );
}

export default defineNuxtPlugin((nuxtApp) => {
  const router = useRouter();
  const { refreshSession, user } = useSession();
  let lastSyncAt = Date.now();
  let syncPromise: Promise<void> | null = null;

  async function syncProgressState() {
    if (syncPromise) {
      return syncPromise;
    }

    syncPromise = (async () => {
      if (user.value) {
        await refreshSession().catch(() => false);
      }

      clearProgressData();
      lastSyncAt = Date.now();
    })().finally(() => {
      syncPromise = null;
    });

    return syncPromise;
  }

  router.beforeEach(async (to, from) => {
    if (!from.name || !isProgressAwareRoute(to.path)) {
      return;
    }

    if (Date.now() - lastSyncAt < PROGRESS_STALE_AFTER_MS) {
      return;
    }

    await syncProgressState();
  });

  nuxtApp.hook("app:mounted", () => {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        lastSyncAt = 0;
      }
    });
  });
});

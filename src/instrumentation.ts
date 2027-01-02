/**
 * Next.js instrumentation — start always-on workers on Node boot.
 * Keep Node-only imports inside the runtime check so edge/webpack
 * does not pull web-push → crypto into the graph.
 * @see https://nextjs.org/docs/app/building-your-application/optimizing/instrumentation
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startAnalysisScheduler } = await import("@/lib/analysis/scheduler");
    const { getVapidKeys } = await import("@/lib/push/vapid");
    const { startSignalWatcher } = await import("@/lib/push/signal-watcher");
    // Warm durable VAPID row before push routes / watcher fire
    const { setTwelveCreditCounter } = await import("@/lib/providers/twelve-data/client");
    const { hitCounter } = await import("@/lib/server/rate-counter");
    setTwelveCreditCounter(async (key) => (await hitCounter(key, 2 * 86_400_000)).count);
    await getVapidKeys().catch(() => {});
    startAnalysisScheduler();
    startSignalWatcher();
  }
}

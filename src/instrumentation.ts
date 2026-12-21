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
    const { startKeepWarm } = await import("@/lib/push/keep-warm");
    // Warm durable VAPID row before push routes / watcher fire
    await getVapidKeys().catch(() => {});
    startAnalysisScheduler();
    startSignalWatcher();
    // Local HTTP every 20s so an idle host does not sleep and stop the watchers.
    startKeepWarm();
  }
}

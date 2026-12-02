/**
 * Next.js instrumentation — start always-on workers on Node boot.
 * @see https://next.js.org/docs/app/building-your-application/optimizing/instrumentation
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startAnalysisScheduler } = await import("@/lib/analysis/scheduler");
  const { getVapidKeys } = await import("@/lib/push/vapid");
  const { startSignalWatcher } = await import("@/lib/push/signal-watcher");
  // Warm durable VAPID row before push routes / watcher fire
  await getVapidKeys().catch(() => {});
  startAnalysisScheduler();
  startSignalWatcher();
}

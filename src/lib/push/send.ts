import * as webpush from "web-push";
import { isAllowedPushEndpoint } from "./endpoint";
import {
  listPushSubscriptions,
  removePushSubscription,
  type StoredPushSubscription,
} from "./subscriptions";
import { getVapidKeys } from "./vapid";

export type PushPayload = {
  title: string;
  body: string;
  url?: string;
  tag?: string;
};

export async function sendPushToAll(payload: PushPayload): Promise<{
  sent: number;
  failed: number;
}> {
  await getVapidKeys();
  // Defense in depth: never outbound to non-allowlisted hosts
  const subs = (await listPushSubscriptions()).filter((s) =>
    isAllowedPushEndpoint(s.endpoint),
  );
  if (subs.length === 0) return { sent: 0, failed: 0 };

  const body = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url ?? "/#notices",
    tag: payload.tag ?? "enmyaku-signal",
  });

  let sent = 0;
  let failed = 0;

  await Promise.all(
    subs.map(async (sub: StoredPushSubscription) => {
      if (!isAllowedPushEndpoint(sub.endpoint)) {
        await removePushSubscription(sub.endpoint);
        failed += 1;
        return;
      }
      try {
        await webpush.sendNotification(sub, body, {
          TTL: 60 * 60,
          urgency: "high",
          timeout: 5000,
        });
        sent += 1;
      } catch (err) {
        failed += 1;
        const status =
          err && typeof err === "object" && "statusCode" in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;
        // Gone / expired subscription
        if (status === 404 || status === 410) {
          await removePushSubscription(sub.endpoint);
        }
      }
    }),
  );

  return { sent, failed };
}

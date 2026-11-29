import * as webpush from "web-push";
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
  getVapidKeys();
  const subs = listPushSubscriptions();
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
      try {
        await webpush.sendNotification(sub, body, {
          TTL: 60 * 60,
          urgency: "high",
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
          removePushSubscription(sub.endpoint);
        }
      }
    }),
  );

  return { sent, failed };
}

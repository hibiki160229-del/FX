import {
  upsertPushSubscription,
  type StoredPushSubscription,
} from "@/lib/push";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      subscription?: StoredPushSubscription;
    };
    const sub = body.subscription;
    if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) {
      return NextResponse.json(
        { error: "invalid subscription" },
        { status: 400 },
      );
    }
    const count = upsertPushSubscription(sub);
    return NextResponse.json({ ok: true, count });
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
}

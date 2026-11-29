import { removePushSubscription } from "@/lib/push";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { endpoint?: string };
    if (!body.endpoint) {
      return NextResponse.json({ error: "missing endpoint" }, { status: 400 });
    }
    const count = removePushSubscription(body.endpoint);
    return NextResponse.json({ ok: true, count });
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
}

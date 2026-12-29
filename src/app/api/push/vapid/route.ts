import { getVapidKeys } from "@/lib/push";
import { deskUnauthorizedBody, requireDeskAccess } from "@/lib/server/auth";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireDeskAccess(req);
  if (!auth.ok) {
    return NextResponse.json(deskUnauthorizedBody(auth), { status: 401 });
  }
  const keys = await getVapidKeys();
  return NextResponse.json({
    publicKey: keys.publicKey,
  });
}

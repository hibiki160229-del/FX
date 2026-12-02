import { getVapidKeys } from "@/lib/push";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const keys = await getVapidKeys();
  return NextResponse.json({
    publicKey: keys.publicKey,
  });
}

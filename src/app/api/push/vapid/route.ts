import { getVapidKeys } from "@/lib/push";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const keys = getVapidKeys();
  return NextResponse.json({
    publicKey: keys.publicKey,
  });
}

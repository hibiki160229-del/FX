import { requireDeskAccess } from "@/lib/server/auth";
import { isDeskPasswordConfigured } from "@/lib/server/desk-session";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/desk/session — whether this caller may use the desk UI. */
export async function GET(req: Request) {
  const auth = await requireDeskAccess(req);
  return NextResponse.json(
    {
      ok: true,
      unlocked: auth.ok,
      canLogout: auth.via === "desk_password",
      passwordConfigured: isDeskPasswordConfigured(),
    },
    {
      headers: {
        "Cache-Control": "private, no-store",
      },
    },
  );
}

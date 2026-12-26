import { NextRequest, NextResponse } from "next/server";
import { syncDistrictBookingEmails } from "@/lib/district-email-sync";

export async function GET(req: NextRequest) {
  const secret = req.nextUrl.searchParams.get("secret") || req.headers.get("x-cron-secret");
  const expected = process.env.DISTRICT_SYNC_SECRET || process.env.CRON_SECRET;

  if (expected && secret !== expected) {
    return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const res = await syncDistrictBookingEmails({ lookbackDays: 7 });
  return NextResponse.json(res, { status: res.success || !res.configured ? 200 : 500 });
}

export async function POST(req: NextRequest) {
  return GET(req);
}

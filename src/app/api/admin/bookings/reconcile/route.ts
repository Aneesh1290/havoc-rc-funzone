import { NextResponse } from "next/server";
import { checkSessionAction } from "@/app/login/actions";
import { db, checkAndMarkNoShowBookings } from "@/lib/db";
import { reconcilePendingHold } from "@/lib/order-reconciliation";

export async function POST() {
  try {
    const session = await checkSessionAction();
    if (!session) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const role = String(session.role || "").toLowerCase();
    const username = String(session.username || "").toLowerCase();
    const isAdmin =
      role === "administrator" ||
      role === "super_admin" ||
      role === "super admin" ||
      username === "admin";

    if (!isAdmin) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Administrator access required." },
        { status: 403 }
      );
    }

    // 1. Reconcile all pending ICICI checkout holds (not capped at 10)
    const pendingHolds = db
      .prepare(`
        SELECT txn_id, customer_name, amount, created_at
        FROM online_checkout_holds
        ORDER BY id DESC
      `)
      .all() as { txn_id: string; customer_name: string; amount: number; created_at: string }[];

    let reconciledCount = 0;
    const errors: { txn_id: string; error: string }[] = [];

    for (const hold of pendingHolds) {
      try {
        const res = await reconcilePendingHold(hold.txn_id);
        if (res.success && !res.alreadyProcessed) {
          reconciledCount += 1;
        }
      } catch (err: any) {
        errors.push({ txn_id: hold.txn_id, error: err?.message || "Reconcile error" });
      }
    }

    // 2. Reconcile overdue unfulfilled bookings into No Show
    const noShowResult = checkAndMarkNoShowBookings();

    return NextResponse.json({
      success: true,
      scannedHolds: pendingHolds.length,
      reconciledOrders: reconciledCount,
      noShowMarked: noShowResult.markedCount,
      errorCount: errors.length,
      errors: errors.slice(0, 10),
    });
  } catch (error: any) {
    console.error("[Admin Reconcile Bookings Error]", error);
    return NextResponse.json(
      { success: false, error: error?.message || "Failed to reconcile bookings." },
      { status: 500 }
    );
  }
}

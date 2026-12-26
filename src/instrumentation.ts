export async function register() {
  // Only run background sync on the Node.js server runtime (never Edge or build time)
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;

  const g = globalThis as typeof globalThis & {
    __districtAutoSyncStarted?: boolean;
    __districtAutoSyncRunning?: boolean;
  };

  if (g.__districtAutoSyncStarted) return;
  g.__districtAutoSyncStarted = true;

  const host = (process.env.DISTRICT_IMAP_HOST || "").trim();
  const user = (process.env.DISTRICT_IMAP_USER || "").trim();
  const pass = (process.env.DISTRICT_IMAP_PASS || "").trim();

  if (!host || !user || !pass) {
    return;
  }

  const rawInterval = Number(process.env.DISTRICT_SYNC_INTERVAL_MS || 60_000);
  const intervalMs = Number.isFinite(rawInterval) && rawInterval >= 30_000 ? rawInterval : 60_000;

  const runSync = async () => {
    if (g.__districtAutoSyncRunning) return;
    g.__districtAutoSyncRunning = true;
    try {
      const { syncDistrictBookingEmails } = await import("./lib/district-email-sync");
      const res = await syncDistrictBookingEmails({ lookbackDays: 7 });
      if (res.imported > 0) {
        console.log(
          `[District Auto-Sync] Imported ${res.imported} booking(s):`,
          res.importedOrders.map((o) => `${o.orderCode} (${o.bookingCode})`).join(", ")
        );
      }
      if (!res.success && res.error) {
        console.error("[District Auto-Sync] Error:", res.error);
      }
    } catch (err) {
      console.error("[District Auto-Sync] Unexpected error:", err);
    } finally {
      g.__districtAutoSyncRunning = false;
    }
  };

  // Run first check shortly after server boots, then every intervalMs
  const initialTimer = setTimeout(runSync, 15_000);
  if (typeof initialTimer.unref === "function") initialTimer.unref();

  const timer = setInterval(runSync, intervalMs);
  if (typeof timer.unref === "function") timer.unref();

  console.log(`[District Auto-Sync] Started background email sync every ${Math.round(intervalMs / 1000)}s`);
}

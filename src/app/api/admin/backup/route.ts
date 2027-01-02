import { NextResponse } from "next/server";
import { checkSessionAction } from "@/app/login/actions";
import { db } from "@/lib/db";

export async function GET() {
  try {
    const session = await checkSessionAction();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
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
        { error: "Forbidden: Administrator access required." },
        { status: 403 }
      );
    }

    const tables = db
      .prepare(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC`
      )
      .all() as { name: string }[];

    const data: Record<string, any[]> = {};
    const counts: Record<string, number> = {};

    for (const { name } of tables) {
      try {
        const safeName = name.replace(/"/g, '""');
        const rows = db.prepare(`SELECT * FROM "${safeName}"`).all();
        data[name] = rows;
        counts[name] = rows.length;
      } catch (err) {
        data[name] = [];
        counts[name] = 0;
      }
    }

    const now = new Date();
    const dateStamp = now.toISOString().slice(0, 10);
    const payload = JSON.stringify(
      {
        app: "Havoc RC Fun Zone",
        exported_at: now.toISOString(),
        exported_by: session.username || "admin",
        table_counts: counts,
        tables: data,
      },
      null,
      2
    );

    return new NextResponse(payload, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="havoc-funzone-backup-${dateStamp}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err: any) {
    console.error("[Admin Backup Error]", err);
    return NextResponse.json(
      { error: err?.message || "Failed to generate backup." },
      { status: 500 }
    );
  }
}

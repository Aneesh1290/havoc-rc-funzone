import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { deleteSimulatorSlotLocks } from './simulator-db';
import { normalizeBookingDateVariants, matchesBookingDate, isBookingDatePast, isSlotThirtyMinutesPast } from './slot-time-utils';
import { formatOrderNumber } from './order-utils';

export { normalizeBookingDateVariants, matchesBookingDate, isBookingDatePast, isSlotThirtyMinutesPast };

// Initialize the database connection
// Supports Render persistent disk mount paths (e.g. DB_PATH=/var/data/havoc.db or DATA_DIR=/var/data)
export function getDatabasePath(): string {
  // During `next build`, Render persistent disks (/var/data) are not mounted yet.
  // Use a local build DB so Next.js build-time prerendering succeeds cleanly without ENOENT.
  if (process.env.NEXT_PHASE === 'phase-production-build') {
    return path.resolve(process.cwd(), 'havoc.db');
  }

  // If DATA_DIR or DB_PATH is specified at runtime:
  if (process.env.DB_PATH) {
    try {
      const dir = path.dirname(process.env.DB_PATH);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      return process.env.DB_PATH;
    } catch (_) {
      return path.resolve(process.cwd(), 'havoc.db');
    }
  }

  if (process.env.DATA_DIR) {
    try {
      const dir = process.env.DATA_DIR;
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      return path.join(dir, 'havoc.db');
    } catch (_) {
      return path.resolve(process.cwd(), 'havoc.db');
    }
  }

  // Automatic check for common Render / Linux persistent disk mount points using static literals
  // (Static literals avoid Turbopack dynamic filesystem tracing warnings)
  try {
    if (fs.existsSync('/var/data')) return '/var/data/havoc.db';
  } catch (_) {}
  try {
    if (fs.existsSync('/data')) return '/data/havoc.db';
  } catch (_) {}
  try {
    if (fs.existsSync('/mnt/data')) return '/mnt/data/havoc.db';
  } catch (_) {}

  return path.resolve(process.cwd(), 'havoc.db');
}

const dbPath = getDatabasePath();
export const db = new Database(dbPath, { verbose: process.env.NODE_ENV === 'development' ? console.log : undefined });

// Configure SQLite for high concurrency, durability and instant responsiveness
try {
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  db.pragma('synchronous = NORMAL');
} catch (e) {
  console.warn('[SQLite PRAGMA Warning]', e);
}

// Initialize database schema
export function initDB() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS band_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      band_code TEXT NOT NULL,
      color_name TEXT NOT NULL,
      color_hex TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Standard',
      status TEXT NOT NULL DEFAULT 'available', -- 'available', 'issued', 'damaged', 'lost', 'retired'
      current_holder_name TEXT,
      current_booking_id INTEGER,
      current_order_number TEXT,
      total_uses INTEGER NOT NULL DEFAULT 0,
      notes TEXT,
      location TEXT NOT NULL DEFAULT 'warehouse', -- 'warehouse', 'reception'
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT unique_band_code_per_color UNIQUE (band_code, color_name)
    );

    CREATE TABLE IF NOT EXISTS band_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      band_id INTEGER NOT NULL,
      band_code TEXT NOT NULL,
      color_name TEXT NOT NULL,
      color_hex TEXT NOT NULL,
      transaction_type TEXT NOT NULL, -- 'STOCK_IN', 'STOCK_OUT', 'ISSUE', 'RETURN', 'DAMAGED', 'LOST', 'STATUS_CHANGE'
      quantity INTEGER NOT NULL DEFAULT 1,
      customer_name TEXT,
      booking_id INTEGER,
      order_number TEXT,
      staff_name TEXT,
      notes TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_band_items_code ON band_items(band_code);
    CREATE INDEX IF NOT EXISTS idx_band_items_status ON band_items(status);
    CREATE INDEX IF NOT EXISTS idx_band_items_color ON band_items(color_name);
    CREATE INDEX IF NOT EXISTS idx_band_tx_band_id ON band_transactions(band_id);
    CREATE INDEX IF NOT EXISTS idx_band_tx_type ON band_transactions(transaction_type);
    CREATE INDEX IF NOT EXISTS idx_band_tx_created ON band_transactions(created_at);
    CREATE TABLE IF NOT EXISTS tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      price INTEGER NOT NULL,
      capacity INTEGER NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL,
      booking_date TEXT NOT NULL,
      time_slot TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      customer_name TEXT,
      customer_email TEXT,
      customer_phone TEXT,
      total_amount INTEGER,
      payment_status TEXT DEFAULT 'Unpaid',
      fulfillment_status TEXT DEFAULT 'Unfulfilled',
      tags TEXT DEFAULT '',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(ticket_id) REFERENCES tickets(id)
    );
    CREATE TABLE IF NOT EXISTS coupons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      discount_type TEXT NOT NULL, -- 'percentage' or 'flat'
      value REAL NOT NULL,
      max_uses INTEGER, -- null for unlimited
      used_count INTEGER NOT NULL DEFAULT 0,
      expiry_date TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS admin_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT 'Admin User',
      role TEXT NOT NULL DEFAULT 'Administrator',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS vip_perks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      tagline TEXT NOT NULL,
      image TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS blocked_slots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_date TEXT NOT NULL, -- e.g. 'Oct 18' or 'ALL'
      time_slot TEXT NOT NULL,    -- e.g. '11AM-12PM' or 'ALL_DAY'
      reason TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT unique_block UNIQUE (booking_date, time_slot)
    );

    CREATE TABLE IF NOT EXISTS time_slots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      label TEXT NOT NULL UNIQUE,     -- e.g. '11AM-12PM'
      start_hour REAL NOT NULL,       -- e.g. 11.0 (for ordering and past-time checks)
      end_hour REAL NOT NULL,         -- e.g. 12.0
      active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      color TEXT,                     -- Wristband hex color e.g. '#06B6D4'
      color_name TEXT,                -- Wristband custom name e.g. 'Neon Blue Band'
      remark TEXT,                    -- Slot Type / Remark (e.g. Regular, VIP, Rush Hour)
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS site_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      description TEXT
    );

    CREATE TABLE IF NOT EXISTS online_checkout_holds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      txn_id TEXT UNIQUE NOT NULL,
      customer_name TEXT,
      customer_email TEXT,
      customer_phone TEXT,
      amount REAL NOT NULL,
      items_json TEXT NOT NULL,
      whatsapp_consent INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS online_checkout_holds_archive (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      txn_id TEXT NOT NULL,
      customer_name TEXT,
      customer_email TEXT,
      customer_phone TEXT,
      amount REAL NOT NULL,
      items_json TEXT NOT NULL,
      whatsapp_consent INTEGER DEFAULT 1,
      archived_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS addons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      price INTEGER NOT NULL,
      tagline TEXT,
      description TEXT,
      image TEXT,
      ticket_id INTEGER,
      active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS subcategory_bands (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_name TEXT NOT NULL,
      color_hex TEXT NOT NULL,
      color_name TEXT NOT NULL,
      remark TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS desk_payment_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT UNIQUE NOT NULL,
      customer_name TEXT NOT NULL,
      customer_phone TEXT NOT NULL,
      country_code TEXT DEFAULT '+91',
      total_amount REAL NOT NULL,
      booking_ids TEXT NOT NULL,
      status TEXT DEFAULT 'pending', -- 'pending' | 'completed' | 'expired'
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      paid_at DATETIME,
      payment_ref TEXT
    );

    CREATE TABLE IF NOT EXISTS cash_walkin_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT UNIQUE NOT NULL,
      customer_name TEXT,
      customer_phone TEXT NOT NULL,
      country_code TEXT DEFAULT '+91',
      items_json TEXT,
      status TEXT DEFAULT 'pending', -- 'pending' | 'completed' | 'expired'
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      expires_at DATETIME NOT NULL,
      completed_at DATETIME,
      order_number INTEGER
    );

    CREATE TABLE IF NOT EXISTS payment_gateway_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      gateway TEXT NOT NULL DEFAULT 'icici',
      merchant_txn_no TEXT,
      gateway_txn_id TEXT,
      response_code TEXT,
      status TEXT, -- 'SUCCESS', 'FAILED', 'MISMATCH', 'HOLD_MISSING'
      amount REAL,
      customer_phone TEXT,
      customer_email TEXT,
      order_code TEXT,
      raw_payload TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS quickbill_sync_state (
      id INTEGER PRIMARY KEY,
      last_synced_id INTEGER NOT NULL DEFAULT 0,
      last_synced_at TEXT DEFAULT CURRENT_TIMESTAMP,
      total_synced_count INTEGER NOT NULL DEFAULT 0
    );
  `);
  
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_cash_walkin_token ON cash_walkin_sessions(token)'); } catch (e) {}
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_cash_walkin_created ON cash_walkin_sessions(created_at)'); } catch (e) {}
  try {
    db.prepare(`
      INSERT OR IGNORE INTO quickbill_sync_state (id, last_synced_id, total_synced_count)
      VALUES (1, 0, 0)
    `).run();
  } catch (e) {}
  
  // Seed default site settings
  try {
    db.prepare(`
      INSERT OR IGNORE INTO site_settings (key, value, description) 
      VALUES ('monday_open', '0', 'Allow bookings on Mondays (1 = Open, 0 = Closed)')
    `).run();
  } catch (e) {}

  try { db.exec('ALTER TABLE time_slots ADD COLUMN color TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE time_slots ADD COLUMN color_name TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE time_slots ADD COLUMN remark TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN customer_name TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN customer_email TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN customer_phone TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN total_amount INTEGER'); } catch (e) {}
  try { db.exec("ALTER TABLE bookings ADD COLUMN payment_status TEXT DEFAULT 'Unpaid'"); } catch (e) {}
  try { db.exec("ALTER TABLE bookings ADD COLUMN fulfillment_status TEXT DEFAULT 'Unfulfilled'"); } catch (e) {}
  try { db.exec("ALTER TABLE bookings ADD COLUMN tags TEXT DEFAULT ''"); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN simulator_name TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN simulator_slot TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN created_at TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN order_number INTEGER'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN payment_ref TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN icici_txn_id TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN wristband_number TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN category_wristband_number TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN applied_coupon TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN organization_name TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN organization_type TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN organization_notes TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN deposit_amount REAL DEFAULT 0'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN expected_guests INTEGER DEFAULT 0'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN special_requests TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE coupons ADD COLUMN is_band_coupon INTEGER DEFAULT 0'); } catch (e) {}
  try { db.exec('ALTER TABLE coupons ADD COLUMN band_category TEXT DEFAULT \'VIP\''); } catch (e) {}
  try { db.exec('ALTER TABLE coupons ADD COLUMN band_color TEXT'); } catch (e) {}
  try { db.exec("ALTER TABLE coupons ADD COLUMN location TEXT DEFAULT 'warehouse'"); } catch (e) {}
  try { db.exec('ALTER TABLE coupons ADD COLUMN redeemed_booking_id INTEGER'); } catch (e) {}
  try { db.exec('ALTER TABLE coupons ADD COLUMN redeemed_by TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE coupons ADD COLUMN redeemed_at TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE tickets ADD COLUMN has_simulator_perk INTEGER DEFAULT 0'); } catch (e) {}
  try { db.exec('ALTER TABLE tickets ADD COLUMN perk_duration_mins INTEGER DEFAULT 30'); } catch (e) {}
  try { db.exec('ALTER TABLE tickets ADD COLUMN perk_title TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE tickets ADD COLUMN description TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE tickets ADD COLUMN benefits TEXT'); } catch (e) {}
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_online_holds_created ON online_checkout_holds(created_at)'); } catch (e) {}
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_online_holds_txn ON online_checkout_holds(txn_id)'); } catch (e) {}
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_desk_pay_token ON desk_payment_links(token)'); } catch (e) {}
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_desk_pay_created ON desk_payment_links(created_at)'); } catch (e) {}
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_pg_logs_merchant ON payment_gateway_logs(merchant_txn_no)'); } catch (e) {}
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_pg_logs_created ON payment_gateway_logs(created_at)'); } catch (e) {}
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS district_email_sync_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        message_id TEXT,
        booking_code TEXT,
        order_number INTEGER,
        subject TEXT,
        status TEXT NOT NULL,
        raw_error TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_district_sync_code ON district_email_sync_log(booking_code);
      CREATE INDEX IF NOT EXISTS idx_district_sync_msgid ON district_email_sync_log(message_id);

      CREATE TABLE IF NOT EXISTS district_waiting_bookings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        message_id TEXT,
        booking_code TEXT,
        customer_name TEXT,
        customer_email TEXT,
        customer_phone TEXT,
        event_date TEXT,
        time_slot TEXT,
        total_amount REAL DEFAULT 0,
        items_json TEXT NOT NULL,
        reason TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        order_number INTEGER,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_district_waiting_status ON district_waiting_bookings(status);
      CREATE INDEX IF NOT EXISTS idx_district_waiting_code ON district_waiting_bookings(booking_code);
    `);
  } catch (e) {}
  try {
    db.exec("UPDATE bookings SET applied_coupon = NULL WHERE UPPER(COALESCE(applied_coupon, '')) = 'DISTRICT'");
    db.exec("UPDATE bookings SET tags = REPLACE(tags, '[District]', '[District Zomato]') WHERE tags LIKE '%[District]%'");
    db.exec("UPDATE bookings SET payment_ref = REPLACE(payment_ref, 'DISTRICT: ', 'DISTRICT ZOMATO: ') WHERE payment_ref LIKE 'DISTRICT: %'");
  } catch (e) {}
  try { db.exec('ALTER TABLE cash_walkin_sessions ADD COLUMN remark TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN advance_notified_at TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN admin_upcoming_notified_at TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN refund_amount REAL'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN refund_ref TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN refund_reason TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN refunded_at TEXT'); } catch (e) {}
  try { db.exec("ALTER TABLE bookings ADD COLUMN order_prefix TEXT DEFAULT 'PAYDUE'"); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN reschedule_count INTEGER DEFAULT 0'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN rescheduled_at TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE bookings ADD COLUMN reschedule_history TEXT'); } catch (e) {}
  try {
    // Backfill reschedule_count and history for any bookings that were rescheduled prior to the column addition
    const legacyRescheduled = db.prepare(`
      SELECT id, tags, booking_date, time_slot, created_at
      FROM bookings 
      WHERE (reschedule_count IS NULL OR reschedule_count = 0)
        AND tags IS NOT NULL 
        AND LOWER(tags) LIKE '%resched%'
    `).all() as any[];

    for (const row of legacyRescheduled) {
      const matchCount = (row.tags.match(/resched/gi) || []).length;
      if (matchCount > 0) {
        const tagRegex = /\[Rescheduled(?:\s*\(\d+x\))?:?\s*(?:to\s+)?([^\]]+)\]/i;
        const tagMatch = row.tags.match(tagRegex);
        const detailStr = tagMatch ? tagMatch[1].trim() : `${row.booking_date} ${row.time_slot}`;

        const fallbackHistory = [
          {
            reschedule_number: matchCount,
            rescheduled_at: row.created_at || new Date().toISOString(),
            from_date: "Previous Date",
            from_slot: "Previous Slot",
            to_date: row.booking_date,
            to_slot: row.time_slot,
            note: detailStr,
            scope: "order"
          }
        ];

        db.prepare(`
          UPDATE bookings 
          SET reschedule_count = ?,
              rescheduled_at = COALESCE(rescheduled_at, ?),
              reschedule_history = COALESCE(reschedule_history, ?)
          WHERE id = ?
        `).run(matchCount, row.created_at || new Date().toISOString(), JSON.stringify(fallbackHistory), row.id);
      }
    }
  } catch (e) {}
  try {
    // Auto-fix any accidental past-year entries (e.g. 2001 -> 2026 caused by two-digit 01 typing in legacy date input)
    db.exec(`
      UPDATE bookings 
      SET booking_date = REPLACE(booking_date, '2001-', '2026-'),
          tags = REPLACE(tags, '2001-', '2026-'),
          reschedule_history = REPLACE(reschedule_history, '2001-', '2026-')
      WHERE booking_date LIKE '2001-%' 
         OR tags LIKE '%2001-%'
         OR reschedule_history LIKE '%2001-%';
    `);
  } catch (e) {}
  try {
    // Reset order 182 if it was accidentally marked as rescheduled during modal tests
    const row182 = db.prepare('SELECT id, tags, booking_date FROM bookings WHERE order_number = 182 OR id = 182').all() as any[];
    for (const r of row182) {
      const cleanTags = (r.tags || '').replace(/\[Rescheduled[^\]]*\]/gi, '').trim();
      db.prepare(`
        UPDATE bookings 
        SET reschedule_count = 0,
            rescheduled_at = NULL,
            reschedule_history = NULL,
            tags = ?
        WHERE id = ?
      `).run(cleanTags, r.id);
    }
  } catch (e) {}
  try { db.exec("ALTER TABLE band_items ADD COLUMN location TEXT DEFAULT 'warehouse'"); } catch (e) {}
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_band_items_location ON band_items(location)'); } catch (e) {}
  try {
    // Migration: If SQLite band_items table still has the legacy single-column UNIQUE(band_code), recreate with UNIQUE(band_code, color_name)
    const indexes = db.prepare('PRAGMA index_list(band_items)').all() as any[];
    const legacyAutoIndex = indexes.find(i => i.origin === 'u' && i.unique === 1);
    if (legacyAutoIndex) {
      const cols = db.prepare(`PRAGMA index_info(${legacyAutoIndex.name})`).all() as any[];
      if (cols.length === 1 && cols[0].name === 'band_code') {
        db.transaction(() => {
          db.exec(`
            CREATE TABLE band_items_rebuild (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              band_code TEXT NOT NULL,
              color_name TEXT NOT NULL,
              color_hex TEXT NOT NULL,
              category TEXT NOT NULL DEFAULT 'Standard',
              status TEXT NOT NULL DEFAULT 'available',
              current_holder_name TEXT,
              current_booking_id INTEGER,
              current_order_number TEXT,
              total_uses INTEGER NOT NULL DEFAULT 0,
              notes TEXT,
              location TEXT NOT NULL DEFAULT 'warehouse',
              created_at TEXT DEFAULT CURRENT_TIMESTAMP,
              updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
              CONSTRAINT unique_band_code_per_color UNIQUE (band_code, color_name)
            );
          `);
          db.exec('INSERT INTO band_items_rebuild SELECT * FROM band_items;');
          db.exec('DROP TABLE band_items;');
          db.exec('ALTER TABLE band_items_rebuild RENAME TO band_items;');
          db.exec('CREATE INDEX IF NOT EXISTS idx_band_items_code ON band_items(band_code);');
          db.exec('CREATE INDEX IF NOT EXISTS idx_band_items_status ON band_items(status);');
          db.exec('CREATE INDEX IF NOT EXISTS idx_band_items_color ON band_items(color_name);');
          db.exec('CREATE INDEX IF NOT EXISTS idx_band_items_location ON band_items(location);');
        })();
      }
    }
  } catch (migErr) {}
  try { db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_band_items_code_color ON band_items(band_code, color_name)'); } catch (e) {}
  try { db.exec("UPDATE band_items SET category = 'Standard' WHERE category IS NULL OR category = ''"); } catch (e) {}
  try { db.exec('ALTER TABLE admin_users ADD COLUMN permissions TEXT DEFAULT \'all\''); } catch (e) {}
  try { db.exec('ALTER TABLE admin_users ADD COLUMN must_change_password INTEGER DEFAULT 0'); } catch (e) {}
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS order_sequence (
        id INTEGER PRIMARY KEY,
        last_order_number INTEGER NOT NULL DEFAULT 0
      );
    `);
  } catch (e) {}
  try {
    db.exec(`
      UPDATE admin_users 
      SET role = 'staff' 
      WHERE LOWER(username) != 'admin' AND (role = 'Administrator' OR role IS NULL OR role = '');
    `);
  } catch (e) {}

  // Ticket table simulator perks and perks metadata columns
  try { db.exec('ALTER TABLE tickets ADD COLUMN has_simulator_perk INTEGER NOT NULL DEFAULT 0'); } catch (e) {}
  try { db.exec('ALTER TABLE tickets ADD COLUMN perk_duration_mins INTEGER NOT NULL DEFAULT 30'); } catch (e) {}
  try { db.exec('ALTER TABLE tickets ADD COLUMN perk_title TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE tickets ADD COLUMN perk_badge TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE tickets ADD COLUMN perk_description TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE tickets ADD COLUMN allowed_simulators TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE tickets ADD COLUMN description TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE tickets ADD COLUMN benefits TEXT'); } catch (e) {}
  try { db.exec('ALTER TABLE tickets ADD COLUMN is_addon INTEGER NOT NULL DEFAULT 0'); } catch (e) {}
  try { db.exec('ALTER TABLE addons ADD COLUMN benefits TEXT'); } catch (e) {}
  try {
    db.prepare("UPDATE addons SET benefits = '' WHERE UPPER(name) LIKE '%EXCAVATOR%' AND (benefits = '1-Hour arena session' OR benefits LIKE '%1-Hour arena session%')").run();
    db.prepare("UPDATE tickets SET benefits = '' WHERE (UPPER(name) LIKE '%EXCAVATOR%' OR is_addon = 1) AND (benefits = '1-Hour arena session' OR benefits LIKE '%1-Hour arena session%')").run();
  } catch (e) {}

  // Ensure dedicated ORGANISATION_RESERVATION ticket exists in DB (so group reservations do not count as VISITOR passes)
  try {
    const orgTicket = db.prepare("SELECT id FROM tickets WHERE UPPER(name) = 'ORGANISATION_RESERVATION'").get();
    if (!orgTicket) {
      db.prepare(`
        INSERT INTO tickets (name, price, capacity, active, has_simulator_perk, is_addon, description)
        VALUES ('ORGANISATION_RESERVATION', 0, 999, 0, 0, 0, 'Dedicated Arena Reservation for Schools, Parties & Groups')
      `).run();
    }
  } catch (e) {}
  try {
    const addonCount = db.prepare('SELECT COUNT(*) as count FROM addons').get() as { count: number };
    if (addonCount.count === 0) {
      let ticket = db.prepare("SELECT id FROM tickets WHERE UPPER(name) LIKE '%EXCAVATOR%' LIMIT 1").get() as { id: number } | undefined;
      if (!ticket) {
        const info = db.prepare(`
          INSERT INTO tickets (name, price, capacity, active, is_addon, description)
          VALUES (?, ?, ?, 1, 1, ?)
        `).run('RC Excavator Activity', 300, 999, 'Hydraulic RC excavator & earthmover operations in the quarry zone');
        ticket = { id: Number(info.lastInsertRowid) };
      } else {
        db.prepare('UPDATE tickets SET is_addon = 1 WHERE id = ?').run(ticket.id);
      }

      db.prepare(`
        INSERT INTO addons (name, price, tagline, description, image, ticket_id, active, sort_order)
        VALUES (?, ?, ?, ?, ?, ?, 1, 1)
      `).run(
        'RC Excavator Activity',
        300,
        'Operate realistic hydraulic RC excavators in the mining quarry zone',
        'Hands-on experience operating scale hydraulic RC excavators, dump trucks, and quarry loading equipment.',
        '/addons/excavator.png',
        ticket.id
      );
    }
  } catch (e) {
    console.error("Failed to seed default addons:", e);
  }

  // Seed default tickets ONLY if table is completely empty (never overwrite user edits)
  const count = db.prepare('SELECT COUNT(*) as count FROM tickets').get() as { count: number };
  if (count.count === 0) {
    const insert = db.prepare('INSERT INTO tickets (name, price, capacity, active, has_simulator_perk, perk_duration_mins, perk_title) VALUES (?, ?, ?, ?, ?, ?, ?)');
    insert.run('VISITOR', 300, 10, 1, 0, 30, null);
    insert.run('PARTICIPANT', 1000, 10, 1, 0, 30, null);
    insert.run('VIP_VISITOR', 500, 10, 1, 0, 30, null);
    insert.run('VIP_PARTICIPANT', 2000, 6, 1, 1, 60, '60-Min Havoc Sim Podium Session');
  }

  // Seed default admin user if table is empty
  const adminCount = db.prepare('SELECT COUNT(*) as count FROM admin_users').get() as { count: number };
  if (adminCount.count === 0) {
    // Default password 'sabharwal@65' securely hashed with bcrypt
    const defaultHash = '$2b$10$1jzr5veKnTyOLca4BKSAXOLeTYCxL5bF1BkyM6CMZ2xavjMoMvu.u';
    db.prepare('INSERT INTO admin_users (username, password_hash, name, role) VALUES (?, ?, ?, ?)').run(
      'admin',
      defaultHash,
      'Admin User',
      'Administrator'
    );
  }

  // Seed default VIP perks / simulators if table is empty
  const perkCount = db.prepare('SELECT COUNT(*) as count FROM vip_perks').get() as { count: number };
  if (perkCount.count === 0) {
    const insertPerk = db.prepare('INSERT INTO vip_perks (name, category, tagline, image, active, sort_order) VALUES (?, ?, ?, ?, 1, ?)');
    const defaultSims = [
      { name: "RC Flying Sim", category: "Flying", tagline: "Aeromodelling & Drone Flight Simulation", image: "/simulators/uploads/1789025889762-rc-flying-sim.png", order: 1 },
      { name: "Flight Sim Pro (Airbus Edition)", category: "Flying", tagline: "Commercial Dual-Seat Airliner Cockpit", image: "/simulators/flight-sim-pro(airbus).png", order: 2 },
      { name: "Flight Sim Pro (Boeing Edition)", category: "Flying", tagline: "Panoramic 180° Curved Cockpit Simulator", image: "/simulators/flight-sim-pro(boeing).png", order: 3 },
      { name: "Race Sim GT", category: "Racing", tagline: "Pro Direct Drive GT Racing Cockpit", image: "/simulators/race-sim-gt.png", order: 4 },
      { name: "Race Sim F1", category: "Racing", tagline: "Formula 1 Seating with Ultra-Wide Display", image: "/simulators/race-sim-f1.png", order: 5 },
      { name: "Race Sim Beginner", category: "Racing", tagline: "Beginner Friendly Curved Display Racing Rig", image: "/simulators/race-sim-beginner.png", order: 6 },
      { name: "Race Sim Jr. & Play Station PS5", category: "Gaming & Racing", tagline: "Youth Cockpit + PlayStation 5 Console", image: "/simulators/race-sim-jr.png", order: 7 }
    ];
    for (const sim of defaultSims) {
      insertPerk.run(sim.name, sim.category, sim.tagline, sim.image, sim.order);
    }
  }

  // Seed default hourly time slots if table is empty
  const slotCount = db.prepare('SELECT COUNT(*) as count FROM time_slots').get() as { count: number };
  if (slotCount.count === 0) {
    const insertSlot = db.prepare('INSERT INTO time_slots (label, start_hour, end_hour, active, sort_order, color) VALUES (?, ?, ?, 1, ?, ?)');
    const defaultSlots = [
      { label: "11AM-12PM", start: 11.0, end: 12.0, order: 1, color: "#06B6D4" },
      { label: "12PM-1PM",  start: 12.0, end: 13.0, order: 2, color: "#10B981" },
      { label: "1PM-2PM",   start: 13.0, end: 14.0, order: 3, color: "#F59E0B" },
      { label: "2PM-3PM",   start: 14.0, end: 15.0, order: 4, color: "#F97316" },
      { label: "3PM-4PM",   start: 15.0, end: 16.0, order: 5, color: "#EF4444" },
      { label: "4PM-5PM",   start: 16.0, end: 17.0, order: 6, color: "#8B5CF6" },
      { label: "5PM-6PM",   start: 17.0, end: 18.0, order: 7, color: "#EC4899" },
      { label: "6PM-7PM",   start: 18.0, end: 19.0, order: 8, color: "#3B82F6" },
      { label: "7PM-8PM",   start: 19.0, end: 20.0, order: 9, color: "#14B8A6" },
      { label: "8PM-9PM",   start: 20.0, end: 21.0, order: 10, color: "#84CC16" },
      { label: "9PM-10PM",  start: 21.0, end: 22.0, order: 11, color: "#EAB308" },
      { label: "10PM-11PM", start: 22.0, end: 23.0, order: 12, color: "#6366F1" },
      { label: "11PM-12AM", start: 23.0, end: 24.0, order: 13, color: "#64748B" },
    ];
    for (const s of defaultSlots) {
      insertSlot.run(s.label, s.start, s.end, s.order, s.color);
    }
  } else {
    // Backfill colors for existing slots if they don't have one set yet
    try {
      const updateColorStmt = db.prepare('UPDATE time_slots SET color = ? WHERE label = ? AND (color IS NULL OR color = \'\')');
      const fallbackPalette: Record<string, string> = {
        "11AM-12PM": "#06B6D4",
        "12PM-1PM":  "#10B981",
        "1PM-2PM":   "#F59E0B",
        "2PM-3PM":   "#F97316",
        "3PM-4PM":   "#EF4444",
        "4PM-5PM":   "#8B5CF6",
        "5PM-6PM":   "#EC4899",
        "6PM-7PM":   "#3B82F6",
        "7PM-8PM":   "#14B8A6",
        "8PM-9PM":   "#84CC16",
        "9PM-10PM":  "#EAB308",
        "10PM-11PM": "#6366F1",
        "11PM-12AM": "#64748B",
      };
      for (const [lbl, col] of Object.entries(fallbackPalette)) {
        updateColorStmt.run(col, lbl);
      }
    } catch (e) {}
  }

  // If bookings table was cleared or only has 1 record, ensure sequence matches max(id)
  try {
    const bookingStats = db.prepare('SELECT COUNT(*) as count, MAX(id) as max_id FROM bookings').get() as { count: number; max_id: number | null };
    if (bookingStats.count === 0) {
      db.prepare("DELETE FROM sqlite_sequence WHERE name = 'bookings'").run();
    } else if (bookingStats.count === 1 && bookingStats.max_id && bookingStats.max_id > 1) {
      // If there's only 1 booking left from testing, normalize it to id 1
      db.prepare('UPDATE bookings SET id = 1 WHERE id = ?').run(bookingStats.max_id);
      db.prepare("UPDATE sqlite_sequence SET seq = 1 WHERE name = 'bookings'").run();
    }
  } catch (e) {
    // sqlite_sequence may not exist yet if no table with autoincrement was touched
  }

  // Ensure legacy rows have order_number initialized
  try {
    db.exec('UPDATE bookings SET order_number = id WHERE order_number IS NULL');
  } catch (e) {
    // ignore
  }

  // Cleanup any duplicate excavator items created for Order #139 (keep only the first one)
  try {
    const excItems = db.prepare(`
      SELECT b.id FROM bookings b
      JOIN tickets t ON b.ticket_id = t.id
      WHERE (b.order_number = 139 OR (b.order_number IS NULL AND b.id = 139))
        AND UPPER(t.name) LIKE '%EXCAVATOR%'
      ORDER BY b.id ASC
    `).all() as { id: number }[];

    if (excItems.length > 1) {
      const idsToDelete = excItems.slice(1).map(x => x.id);
      const placeholders = idsToDelete.map(() => '?').join(',');
      db.prepare(`DELETE FROM bookings WHERE id IN (${placeholders})`).run(...idsToDelete);
      console.log(`[Order 139 Cleanup] Removed ${idsToDelete.length} duplicate excavator items: IDs ${idsToDelete.join(', ')}`);
    }
  } catch (e) {
    // ignore
  }

  // Ensure blocked_slots table has ticket_id column
  try { db.exec('ALTER TABLE blocked_slots ADD COLUMN ticket_id INTEGER'); } catch (e) {}

  // Automatically purge expired past blocked slots on startup
  try {
    cleanupExpiredBlockedSlots();
  } catch (e) {}

  // Synchronize active blocked_slots across date formats (e.g. 2026-11-22 <-> Nov 22)
  try {
    const existingBlocks = db.prepare("SELECT id, booking_date, time_slot, reason, ticket_id FROM blocked_slots WHERE booking_date != 'ALL'").all() as BlockedSlotRow[];
    for (const b of existingBlocks) {
      if (isBookingDatePast(b.booking_date)) continue;
      const vars = normalizeBookingDateVariants(b.booking_date);
      for (const v of vars) {
        if (v !== b.booking_date) {
          try {
            const exists = b.ticket_id
              ? db.prepare("SELECT id FROM blocked_slots WHERE booking_date = ? AND time_slot = ? AND ticket_id = ?").get(v, b.time_slot, b.ticket_id)
              : db.prepare("SELECT id FROM blocked_slots WHERE booking_date = ? AND time_slot = ? AND ticket_id IS NULL").get(v, b.time_slot);
            if (!exists) {
              db.prepare("INSERT OR IGNORE INTO blocked_slots (booking_date, time_slot, reason, ticket_id) VALUES (?, ?, ?, ?)").run(v, b.time_slot, b.reason || null, b.ticket_id || null);
            }
          } catch (insertErr) {}
        }
      }
    }
  } catch (syncBlocksErr) {}
}

// Auto-run schema migrations and initializations on module load
try {
  initDB();
} catch (e) {
  console.error("Database init error:", e);
}

export function getAvailableAddonTickets() {
  let list = db.prepare(`
    SELECT id, name, price, description, is_addon, active
    FROM tickets 
    WHERE (is_addon = 1 OR UPPER(name) LIKE '%EXCAVATOR%' OR UPPER(name) LIKE '%ADDON%' OR UPPER(name) LIKE '%ADD-ON%')
      AND active = 1
    ORDER BY name ASC
  `).all() as any[];

  if (list.length === 0) {
    list = db.prepare(`
      SELECT id, name, price, description, is_addon, active
      FROM tickets
      WHERE active = 1
      ORDER BY name ASC
    `).all() as any[];
  }
  return list;
}

export function addAddonToOrder(
  orderNumber: number,
  ticketId: number,
  quantity: number = 1,
  applyCoupon: boolean = true
) {
  const existing = db.prepare(`
    SELECT * FROM bookings 
    WHERE order_number = ? OR (order_number IS NULL AND id = ?)
    ORDER BY id ASC
    LIMIT 1
  `).get(orderNumber, orderNumber) as any;

  if (!existing) {
    throw new Error(`Order #${orderNumber} not found.`);
  }

  const ticket = db.prepare('SELECT * FROM tickets WHERE id = ?').get(ticketId) as any;
  if (!ticket) {
    throw new Error(`Ticket #${ticketId} not found.`);
  }

  const qty = Math.max(1, quantity || 1);
  const unitPrice = Number(ticket.price || 0);
  let lineTotal = Math.round(unitPrice * qty * 1.18);
  const appliedCoupon = applyCoupon && existing.applied_coupon ? String(existing.applied_coupon).trim() : null;
  if (appliedCoupon) {
    const coupon = db.prepare('SELECT discount_type, value FROM coupons WHERE UPPER(TRIM(code)) = UPPER(?)').get(appliedCoupon) as { discount_type: string; value: number } | undefined;
    if (coupon) {
      if (coupon.discount_type === 'percentage') {
        lineTotal = Math.max(0, Math.round(lineTotal * (1 - Number(coupon.value || 0) / 100)));
      } else {
        lineTotal = Math.max(0, Math.round(lineTotal - Number(coupon.value || 0)));
      }
    }
  }
  const targetOrderNum = existing.order_number || orderNumber;

  const info = db.prepare(`
    INSERT INTO bookings (
      order_number,
      ticket_id,
      booking_date,
      time_slot,
      quantity,
      customer_name,
      customer_email,
      customer_phone,
      total_amount,
      payment_status,
      fulfillment_status,
      applied_coupon,
      order_prefix,
      created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Unpaid', 'Unfulfilled', ?, ?, ?)
  `).run(
    targetOrderNum,
    ticket.id,
    existing.booking_date,
    existing.time_slot,
    qty,
    existing.customer_name,
    existing.customer_email || '',
    existing.customer_phone || '',
    lineTotal,
    appliedCoupon,
    existing.order_prefix || 'PAYDUE',
    existing.created_at || new Date().toISOString()
  );

  return { id: Number(info.lastInsertRowid), lineTotal, ticketName: ticket.name };
}

export function removeBookingItem(bookingItemId: number) {
  const item = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingItemId) as any;
  if (!item) {
    throw new Error(`Item #${bookingItemId} not found.`);
  }
  const orderNum = item.order_number || item.id;
  const countObj = db.prepare('SELECT COUNT(*) as count FROM bookings WHERE order_number = ? OR (order_number IS NULL AND id = ?)').get(orderNum, orderNum) as { count: number };
  if (countObj.count <= 1) {
    throw new Error("Cannot delete the only item in an order. Use 'Cancel Order' instead.");
  }
  return db.prepare('DELETE FROM bookings WHERE id = ?').run(bookingItemId);
}

export function upgradeBookingItem(params: {
  bookingItemId: number;
  targetTicketId: number;
  upgradeQuantity?: number;
  paymentConfirmed?: boolean;
  paymentAction?: 'due' | 'collect' | 'link' | 'complimentary' | 'downgrade';
  paymentMode?: string;
  paymentRef?: string;
  customDiffAmount?: number | null;
  simulatorName?: string | null;
  simulatorSlot?: string | null;
}) {
  const current = db.prepare(`
    SELECT b.*, t.name as current_ticket_name, t.price as current_ticket_price, t.is_addon
    FROM bookings b
    JOIN tickets t ON b.ticket_id = t.id
    WHERE b.id = ?
  `).get(params.bookingItemId) as any;

  if (!current) {
    throw new Error(`Booking item #${params.bookingItemId} not found.`);
  }

  const target = db.prepare('SELECT * FROM tickets WHERE id = ?').get(params.targetTicketId) as any;
  if (!target) {
    throw new Error(`Target ticket #${params.targetTicketId} not found.`);
  }

  const currentQty = Math.max(1, Number(current.quantity || 1));
  const upgradeQty = Math.min(currentQty, Math.max(1, Number(params.upgradeQuantity ?? currentQty)));
  const isPartialSplit = upgradeQty < currentQty;
  const remainingQty = currentQty - upgradeQty;
  const targetPrice = Number(target.price || 0);

  const currentTotalAmount = Number(current.total_amount || 0);
  const currentPrevStatus = (current.payment_status || '').toLowerCase();
  const currentDepositRaw = Number(current.deposit_amount || 0);
  const currentAlreadyPaid =
    currentPrevStatus === 'paid'
      ? currentTotalAmount
      : currentPrevStatus === 'partially paid'
        ? currentDepositRaw
        : 0;

  // Proportional split of the original item's total and paid amounts
  const portionOriginalTotal = isPartialSplit
    ? Math.round((currentTotalAmount / currentQty) * upgradeQty)
    : currentTotalAmount;
  const portionAlreadyPaid = isPartialSplit
    ? Math.round((currentAlreadyPaid / currentQty) * upgradeQty)
    : currentAlreadyPaid;

  const remainingTotal = currentTotalAmount - portionOriginalTotal;
  const remainingDeposit = Math.max(0, currentAlreadyPaid - portionAlreadyPaid);

  const targetStandardLineTotal = Math.round(targetPrice * upgradeQty * 1.18);
  const action = params.paymentAction || 'due';
  const diffAmount = Math.max(0, Number(params.customDiffAmount ?? 0));

  let newTotalAmount = portionOriginalTotal > 0 ? portionOriginalTotal : targetStandardLineTotal;
  let newDepositAmount = portionAlreadyPaid;
  let newPaymentStatus = current.payment_status || 'Paid';
  let newPaymentRef = current.payment_ref || null;
  let tagNote = isPartialSplit
    ? `[Split & Upgraded ${upgradeQty} of ${currentQty} from ${current.current_ticket_name} to ${target.name} - Complimentary / ₹0 extra]`
    : `[Upgraded from ${current.current_ticket_name} to ${target.name} (Qty ${upgradeQty}) - Complimentary / ₹0 extra]`;

  if (action === 'due' && diffAmount > 0) {
    newTotalAmount = portionOriginalTotal + diffAmount;
    newDepositAmount = portionAlreadyPaid;
    newPaymentStatus = portionAlreadyPaid > 0 ? 'Partially paid' : (current.payment_status || 'Unpaid');
    tagNote = isPartialSplit
      ? `[Split & Upgraded ${upgradeQty} of ${currentQty} from ${current.current_ticket_name} to ${target.name}: +₹${diffAmount} added to Amount Due]`
      : `[Upgraded from ${current.current_ticket_name} to ${target.name} (Qty ${upgradeQty}): +₹${diffAmount} added to Amount Due]`;
  } else if (action === 'collect' && diffAmount > 0) {
    newTotalAmount = portionOriginalTotal + diffAmount;
    newDepositAmount = portionAlreadyPaid + diffAmount;
    newPaymentStatus = newDepositAmount >= newTotalAmount ? 'Paid' : 'Partially paid';
    const modeStr = params.paymentMode || 'Desk';
    const refPart = params.paymentRef ? ` (${params.paymentRef.trim()})` : '';
    const upgradeRefText = `Upgrade ${modeStr}${refPart}: +₹${diffAmount}`;
    newPaymentRef = current.payment_ref ? `${current.payment_ref} | ${upgradeRefText}` : upgradeRefText;
    tagNote = isPartialSplit
      ? `[Split & Upgraded ${upgradeQty} of ${currentQty} from ${current.current_ticket_name} to ${target.name}: +₹${diffAmount} collected via ${modeStr}${refPart}]`
      : `[Upgraded from ${current.current_ticket_name} to ${target.name} (Qty ${upgradeQty}): +₹${diffAmount} collected via ${modeStr}${refPart}]`;
  } else if (action === 'downgrade' && diffAmount > 0) {
    newTotalAmount = Math.max(0, portionOriginalTotal - diffAmount);
    newDepositAmount = Math.min(portionAlreadyPaid, newTotalAmount);
    if (newTotalAmount <= 0 || newDepositAmount >= newTotalAmount) {
      newPaymentStatus = 'Paid';
    } else {
      newPaymentStatus = newDepositAmount > 0 ? 'Partially paid' : 'Unpaid';
    }
    tagNote = isPartialSplit
      ? `[Split & Downgraded ${upgradeQty} of ${currentQty} from ${current.current_ticket_name} to ${target.name}: -₹${diffAmount}]`
      : `[Downgraded from ${current.current_ticket_name} to ${target.name} (Qty ${upgradeQty}): -₹${diffAmount}]`;
  } else if (action === 'link' && diffAmount > 0) {
    newTotalAmount = portionOriginalTotal + diffAmount;
    newDepositAmount = portionAlreadyPaid;
    newPaymentStatus = portionAlreadyPaid > 0 ? 'Partially paid' : (current.payment_status || 'Unpaid');
    tagNote = isPartialSplit
      ? `[Split & Upgraded ${upgradeQty} of ${currentQty} from ${current.current_ticket_name} to ${target.name}: +₹${diffAmount} due via Payment Link]`
      : `[Upgraded from ${current.current_ticket_name} to ${target.name} (Qty ${upgradeQty}): +₹${diffAmount} due via Payment Link]`;
  }

  // Handle simulator perk: if passed, update; if target has no simulator perk and was not specified, clear it
  let simNameVal = isPartialSplit ? null : current.simulator_name;
  let simSlotVal = isPartialSplit ? null : current.simulator_slot;
  if (params.simulatorName !== undefined) {
    simNameVal = params.simulatorName;
  } else if (!target.has_simulator_perk && !target.name.toUpperCase().includes('VIP')) {
    simNameVal = null;
  }
  if (params.simulatorSlot !== undefined) {
    simSlotVal = params.simulatorSlot;
  } else if (!target.has_simulator_perk && !target.name.toUpperCase().includes('VIP')) {
    simSlotVal = null;
  }

  let upgradedBookingItemId = params.bookingItemId;

  const runUpgradeTxn = db.transaction(() => {
    if (isPartialSplit) {
      // 1. Reduce quantity & amount on the original row (keeps its original ticket, paid status, payment_ref, wristband)
      const splitNote = `[Split: ${upgradeQty} ticket(s) upgraded to ${target.name}]`;
      db.prepare(`
        UPDATE bookings
        SET quantity = ?,
            total_amount = ?,
            deposit_amount = ?,
            tags = CASE
              WHEN tags IS NULL OR tags = '' THEN ?
              ELSE tags || ' ' || ?
            END
        WHERE id = ?
      `).run(
        remainingQty,
        remainingTotal,
        currentPrevStatus === 'partially paid' ? remainingDeposit : (currentPrevStatus === 'paid' ? remainingTotal : currentDepositRaw),
        splitNote,
        splitNote,
        params.bookingItemId
      );

      // 2. Insert a new booking row under the same order_number for the upgraded ticket(s)
      const mergedTags = current.tags ? `${current.tags} ${tagNote}` : tagNote;
      const insertInfo = db.prepare(`
        INSERT INTO bookings (
          order_number, ticket_id, booking_date, time_slot, quantity,
          customer_name, customer_email, customer_phone, total_amount, deposit_amount,
          payment_status, fulfillment_status, simulator_name, simulator_slot,
          created_at, payment_ref, icici_txn_id, applied_coupon, order_prefix, tags,
          organization_name, organization_type, special_requests
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        current.order_number || current.id,
        target.id,
        current.booking_date,
        current.time_slot,
        upgradeQty,
        current.customer_name,
        current.customer_email || '',
        current.customer_phone || '',
        newTotalAmount,
        newDepositAmount,
        newPaymentStatus,
        action === 'downgrade' ? (current.fulfillment_status || 'Unfulfilled') : 'Unfulfilled',
        simNameVal,
        simSlotVal,
        current.created_at || new Date().toISOString(),
        newPaymentRef,
        current.icici_txn_id || null,
        current.applied_coupon || null,
        current.order_prefix || 'PAYDUE',
        mergedTags,
        current.organization_name || null,
        current.organization_type || null,
        current.special_requests || null
      );
      upgradedBookingItemId = Number(insertInfo.lastInsertRowid);
    } else {
      db.prepare(`
        UPDATE bookings 
        SET ticket_id = ?,
            total_amount = ?,
            deposit_amount = ?,
            payment_status = ?,
            fulfillment_status = ?,
            payment_ref = ?,
            category_wristband_number = NULL, -- Reset category wristband so staff issues upgraded band
            simulator_name = ?,
            simulator_slot = ?,
            tags = CASE 
              WHEN tags IS NULL OR tags = '' THEN ?
              ELSE tags || ' ' || ?
            END
        WHERE id = ?
      `).run(
        target.id,
        newTotalAmount,
        newDepositAmount,
        newPaymentStatus,
        action === 'downgrade' ? (current.fulfillment_status || 'Unfulfilled') : 'Unfulfilled',
        newPaymentRef,
        simNameVal,
        simSlotVal,
        tagNote,
        tagNote,
        params.bookingItemId
      );
    }
  });

  runUpgradeTxn();

  return {
    success: true,
    isPartialSplit,
    upgradedQuantity: upgradeQty,
    remainingQuantity: remainingQty,
    upgradedBookingItemId,
    previousTicket: current.current_ticket_name,
    upgradedTicket: target.name,
    unitDifference: 0,
    totalDifferenceWithGst: action === 'complimentary' ? 0 : diffAmount,
    newTotalAmount,
    newPaymentStatus,
    simulatorName: simNameVal,
    simulatorSlot: simSlotVal
  };
}

export function updateBookingItemSimulator(params: {
  bookingItemId: number;
  simulatorName: string | null;
  simulatorSlot: string | null;
}) {
  return db.prepare(`
    UPDATE bookings 
    SET simulator_name = ?,
        simulator_slot = ?
    WHERE id = ?
  `).run(params.simulatorName, params.simulatorSlot, params.bookingItemId);
}

export function updateBookingScheduleAndContact(params: {
  orderNumber: number;
  bookingItemId?: number;
  scope?: 'order' | 'item';
  newDate?: string;
  newTimeSlot?: string;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
}) {
  const targetOrderNum = params.orderNumber;
  const isItemScope = params.scope === 'item' && params.bookingItemId;

  // 1. Update customer contact details across all items under this order
  if (params.customerName !== undefined || params.customerPhone !== undefined || params.customerEmail !== undefined) {
    db.prepare(`
      UPDATE bookings 
      SET customer_name = COALESCE(?, customer_name),
          customer_phone = COALESCE(?, customer_phone),
          customer_email = COALESCE(?, customer_email)
      WHERE order_number = ? OR (order_number IS NULL AND id = ?)
    `).run(
      params.customerName ? params.customerName.trim() : null,
      params.customerPhone ? params.customerPhone.trim() : null,
      params.customerEmail ? params.customerEmail.trim() : null,
      targetOrderNum,
      targetOrderNum
    );
  }

  // 2. Update date and/or time slot
  if (params.newDate || params.newTimeSlot) {
    let cleanDate = params.newDate ? params.newDate.trim() : null;
    if (cleanDate && /^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      const parts = cleanDate.split('-');
      if (parseInt(parts[0]) < 2024) {
        cleanDate = `${new Date().getFullYear()}-${parts[1]}-${parts[2]}`;
      }
    }
    const cleanSlot = params.newTimeSlot ? params.newTimeSlot.trim() : null;

    // Fetch existing records to track previous dates, count and simulator slot locks
    const existingRows = isItemScope
      ? (db.prepare('SELECT id, booking_date, time_slot, reschedule_count, reschedule_history, tags, simulator_name, simulator_slot FROM bookings WHERE id = ?').all(params.bookingItemId) as any[])
      : (db.prepare('SELECT id, booking_date, time_slot, reschedule_count, reschedule_history, tags, simulator_name, simulator_slot FROM bookings WHERE order_number = ? OR (order_number IS NULL AND id = ?)').all(targetOrderNum, targetOrderNum) as any[]);

    const first = existingRows[0] || {};
    const fromDate = (first.booking_date || '').trim();
    const fromSlot = (first.time_slot || '').trim();
    const toDate = cleanDate || fromDate;
    const toSlot = cleanSlot || fromSlot;
    const isDateChanged = cleanDate && cleanDate !== fromDate;

    // Guard: If neither the date nor the slot actually changed, do NOT record a reschedule
    if (toDate === fromDate && toSlot === fromSlot) {
      return { success: true, changed: false };
    }

    const legacyCount = (first.tags && first.tags.toLowerCase().includes('resched')) ? (first.tags.match(/resched/gi) || []).length : 0;
    const currentCount = Math.max(Number(first.reschedule_count || 0), legacyCount);
    const newCount = currentCount + 1;
    const nowIso = new Date().toISOString();

    let history: any[] = [];
    try {
      if (first.reschedule_history) {
        history = JSON.parse(first.reschedule_history);
        if (!Array.isArray(history)) history = [];
      }
    } catch (_) {
      history = [];
    }

    if (history.length === 0 && legacyCount > 0) {
      history.push({
        reschedule_number: legacyCount,
        rescheduled_at: first.created_at || nowIso,
        from_date: "Earlier Date",
        from_slot: "Earlier Slot",
        to_date: fromDate,
        to_slot: fromSlot,
        scope: "order"
      });
    }

    history.push({
      reschedule_number: newCount,
      rescheduled_at: nowIso,
      from_date: fromDate,
      from_slot: fromSlot,
      to_date: toDate,
      to_slot: toSlot,
      scope: params.scope || (isItemScope ? 'item' : 'order')
    });

    const historyJson = JSON.stringify(history);
    const tagNote = `[Rescheduled (${newCount}x): ${fromDate} ${fromSlot} -> ${toDate} ${toSlot}]`;

    if (isItemScope && params.bookingItemId) {
      db.prepare(`
        UPDATE bookings 
        SET booking_date = COALESCE(?, booking_date),
            time_slot = COALESCE(?, time_slot),
            wristband_number = NULL, -- Reset slot wristband for new slot
            simulator_slot = CASE 
              WHEN ? = 1 AND simulator_name IS NOT NULL AND simulator_name != '' THEN '(Pending Re-assignment)'
              ELSE simulator_slot
            END,
            reschedule_count = ?,
            rescheduled_at = ?,
            reschedule_history = ?,
            tags = CASE 
              WHEN tags IS NULL OR tags = '' THEN ?
              ELSE tags || ' ' || ?
            END
        WHERE id = ?
      `).run(cleanDate, cleanSlot, isDateChanged ? 1 : 0, newCount, nowIso, historyJson, tagNote, tagNote, params.bookingItemId);
    } else {
      db.prepare(`
        UPDATE bookings 
        SET booking_date = COALESCE(?, booking_date),
            time_slot = COALESCE(?, time_slot),
            wristband_number = NULL, -- Reset slot wristband for new slot
            simulator_slot = CASE 
              WHEN ? = 1 AND simulator_name IS NOT NULL AND simulator_name != '' THEN '(Pending Re-assignment)'
              ELSE simulator_slot
            END,
            reschedule_count = ?,
            rescheduled_at = ?,
            reschedule_history = ?,
            tags = CASE 
              WHEN tags IS NULL OR tags = '' THEN ?
              ELSE tags || ' ' || ?
            END
        WHERE order_number = ? OR (order_number IS NULL AND id = ?)
      `).run(cleanDate, cleanSlot, isDateChanged ? 1 : 0, newCount, nowIso, historyJson, tagNote, tagNote, targetOrderNum, targetOrderNum);
    }
  }

  return { success: true };
}

export function clearBookingReschedule(orderNumber: number, bookingItemId?: number) {
  if (bookingItemId) {
    const row = db.prepare('SELECT tags FROM bookings WHERE id = ?').get(bookingItemId) as any;
    let cleanTags = (row?.tags || '').replace(/\[Rescheduled[^\]]*\]/gi, '').trim();
    db.prepare(`
      UPDATE bookings 
      SET reschedule_count = 0,
          rescheduled_at = NULL,
          reschedule_history = NULL,
          tags = ?
      WHERE id = ?
    `).run(cleanTags, bookingItemId);
  } else {
    const rows = db.prepare('SELECT id, tags FROM bookings WHERE order_number = ? OR (order_number IS NULL AND id = ?)').all(orderNumber, orderNumber) as any[];
    for (const r of rows) {
      const cleanTags = (r.tags || '').replace(/\[Rescheduled[^\]]*\]/gi, '').trim();
      db.prepare(`
        UPDATE bookings 
        SET reschedule_count = 0,
            rescheduled_at = NULL,
            reschedule_history = NULL,
            tags = ?
        WHERE id = ?
      `).run(cleanTags, r.id);
    }
  }
  return { success: true };
}

export interface TicketRow {
  id: number;
  name: string;
  price: number;
  capacity: number;
  active: number;
  has_simulator_perk?: number;
  perk_duration_mins?: number;
  perk_title?: string | null;
  perk_badge?: string | null;
  perk_description?: string | null;
  allowed_simulators?: string | null;
  description?: string | null;
  benefits?: string | null;
  is_addon?: number;
}

export interface AddonRow {
  id: number;
  name: string;
  price: number;
  tagline?: string | null;
  description?: string | null;
  benefits?: string | null;
  image?: string | null;
  ticket_id?: number | null;
  active: number;
  sort_order: number;
  created_at: string;
}

export interface CouponRow {
  id: number;
  code: string;
  discount_type: 'percentage' | 'flat';
  value: number;
  max_uses: number | null;
  used_count: number;
  expiry_date: string | null;
  is_band_coupon?: number;
  band_category?: string;
  band_color?: string;
  location?: 'warehouse' | 'reception';
  redeemed_booking_id?: number | null;
  redeemed_by?: string | null;
  redeemed_at?: string | null;
  created_at: string;
}

export function getTickets(): TicketRow[] {
  return db.prepare('SELECT * FROM tickets').all() as TicketRow[];
}

export function getAddons(activeOnly: boolean = false): AddonRow[] {
  if (activeOnly) {
    return db.prepare('SELECT * FROM addons WHERE active = 1 ORDER BY sort_order ASC, id ASC').all() as AddonRow[];
  }
  return db.prepare('SELECT * FROM addons ORDER BY sort_order ASC, id ASC').all() as AddonRow[];
}

export function getAddonById(id: number): AddonRow | undefined {
  return db.prepare('SELECT * FROM addons WHERE id = ?').get(id) as AddonRow | undefined;
}

export function createAddon(data: {
  name: string;
  price: number;
  tagline?: string;
  description?: string;
  benefits?: string;
  image?: string;
  sort_order?: number;
}): AddonRow {
  // Create linked ticket record so cart and orders work seamlessly
  const ticketInfo = db.prepare(`
    INSERT INTO tickets (name, price, capacity, active, is_addon, description, benefits)
    VALUES (?, ?, 999, 1, 1, ?, ?)
  `).run(data.name.trim(), data.price, data.tagline || data.description || '', data.benefits || '');

  const ticketId = Number(ticketInfo.lastInsertRowid);

  const info = db.prepare(`
    INSERT INTO addons (name, price, tagline, description, benefits, image, ticket_id, active, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
  `).run(
    data.name.trim(),
    data.price,
    data.tagline || '',
    data.description || '',
    data.benefits || '',
    data.image || '',
    ticketId,
    data.sort_order || 0
  );

  return getAddonById(Number(info.lastInsertRowid))!;
}

export function updateAddon(
  id: number,
  data: {
    name?: string;
    price?: number;
    tagline?: string;
    description?: string;
    benefits?: string;
    image?: string;
    active?: number;
    sort_order?: number;
  }
): void {
  const current = getAddonById(id);
  if (!current) return;

  const newName = data.name !== undefined ? data.name.trim() : current.name;
  const newPrice = data.price !== undefined ? data.price : current.price;
  const newTagline = data.tagline !== undefined ? data.tagline : current.tagline;
  const newDesc = data.description !== undefined ? data.description : current.description;
  const newBenefits = data.benefits !== undefined ? data.benefits : current.benefits;
  const newImage = data.image !== undefined ? data.image : current.image;
  const newActive = data.active !== undefined ? data.active : current.active;
  const newSort = data.sort_order !== undefined ? data.sort_order : current.sort_order;

  db.prepare(`
    UPDATE addons
    SET name = ?, price = ?, tagline = ?, description = ?, benefits = ?, image = ?, active = ?, sort_order = ?
    WHERE id = ?
  `).run(newName, newPrice, newTagline, newDesc, newBenefits, newImage, newActive, newSort, id);

  if (current.ticket_id) {
    db.prepare(`
      UPDATE tickets
      SET name = ?, price = ?, active = ?, description = ?, benefits = ?
      WHERE id = ?
    `).run(newName, newPrice, newActive, newTagline || newDesc || '', newBenefits || '', current.ticket_id);
  }
}

export function toggleAddonStatus(id: number, active: boolean): void {
  const current = getAddonById(id);
  if (!current) return;
  const activeVal = active ? 1 : 0;
  db.prepare('UPDATE addons SET active = ? WHERE id = ?').run(activeVal, id);
  if (current.ticket_id) {
    db.prepare('UPDATE tickets SET active = ? WHERE id = ?').run(activeVal, current.ticket_id);
  }
}

export function deleteAddon(id: number): void {
  const current = getAddonById(id);
  if (!current) return;
  db.prepare('DELETE FROM addons WHERE id = ?').run(id);
  if (current.ticket_id) {
    db.prepare('UPDATE tickets SET active = 0 WHERE id = ?').run(current.ticket_id);
  }
}

export function getBookedQuantities(date: string, timeSlot: string): { ticket_id: number, total_booked: number }[] {
  const dateVariants = normalizeBookingDateVariants(date);
  const placeholders = dateVariants.map(() => '?').join(', ');
  const booked = db.prepare(`
    SELECT ticket_id, SUM(quantity) as total_booked 
    FROM bookings 
    WHERE booking_date IN (${placeholders}) AND time_slot = ?
      AND LOWER(COALESCE(fulfillment_status, '')) NOT IN ('canceled', 'cancelled')
      AND LOWER(COALESCE(payment_status, '')) NOT IN ('refunded', 'canceled', 'cancelled')
    GROUP BY ticket_id
  `).all(...dateVariants, timeSlot) as { ticket_id: number, total_booked: number }[];

  const bookedMap = new Map<number, number>();
  for (const b of booked) {
    bookedMap.set(b.ticket_id, (bookedMap.get(b.ticket_id) || 0) + Number(b.total_booked || 0));
  }

  // Also include active online checkout holds (< 15 minutes old)
  try {
    const activeHolds = db.prepare(`
      SELECT items_json FROM online_checkout_holds
      WHERE datetime(created_at) >= datetime('now', '-15 minutes')
    `).all() as { items_json: string }[];

    for (const hold of activeHolds) {
      if (!hold.items_json) continue;
      try {
        const items = JSON.parse(hold.items_json);
        if (Array.isArray(items)) {
          for (const item of items) {
            const itemDate = item.date || item.booking_date;
            const itemSlot = item.timeSlot || item.time_slot || item.time;
            const ticketId = item.ticketId || item.ticket_id;
            if (matchesBookingDate(itemDate, date) && itemSlot === timeSlot && ticketId) {
              const qty = Number(item.quantity) || 1;
              bookedMap.set(Number(ticketId), (bookedMap.get(Number(ticketId)) || 0) + qty);
            }
          }
        }
      } catch (parseErr) {
        // ignore JSON parse error
      }
    }
  } catch (err) {
    // ignore if table not created yet
  }

  const result: { ticket_id: number, total_booked: number }[] = [];
  for (const [ticket_id, total_booked] of bookedMap.entries()) {
    result.push({ ticket_id, total_booked });
  }
  return result;
}

/**
 * Evaluates candidate unfulfilled bookings and marks them as "No Show"
 * if at least 30 minutes have elapsed since the slot start time (or past dates).
 */
export function checkAndMarkNoShowBookings(): { markedCount: number; updatedOrderIds: number[] } {
  try {
    const candidates = db.prepare(`
      SELECT 
        b.id, b.order_number, b.booking_date, b.time_slot, b.fulfillment_status, b.wristband_number,
        s.start_hour
      FROM bookings b
      LEFT JOIN time_slots s ON b.time_slot = s.label
      WHERE (b.fulfillment_status IS NULL OR LOWER(b.fulfillment_status) = 'unfulfilled' OR b.fulfillment_status = '')
        AND (b.wristband_number IS NULL OR TRIM(b.wristband_number) = '')
        AND LOWER(COALESCE(b.payment_status, '')) NOT IN ('canceled', 'cancelled', 'refunded')
        AND LOWER(COALESCE(b.fulfillment_status, '')) NOT IN ('canceled', 'cancelled', 'fulfilled', 'attended', 'no show')
    `).all() as Array<{
      id: number;
      order_number: number | null;
      booking_date: string;
      time_slot: string;
      fulfillment_status: string;
      wristband_number: string | null;
      start_hour: number | null;
    }>;

    if (!candidates || candidates.length === 0) {
      return { markedCount: 0, updatedOrderIds: [] };
    }

    const idsToMark: number[] = [];
    const updatedOrderIdsSet = new Set<number>();

    for (const b of candidates) {
      if (isSlotThirtyMinutesPast(b.booking_date, b.time_slot, b.start_hour)) {
        idsToMark.push(b.id);
        updatedOrderIdsSet.add(b.order_number || b.id);
      }
    }

    if (idsToMark.length === 0) {
      return { markedCount: 0, updatedOrderIds: [] };
    }

    const placeholders = idsToMark.map(() => '?').join(',');
    const tagNote = '[Auto No-Show: 30m grace period elapsed without check-in]';
    db.prepare(`
      UPDATE bookings 
      SET fulfillment_status = 'No Show',
          tags = CASE 
            WHEN tags IS NULL OR tags = '' THEN '${tagNote}'
            WHEN tags LIKE '%Auto No-Show%' THEN tags
            ELSE tags || ' ' || '${tagNote}'
          END
      WHERE id IN (${placeholders})
    `).run(...idsToMark);

    return { markedCount: idsToMark.length, updatedOrderIds: Array.from(updatedOrderIdsSet) };
  } catch (err) {
    console.error("[checkAndMarkNoShowBookings Error]:", err);
    return { markedCount: 0, updatedOrderIds: [] };
  }
}

export function getAllBookings() {
  try {
    checkAndMarkNoShowBookings();
  } catch (e) {
    console.error("[getAllBookings Auto No-Show Check]", e);
  }

  return db.prepare(`
    SELECT 
      b.id, b.order_number, b.booking_date, b.time_slot, b.quantity, b.customer_name, b.customer_email, b.customer_phone, b.total_amount, 
      b.payment_status, b.fulfillment_status, b.tags, b.simulator_name, b.simulator_slot, b.applied_coupon, b.created_at, b.payment_ref, b.icici_txn_id, b.wristband_number, b.category_wristband_number,
      COALESCE(b.order_prefix, 'PAYDUE') as order_prefix,
      COALESCE(b.reschedule_count, 0) as reschedule_count, b.rescheduled_at, b.reschedule_history,
      b.advance_notified_at,
      b.organization_name, b.organization_type, b.organization_notes, b.deposit_amount, b.expected_guests, b.special_requests,
      COALESCE(t.name, 'CUSTOM_TICKET') as ticket_name, COALESCE(t.price, 0) as ticket_price, COALESCE(t.is_addon, 0) as is_addon,
      s.color as slot_color, s.color_name as slot_color_name
    FROM bookings b
    LEFT JOIN tickets t ON b.ticket_id = t.id
    LEFT JOIN time_slots s ON b.time_slot = s.label
    ORDER BY b.id DESC
  `).all();
}

export function getBookingById(id: number) {
  try {
    checkAndMarkNoShowBookings();
  } catch (e) {
    console.error("[getBookingById Auto No-Show Check]", e);
  }

  return db.prepare(`
    SELECT 
      b.id, b.order_number, b.booking_date, b.time_slot, b.quantity, b.customer_name, b.customer_email, b.customer_phone, b.total_amount, 
      b.payment_status, b.fulfillment_status, b.tags, b.simulator_name, b.simulator_slot, b.applied_coupon, b.created_at, b.payment_ref, b.icici_txn_id, b.wristband_number, b.category_wristband_number,
      COALESCE(b.order_prefix, 'PAYDUE') as order_prefix,
      COALESCE(b.reschedule_count, 0) as reschedule_count, b.rescheduled_at, b.reschedule_history,
      b.refund_amount, b.refund_ref, b.refund_reason, b.refunded_at,
      b.advance_notified_at,
      b.organization_name, b.organization_type, b.organization_notes, b.deposit_amount, b.expected_guests, b.special_requests,
      b.ticket_id, COALESCE(t.name, 'CUSTOM_TICKET') as ticket_name, COALESCE(t.price, 0) as ticket_price, COALESCE(t.is_addon, 0) as is_addon,
      s.color as slot_color, s.color_name as slot_color_name
    FROM bookings b
    LEFT JOIN tickets t ON b.ticket_id = t.id
    LEFT JOIN time_slots s ON b.time_slot = s.label
    WHERE b.id = ?
  `).get(id) as any;
}

export function getBookingsByOrderNumber(orderNum: number) {
  try {
    checkAndMarkNoShowBookings();
  } catch (e) {
    console.error("[getBookingsByOrderNumber Auto No-Show Check]", e);
  }

  return db.prepare(`
    SELECT 
      b.id, b.order_number, b.booking_date, b.time_slot, b.quantity, b.customer_name, b.customer_email, b.customer_phone, b.total_amount, 
      b.payment_status, b.fulfillment_status, b.tags, b.simulator_name, b.simulator_slot, b.applied_coupon, b.created_at, b.payment_ref, b.icici_txn_id, b.wristband_number, b.category_wristband_number,
      COALESCE(b.order_prefix, 'PAYDUE') as order_prefix,
      COALESCE(b.reschedule_count, 0) as reschedule_count, b.rescheduled_at, b.reschedule_history,
      b.refund_amount, b.refund_ref, b.refund_reason, b.refunded_at,
      b.advance_notified_at,
      b.organization_name, b.organization_type, b.organization_notes, b.deposit_amount, b.expected_guests, b.special_requests,
      b.ticket_id, COALESCE(t.name, 'CUSTOM_TICKET') as ticket_name, COALESCE(t.price, 0) as ticket_price, COALESCE(t.is_addon, 0) as is_addon,
      s.color as slot_color, s.color_name as slot_color_name
    FROM bookings b
    LEFT JOIN tickets t ON b.ticket_id = t.id
    LEFT JOIN time_slots s ON b.time_slot = s.label
    WHERE b.order_number = ? OR (b.order_number IS NULL AND b.id = ?)
    ORDER BY b.id ASC
  `).all(orderNum, orderNum);
}

export function getBookingsByPhone(phoneQuery: string, countryCode?: string) {
  const digits = (phoneQuery || '').replace(/\D/g, '');
  if (!digits) return [];

  const corePhone = digits.length > 10 ? digits.slice(-10) : digits;
  const candidates = db.prepare(`
    SELECT 
      b.id, b.order_number, b.booking_date, b.time_slot, b.quantity, b.customer_name, b.customer_email, b.customer_phone, b.total_amount, b.deposit_amount,
      b.payment_status, b.fulfillment_status, b.tags, b.simulator_name, b.simulator_slot, b.applied_coupon, b.created_at, b.payment_ref, b.icici_txn_id, b.wristband_number, b.category_wristband_number,
      COALESCE(b.order_prefix, 'PAYDUE') as order_prefix,
      COALESCE(b.reschedule_count, 0) as reschedule_count, b.rescheduled_at, b.reschedule_history,
      b.refund_amount, b.refund_ref, b.refund_reason, b.refunded_at,
      b.ticket_id, COALESCE(t.name, 'CUSTOM_TICKET') as ticket_name, COALESCE(t.price, 0) as ticket_price, COALESCE(t.is_addon, 0) as is_addon,
      s.color as slot_color, s.color_name as slot_color_name
    FROM bookings b
    LEFT JOIN tickets t ON b.ticket_id = t.id
    LEFT JOIN time_slots s ON b.time_slot = s.label
    WHERE REPLACE(REPLACE(REPLACE(REPLACE(b.customer_phone, ' ', ''), '-', ''), '+', ''), '(', '') LIKE '%' || ? || '%'
    ORDER BY b.id ASC
  `).all(corePhone) as any[];

  if (!countryCode) {
    return candidates;
  }

  const cleanCode = countryCode.replace(/\D/g, '');
  const cleanInputPhone = digits.replace(/^0+/, '');
  const fullExpected = cleanCode + cleanInputPhone;

  return candidates.filter((b) => {
    const rawDbPhone = (b.customer_phone || '').trim();
    const dbDigits = rawDbPhone.replace(/\D/g, '').replace(/^0+/, '');
    if (!dbDigits) return false;

    // 1. Exact match with international full number (e.g. "919876543210" === "919876543210")
    if (dbDigits === fullExpected) return true;

    // 2. If stored phone has explicit '+' prefix: it has an explicit country code and must match fullExpected
    if (rawDbPhone.startsWith('+')) {
      return dbDigits === fullExpected;
    }

    // 3. If stored phone starts with cleanCode and length matches fullExpected
    if (cleanCode && dbDigits.startsWith(cleanCode) && dbDigits.length === fullExpected.length) {
      return dbDigits === fullExpected;
    }

    // 4. If stored phone has NO country code prefix at all (just local 10 digits e.g. 9876543210):
    // Only match if the selected country code is India ("91", the local domestic default)
    if (cleanCode === '91' && (dbDigits === cleanInputPhone || dbDigits === corePhone)) {
      return true;
    }

    return false;
  });
}

export function attendPaidBookings(bookingIds: number[]) {
  if (!bookingIds || bookingIds.length === 0) return { changes: 0 };
  const placeholders = bookingIds.map(() => '?').join(',');
  return db.prepare(`
    UPDATE bookings 
    SET fulfillment_status = 'Fulfilled' 
    WHERE (id IN (${placeholders}) OR order_number IN (${placeholders}))
      AND LOWER(payment_status) = 'paid'
  `).run(...bookingIds, ...bookingIds);
}

export function collectAndFulfillBookings(bookingIds: number[], paymentRef: string) {
  if (!bookingIds || bookingIds.length === 0) return { changes: 0 };
  const placeholders = bookingIds.map(() => '?').join(',');
  return db.prepare(`
    UPDATE bookings 
    SET payment_status = 'Paid',
        fulfillment_status = 'Fulfilled',
        deposit_amount = total_amount,
        payment_ref = CASE 
          WHEN payment_ref IS NOT NULL AND payment_ref != '' AND payment_ref != ? THEN payment_ref || ' | ' || ?
          ELSE ?
        END
    WHERE id IN (${placeholders}) OR order_number IN (${placeholders})
  `).run(paymentRef, paymentRef, paymentRef, ...bookingIds, ...bookingIds);
}

export function updateOrderGroupStatus(orderNum: number, paymentStatus?: string, fulfillmentStatus?: string, paymentRef?: string) {
  if (paymentRef !== undefined) {
    db.prepare('UPDATE bookings SET payment_ref = ? WHERE order_number = ? OR (order_number IS NULL AND id = ?)').run(paymentRef, orderNum, orderNum);
  }
  const isMarkingPaid = paymentStatus && paymentStatus.toLowerCase() === 'paid';
  if (paymentStatus && fulfillmentStatus) {
    if (isMarkingPaid) {
      return db.prepare("UPDATE bookings SET payment_status = ?, deposit_amount = total_amount, fulfillment_status = ? WHERE (order_number = ? OR (order_number IS NULL AND id = ?)) AND LOWER(COALESCE(payment_status, '')) != 'refunded'").run(paymentStatus, fulfillmentStatus, orderNum, orderNum);
    }
    return db.prepare('UPDATE bookings SET payment_status = ?, fulfillment_status = ? WHERE order_number = ? OR (order_number IS NULL AND id = ?)').run(paymentStatus, fulfillmentStatus, orderNum, orderNum);
  } else if (paymentStatus) {
    if (isMarkingPaid) {
      return db.prepare("UPDATE bookings SET payment_status = ?, deposit_amount = total_amount WHERE (order_number = ? OR (order_number IS NULL AND id = ?)) AND LOWER(COALESCE(payment_status, '')) != 'refunded'").run(paymentStatus, orderNum, orderNum);
    }
    return db.prepare('UPDATE bookings SET payment_status = ? WHERE order_number = ? OR (order_number IS NULL AND id = ?)').run(paymentStatus, orderNum, orderNum);
  } else if (fulfillmentStatus) {
    return db.prepare('UPDATE bookings SET fulfillment_status = ? WHERE order_number = ? OR (order_number IS NULL AND id = ?)').run(fulfillmentStatus, orderNum, orderNum);
  }
}

export function updateOrderGroupPaymentRef(orderNum: number, paymentRef: string) {
  return db.prepare('UPDATE bookings SET payment_ref = ? WHERE order_number = ? OR (order_number IS NULL AND id = ?)').run(paymentRef, orderNum, orderNum);
}

export function updateOrderGroupTags(orderNum: number, tags: string) {
  return db.prepare('UPDATE bookings SET tags = ? WHERE order_number = ? OR (order_number IS NULL AND id = ?)').run(tags, orderNum, orderNum);
}

export function cancelOrderGroup(orderNum: number) {
  // Cancellation only updates fulfillment_status to 'Canceled'.
  // Payment status (Paid, Unpaid, etc.) remains unchanged.
  return db.prepare(`
    UPDATE bookings 
    SET fulfillment_status = 'Canceled' 
    WHERE order_number = ? OR (order_number IS NULL AND id = ?)
  `).run(orderNum, orderNum);
}

export function refundOrderGroup(
  orderNum: number, 
  refundAmount: number, 
  refundRef: string, 
  refundReason?: string,
  cancelBooking: boolean = true
) {
  const now = new Date().toISOString();
  if (cancelBooking) {
    return db.prepare(`
      UPDATE bookings 
      SET payment_status = 'Refunded',
          fulfillment_status = 'Canceled',
          refund_amount = ?,
          refund_ref = ?,
          refund_reason = ?,
          refunded_at = ?
      WHERE order_number = ? OR (order_number IS NULL AND id = ?)
    `).run(refundAmount, refundRef, refundReason || null, now, orderNum, orderNum);
  } else {
    return db.prepare(`
      UPDATE bookings 
      SET payment_status = 'Refunded',
          refund_amount = ?,
          refund_ref = ?,
          refund_reason = ?,
          refunded_at = ?
      WHERE order_number = ? OR (order_number IS NULL AND id = ?)
    `).run(refundAmount, refundRef, refundReason || null, now, orderNum, orderNum);
  }
}

export function deleteOrderGroup(orderNums: number[]) {
  if (!orderNums || orderNums.length === 0) return { changes: 0 };
  const placeholders = orderNums.map(() => '?').join(',');
  return db.prepare(`DELETE FROM bookings WHERE order_number IN (${placeholders}) OR (order_number IS NULL AND id IN (${placeholders}))`).run(...orderNums, ...orderNums);
}

export function updateBookingStatus(id: number, paymentStatus?: string, fulfillmentStatus?: string) {
  if (paymentStatus && fulfillmentStatus) {
    return db.prepare('UPDATE bookings SET payment_status = ?, fulfillment_status = ? WHERE id = ?').run(paymentStatus, fulfillmentStatus, id);
  } else if (paymentStatus) {
    return db.prepare('UPDATE bookings SET payment_status = ? WHERE id = ?').run(paymentStatus, id);
  } else if (fulfillmentStatus) {
    return db.prepare('UPDATE bookings SET fulfillment_status = ? WHERE id = ?').run(fulfillmentStatus, id);
  }
}

export function updateBookingTags(id: number, tags: string) {
  return db.prepare('UPDATE bookings SET tags = ? WHERE id = ?').run(tags, id);
}

export function updateBookingWristbandNumber(id: number, wristbandNumber: string) {
  const cleanBand = (wristbandNumber || '').trim();
  return db.prepare('UPDATE bookings SET wristband_number = ? WHERE id = ?').run(cleanBand || null, id);
}

export function updateBookingCategoryWristbandNumber(id: number, wristbandNumber: string) {
  const cleanBand = (wristbandNumber || '').trim();
  return db.prepare('UPDATE bookings SET category_wristband_number = ? WHERE id = ?').run(cleanBand || null, id);
}

export function cancelBooking(id: number) {
  // Cancellation only updates fulfillment_status to 'Canceled'.
  // Payment status (Paid, Unpaid, etc.) remains unchanged.
  return db.prepare(`
    UPDATE bookings 
    SET fulfillment_status = 'Canceled' 
    WHERE id = ?
  `).run(id);
}

export function cancelDeskBookings(ids: number[], reason = "Customer Walkout / Not Interested") {
  if (!ids || ids.length === 0) return { changes: 0 };
  const placeholders = ids.map(() => '?').join(',');
  const tagNote = `[Desk Walkout: ${reason}]`;
  
  return db.prepare(`
    UPDATE bookings 
    SET fulfillment_status = 'Canceled',
        tags = CASE 
          WHEN tags IS NULL OR tags = '' THEN '${tagNote}'
          ELSE tags || ' ' || '${tagNote}'
        END
    WHERE id IN (${placeholders})
  `).run(...ids);
}

export function adjustBookingQuantity(bookingId: number, targetQty: number, reason = "Desk Quantity Adjustment") {
  const current = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId) as any;
  if (!current) return null;

  const currentQty = Number(current.quantity) || 1;
  const newQty = Math.max(0, targetQty);

  if (newQty <= 0) {
    cancelDeskBookings([bookingId], reason);
    return { canceled: true, newQuantity: 0, newTotal: 0 };
  }

  // If session was previously canceled and we are adding players back, reactivate fulfillment status
  const isCanceled = (current.fulfillment_status || '').toLowerCase() === 'canceled';
  const newFulfillmentStatus = isCanceled ? 'Unfulfilled' : (current.fulfillment_status || 'Unfulfilled');

  // Recalculate total amount proportionally
  const unitPrice = current.ticket_price || (currentQty > 0 ? (current.total_amount / (currentQty * 1.18)) : (current.total_amount || 0));
  const newTotal = Math.round(unitPrice * newQty * 1.18);
  const tagNote = `[Qty changed from ${currentQty} to ${newQty}: ${reason}]`;

  db.prepare(`
    UPDATE bookings 
    SET quantity = ?,
        total_amount = ?,
        fulfillment_status = ?,
        tags = CASE 
          WHEN tags IS NULL OR tags = '' THEN '${tagNote}'
          ELSE tags || ' ' || '${tagNote}'
        END
    WHERE id = ?
  `).run(newQty, newTotal, newFulfillmentStatus, bookingId);

  return { canceled: false, newQuantity: newQty, newTotal };
}

export function reduceBookingQuantity(bookingId: number, countToReduce: number = 1, reason = "Partial Walkout at Desk") {
  const current = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId) as any;
  if (!current) return null;

  const currentQty = Number(current.quantity) || 1;
  return adjustBookingQuantity(bookingId, currentQty - countToReduce, reason);
}

export interface EliminatedSlotInfo {
  sessionNum?: number;
  participantNum?: number;
  simulatorName: string;
  slotLabel: string;
}

/**
 * Eliminates a specific participant from a booking (e.g. Participant 1 or Participant 2).
 * Adjusts quantity, recalculates price, strips the participant's simulator assignment from simulator_name & simulator_slot,
 * and returns the removed slot info so it can be unreserved in PostgreSQL.
 */
export function eliminateBookingParticipant(
  bookingId: number,
  participantNumberToEliminate: number,
  reason = "Specific Participant Eliminated at Desk"
): {
  canceled: boolean;
  newQuantity: number;
  newTotal: number;
  removedSlotInfo: EliminatedSlotInfo[];
  bookingDate?: string;
  orderNumber?: number;
} | null {
  const current = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId) as any;
  if (!current) return null;

  const currentQty = Number(current.quantity) || 1;
  const newQty = Math.max(0, currentQty - 1);

  // Parse simulator selections if present
  let removedSlotInfo: EliminatedSlotInfo[] = [];
  let updatedSimName = current.simulator_name || null;
  let updatedSimSlot = current.simulator_slot || null;

  if (current.simulator_name && current.simulator_slot) {
    const rawNames = (current.simulator_name as string).split('|').map(s => s.trim()).filter(Boolean);
    const rawSlots = (current.simulator_slot as string).replace(/[()]/g, '').split('•').map(s => s.trim()).filter(Boolean);

    const count = Math.max(rawNames.length, rawSlots.length);
    const keptNames: string[] = [];
    const keptSlots: string[] = [];

    for (let i = 0; i < count; i++) {
      const nSeg = rawNames[i] || '';
      const sSeg = rawSlots[i] || '';

      // Check participant number (e.g. (P1) or (P2) or Participant 1)
      const pMatch = nSeg.match(/\(P(\d+)\)/i) || sSeg.match(/\(P(\d+)/i);
      const sessMatch = nSeg.match(/#(\d+)/) || sSeg.match(/#(\d+)/);

      const parsedPNum = pMatch ? parseInt(pMatch[1], 10) : (i + 1);
      const parsedSessNum = sessMatch ? parseInt(sessMatch[1], 10) : (i + 1);

      // Clean simulator name and slot label
      const cleanSimName = nSeg.replace(/^#\d+(?:\s*\([^)]*\))?:\s*/, '').trim() || 'Simulator';
      const timeMatch = sSeg.match(/(\d{1,2}(?::\d{2})?(?:AM|PM)-\d{1,2}(?::\d{2})?(?:AM|PM))/i);
      const cleanSlotLabel = timeMatch ? timeMatch[1] : sSeg.replace(/^#\d+[^:]*:\s*/, '').trim();

      if (parsedPNum === participantNumberToEliminate) {
        removedSlotInfo.push({
          sessionNum: parsedSessNum,
          participantNum: parsedPNum,
          simulatorName: cleanSimName,
          slotLabel: cleanSlotLabel
        });
      } else {
        keptNames.push(nSeg);
        keptSlots.push(sSeg);
      }
    }

    if (keptNames.length === 0) {
      updatedSimName = null;
      updatedSimSlot = null;
    } else if (keptNames.length === 1) {
      // Clean single entry format
      const singleCleanName = keptNames[0].replace(/^#\d+(?:\s*\([^)]*\))?:\s*/, '').trim();
      const singleTimeMatch = keptSlots[0]?.match(/(\d{1,2}(?::\d{2})?(?:AM|PM)-\d{1,2}(?::\d{2})?(?:AM|PM))/i);
      const singleCleanSlot = singleTimeMatch ? singleTimeMatch[1] : (keptSlots[0] || '').replace(/^#\d+[^:]*:\s*/, '').trim();

      updatedSimName = singleCleanName;
      updatedSimSlot = singleCleanSlot;
    } else {
      updatedSimName = keptNames.join(' | ');
      updatedSimSlot = `(${keptSlots.join(' • ')})`;
    }
  }

  // If new quantity is 0, cancel the session completely
  if (newQty <= 0) {
    cancelDeskBookings([bookingId], reason);
    return {
      canceled: true,
      newQuantity: 0,
      newTotal: 0,
      removedSlotInfo,
      bookingDate: current.date,
      orderNumber: current.order_number
    };
  }

  // Calculate new total amount
  const unitPrice = current.ticket_price || (currentQty > 0 ? (current.total_amount / (currentQty * 1.18)) : (current.total_amount || 0));
  const newTotal = Math.round(unitPrice * newQty * 1.18);
  const tagNote = `[Eliminated P${participantNumberToEliminate} (Qty ${currentQty} -> ${newQty}): ${reason}]`;

  db.prepare(`
    UPDATE bookings 
    SET quantity = ?,
        total_amount = ?,
        simulator_name = ?,
        simulator_slot = ?,
        tags = CASE 
          WHEN tags IS NULL OR tags = '' THEN '${tagNote}'
          ELSE tags || ' ' || '${tagNote}'
        END
    WHERE id = ?
  `).run(newQty, newTotal, updatedSimName, updatedSimSlot, bookingId);

  return {
    canceled: false,
    newQuantity: newQty,
    newTotal,
    removedSlotInfo,
    bookingDate: current.date,
    orderNumber: current.order_number
  };
}

export function deleteBookings(ids: number[]) {
  if (!ids || ids.length === 0) return { changes: 0 };
  const placeholders = ids.map(() => '?').join(',');
  return db.prepare(`DELETE FROM bookings WHERE id IN (${placeholders})`).run(...ids);
}

export interface OnlineCheckoutHoldRow {
  id: number;
  txn_id: string;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  amount: number;
  items_json: string;
  whatsapp_consent: number;
  created_at: string;
}

export function createOnlineCheckoutHold(data: {
  txn_id: string;
  customer_name?: string;
  customer_email?: string;
  customer_phone?: string;
  amount: number;
  items_json: string;
  whatsapp_consent?: number;
}) {
  const stmt = db.prepare(`
    INSERT INTO online_checkout_holds (
      txn_id, customer_name, customer_email, customer_phone, amount, items_json, whatsapp_consent, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `);
  return stmt.run(
    data.txn_id,
    data.customer_name || 'Customer',
    data.customer_email || '',
    data.customer_phone || '',
    data.amount,
    data.items_json,
    data.whatsapp_consent !== undefined ? (data.whatsapp_consent ? 1 : 0) : 1
  );
}

export function getOnlineCheckoutHold(txn_id: string): OnlineCheckoutHoldRow | undefined {
  const active = db.prepare('SELECT * FROM online_checkout_holds WHERE txn_id = ?').get(txn_id) as OnlineCheckoutHoldRow | undefined;
  if (active) return active;
  
  // Check archive table so late callbacks/reconciliations retain complete customer name and cart items
  try {
    const archived = db.prepare('SELECT * FROM online_checkout_holds_archive WHERE txn_id = ? ORDER BY id DESC LIMIT 1').get(txn_id) as OnlineCheckoutHoldRow | undefined;
    if (archived) return archived;
  } catch (_) {}
  return undefined;
}

export function deleteOnlineCheckoutHold(txn_id: string) {
  try {
    // Archive before deleting from active holds so customer name/cart are never permanently lost
    db.prepare(`
      INSERT INTO online_checkout_holds_archive (txn_id, customer_name, customer_email, customer_phone, amount, items_json, whatsapp_consent)
      SELECT txn_id, customer_name, customer_email, customer_phone, amount, items_json, whatsapp_consent
      FROM online_checkout_holds WHERE txn_id = ?
    `).run(txn_id);
  } catch (_) {}
  return db.prepare('DELETE FROM online_checkout_holds WHERE txn_id = ?').run(txn_id);
}

export function logPaymentGatewayAdvice(data: {
  gateway?: string;
  merchant_txn_no?: string;
  gateway_txn_id?: string;
  response_code?: string;
  status: string;
  amount?: number;
  customer_phone?: string;
  customer_email?: string;
  order_code?: string;
  raw_payload?: string;
}) {
  try {
    return db.prepare(`
      INSERT INTO payment_gateway_logs (
        gateway, merchant_txn_no, gateway_txn_id, response_code, status,
        amount, customer_phone, customer_email, order_code, raw_payload, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    `).run(
      data.gateway || 'icici',
      data.merchant_txn_no || null,
      data.gateway_txn_id || null,
      data.response_code || null,
      data.status,
      data.amount !== undefined ? data.amount : null,
      data.customer_phone || null,
      data.customer_email || null,
      data.order_code || null,
      data.raw_payload || null
    );
  } catch (err) {
    console.error('[logPaymentGatewayAdvice Error]', err);
    return null;
  }
}

export interface DeskPaymentLinkRow {
  id: number;
  token: string;
  customer_name: string;
  customer_phone: string;
  country_code: string;
  total_amount: number;
  booking_ids: string; // JSON array of numbers e.g. "[1, 2]"
  status: 'pending' | 'completed' | 'expired' | 'refunded';
  created_at: string;
  paid_at?: string | null;
  payment_ref?: string | null;
}

export function createDeskPaymentLink(data: {
  token: string;
  customer_name: string;
  customer_phone: string;
  country_code?: string;
  total_amount: number;
  booking_ids: number[];
}) {
  const stmt = db.prepare(`
    INSERT INTO desk_payment_links (
      token, customer_name, customer_phone, country_code, total_amount, booking_ids, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'pending', datetime('now'))
  `);
  return stmt.run(
    data.token,
    data.customer_name,
    data.customer_phone,
    data.country_code || '+91',
    data.total_amount,
    JSON.stringify(data.booking_ids)
  );
}

export function getDeskPaymentLinkByToken(token: string): DeskPaymentLinkRow | undefined {
  return db.prepare('SELECT * FROM desk_payment_links WHERE token = ?').get(token) as DeskPaymentLinkRow | undefined;
}

export function getAllDeskPaymentLinks(limit: number = 100): Array<DeskPaymentLinkRow & {
  order_number?: number;
  order_prefix?: string;
  purpose?: string;
  notes?: string;
  actual_payment_status?: string;
}> {
  try {
    const rows = db.prepare(`
      SELECT 
        d.*,
        b.order_number,
        COALESCE(b.order_prefix, 'PAYDUE') as order_prefix,
        COALESCE(b.time_slot, 'Custom Payment') as purpose,
        b.special_requests as notes,
        b.payment_status as actual_payment_status
      FROM desk_payment_links d
      LEFT JOIN bookings b ON b.id = json_extract(d.booking_ids, '$[0]')
      ORDER BY d.id DESC
      LIMIT ?
    `).all(limit) as any[];
    return rows;
  } catch (err) {
    console.error('[getAllDeskPaymentLinks Error]', err);
    return [];
  }
}

export function markDeskPaymentLinkCompleted(token: string, paymentRef: string) {
  return db.prepare(`
    UPDATE desk_payment_links 
    SET status = 'completed', paid_at = datetime('now'), payment_ref = ?
    WHERE token = ?
  `).run(paymentRef, token);
}

export interface CashWalkinSessionRow {
  id: number;
  token: string;
  customer_name?: string | null;
  customer_phone: string;
  country_code: string;
  items_json?: string | null;
  status: 'pending' | 'completed' | 'expired' | 'refunded';
  created_at: string;
  expires_at: string;
  completed_at?: string | null;
  order_number?: number | null;
  remark?: string | null;
}

export function createCashWalkinSession(data: {
  token: string;
  customer_name?: string | null;
  customer_phone: string;
  country_code?: string;
  items_json?: string | null;
  remark?: string | null;
  expires_in_hours?: number;
}) {
  const hours = data.expires_in_hours || 2;
  const stmt = db.prepare(`
    INSERT INTO cash_walkin_sessions (
      token, customer_name, customer_phone, country_code, items_json, remark, status, created_at, expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'pending', datetime('now'), datetime('now', '+${hours} hours'))
  `);
  return stmt.run(
    data.token,
    data.customer_name || null,
    data.customer_phone,
    data.country_code || '+91',
    data.items_json || null,
    data.remark || null
  );
}

export function getCashWalkinSessionByToken(token: string): CashWalkinSessionRow | undefined {
  return db.prepare(`
    SELECT * FROM cash_walkin_sessions 
    WHERE token = ? 
      AND status = 'pending' 
      AND datetime('now') <= datetime(expires_at)
  `).get(token) as CashWalkinSessionRow | undefined;
}

export function markCashWalkinSessionCompleted(token: string, orderNumber: number) {
  return db.prepare(`
    UPDATE cash_walkin_sessions 
    SET status = 'completed', completed_at = datetime('now'), order_number = ?
    WHERE token = ?
  `).run(orderNumber, token);
}

export function markBookingsAdvanceNotified(bookingIds: number[]) {
  if (!bookingIds || bookingIds.length === 0) return;
  const placeholders = bookingIds.map(() => '?').join(',');
  return db.prepare(`
    UPDATE bookings 
    SET advance_notified_at = datetime('now')
    WHERE id IN (${placeholders})
  `).run(...bookingIds);
}

export function markBookingsAdminUpcomingNotified(bookingIds: number[]) {
  if (!bookingIds || bookingIds.length === 0) return;
  const placeholders = bookingIds.map(() => '?').join(',');
  return db.prepare(`
    UPDATE bookings 
    SET admin_upcoming_notified_at = datetime('now')
    WHERE id IN (${placeholders})
  `).run(...bookingIds);
}

export function getUnnotifiedTodayBookings(dateStr: string) {
  return db.prepare(`
    SELECT b.*, t.name as ticket_name, t.price as ticket_price, s.start_hour
    FROM bookings b
    LEFT JOIN tickets t ON b.ticket_id = t.id
    LEFT JOIN time_slots s ON b.time_slot = s.label
    WHERE (b.booking_date = ? OR b.booking_date LIKE ? || '%')
      AND (b.admin_upcoming_notified_at IS NULL OR b.admin_upcoming_notified_at = '')
      AND (b.fulfillment_status IS NULL OR LOWER(b.fulfillment_status) NOT IN ('canceled', 'cancelled'))
      AND (b.payment_status IS NULL OR LOWER(b.payment_status) != 'refunded')
    ORDER BY b.order_number ASC, b.id ASC
  `).all(dateStr, dateStr) as any[];
}

export function getBookingsForSlotRoster(bookingDate: string, timeSlot: string) {
  let targetDate = (bookingDate || '').trim();
  if (!targetDate || targetDate.toLowerCase() === 'today') {
    const { getCurrentIstDetails } = require('./slot-time-utils');
    targetDate = getCurrentIstDetails().todayIstStr;
  }

  const dateVariants = normalizeBookingDateVariants(targetDate);
  const placeholders = dateVariants.map(() => '?').join(',');

  return db.prepare(`
    SELECT 
      b.id, b.order_number, b.booking_date, b.time_slot, b.quantity, b.customer_name, b.customer_email, b.customer_phone, b.total_amount, 
      b.payment_status, b.fulfillment_status, b.tags, b.simulator_name, b.simulator_slot, b.applied_coupon, b.created_at, b.payment_ref, b.icici_txn_id, b.wristband_number, b.category_wristband_number,
      COALESCE(b.order_prefix, 'PAYDUE') as order_prefix,
      COALESCE(t.name, 'CUSTOM_TICKET') as ticket_name, COALESCE(t.price, 0) as ticket_price, COALESCE(t.is_addon, 0) as is_addon,
      s.color as slot_color, s.color_name as slot_color_name, s.start_hour
    FROM bookings b
    LEFT JOIN tickets t ON b.ticket_id = t.id
    LEFT JOIN time_slots s ON b.time_slot = s.label
    WHERE (b.booking_date IN (${placeholders}) OR b.booking_date = ? OR b.booking_date LIKE ? || '%')
      AND (b.time_slot = ? OR b.time_slot LIKE ? || '%')
      AND (b.fulfillment_status IS NULL OR LOWER(b.fulfillment_status) NOT IN ('canceled', 'cancelled'))
      AND (b.payment_status IS NULL OR LOWER(b.payment_status) != 'refunded')
    ORDER BY b.order_number ASC, b.id ASC
  `).all(...dateVariants, targetDate, targetDate, timeSlot, timeSlot) as any[];
}

export async function cleanupExpiredHolds(maxAgeMinutes: number = 15): Promise<number> {
  try {
    const expiredRows = db.prepare(`
      SELECT txn_id FROM online_checkout_holds 
      WHERE datetime(created_at) <= datetime('now', '-' || ? || ' minutes')
    `).all(maxAgeMinutes) as { txn_id: string }[];

    if (!expiredRows || expiredRows.length === 0) return 0;

    for (const r of expiredRows) {
      try {
        await deleteSimulatorSlotLocks(r.txn_id);
      } catch (pgErr) {
        console.error("Cleanup PG lock release error:", pgErr);
      }
      db.prepare('DELETE FROM online_checkout_holds WHERE txn_id = ?').run(r.txn_id);
    }
    return expiredRows.length;
  } catch (err) {
    console.error("Error in cleanupExpiredHolds:", err);
    return 0;
  }
}

// Global timer singleton for Next.js to prevent multi-interval leaks in development
declare global {
  var _rcHoldCleanupInterval: NodeJS.Timeout | undefined;
}

if (typeof setInterval !== 'undefined') {
  if (!global._rcHoldCleanupInterval) {
    global._rcHoldCleanupInterval = setInterval(() => {
      cleanupExpiredHolds().catch(e => console.error("Periodic hold cleanup error:", e));
    }, 60 * 1000);
  }
}

export function getNextOrderNumber(): number {
  const row = db.prepare('SELECT MAX(COALESCE(order_number, id)) as max_num FROM bookings').get() as { max_num: number | null };
  const maxInBookings = (row && row.max_num && row.max_num > 0) ? row.max_num : 0;

  try {
    const seqRow = db.prepare('SELECT last_order_number FROM order_sequence WHERE id = 1').get() as { last_order_number: number } | undefined;
    let nextNum: number;
    if (!seqRow) {
      nextNum = maxInBookings + 1;
      db.prepare('INSERT OR REPLACE INTO order_sequence (id, last_order_number) VALUES (1, ?)').run(nextNum);
    } else {
      nextNum = Math.max(seqRow.last_order_number, maxInBookings) + 1;
      db.prepare('UPDATE order_sequence SET last_order_number = ? WHERE id = 1').run(nextNum);
    }
    return nextNum;
  } catch (seqErr) {
    return maxInBookings + 1;
  }
}

export interface BatchBookingItem {
  ticketId: number;
  date: string;
  timeSlot: string;
  quantity: number;
  itemTotal: number;
  simulatorName?: string;
  simulatorSlot?: string;
}

export function addBatchBooking(
  items: BatchBookingItem[],
  customerName: string,
  customerEmail: string,
  customerPhone: string,
  appliedCoupon?: string | null,
  paymentStatus: string = 'Unpaid'
) {
  if (!items || items.length === 0) return null;
  const createdAt = new Date().toISOString();
  const orderNumber = getNextOrderNumber();
  const cleanCoupon = appliedCoupon ? appliedCoupon.trim().toUpperCase() : null;

  const totalAmount = items.reduce((sum, item) => sum + (Number(item.itemTotal) || 0), 0);
  const effectivePaymentStatus = totalAmount <= 0 ? 'Paid' : paymentStatus;
  const orderPrefix = (effectivePaymentStatus.toLowerCase() === 'paid' || totalAmount <= 0) ? 'PAID' : 'PAYDUE';

  const insertStmt = db.prepare(`
    INSERT INTO bookings (
      order_number, ticket_id, booking_date, time_slot, quantity, 
      customer_name, customer_email, customer_phone, total_amount, 
      payment_status, fulfillment_status, simulator_name, simulator_slot, applied_coupon, order_prefix, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Unfulfilled', ?, ?, ?, ?, ?)
  `);

  const insertedIds: number[] = [];

  const runTransaction = db.transaction(() => {
    for (const item of items) {
      const info = insertStmt.run(
        orderNumber,
        item.ticketId,
        item.date,
        item.timeSlot,
        item.quantity,
        customerName,
        customerEmail,
        customerPhone,
        item.itemTotal,
        effectivePaymentStatus,
        item.simulatorName || null,
        item.simulatorSlot || null,
        cleanCoupon,
        orderPrefix,
        createdAt
      );
      insertedIds.push(Number(info.lastInsertRowid));
    }
  });

  runTransaction();

  return {
    orderNumber,
    primaryId: insertedIds[0] || orderNumber,
    insertedIds,
    orderPrefix,
    paymentStatus: effectivePaymentStatus,
    createdAt
  };
}

export interface CreateOrganisationBookingParams {
  organizationType: string;
  organizationName: string;
  contactName: string;
  contactEmail?: string;
  contactPhone: string;
  expectedGuests?: number;
  eventDate: string;
  timeSlots: string[];
  blockPublicSlots?: boolean;
  organizationNotes?: string;
  specialRequests?: string[];
  tags?: string;
  simulatorBlocking?: {
    blockSimulators?: boolean;
    blockAllSimulators?: boolean;
    selectedSimulators?: string[];
  };
}

export function createOrganisationBooking(params: CreateOrganisationBookingParams) {
  const {
    organizationType,
    organizationName,
    contactName,
    contactEmail = "",
    contactPhone,
    expectedGuests = 0,
    eventDate,
    timeSlots = [],
    blockPublicSlots = true,
    organizationNotes,
    specialRequests = [],
    tags = '',
    // simulatorBlocking is intentionally destructured but handled in the async server action layer
    // (after createOrganisationBooking returns), not here in the sync SQLite layer
  } = params;

  if (!timeSlots || timeSlots.length === 0) return null;

  const createdAt = new Date().toISOString();
  const orderNumber = getNextOrderNumber();

  // Use dedicated ORGANISATION_RESERVATION ticket for foreign key integrity
  let orgTicket = db.prepare("SELECT id FROM tickets WHERE UPPER(name) = 'ORGANISATION_RESERVATION'").get() as { id: number } | undefined;
  if (!orgTicket) {
    try {
      const ins = db.prepare(`
        INSERT INTO tickets (name, price, capacity, active, has_simulator_perk, is_addon, description)
        VALUES ('ORGANISATION_RESERVATION', 0, 999, 0, 0, 0, 'Dedicated Arena Reservation for Schools, Parties & Groups')
      `).run();
      orgTicket = { id: Number(ins.lastInsertRowid) };
    } catch (_) {
      const defaultTicket = db.prepare('SELECT id FROM tickets ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined;
      orgTicket = { id: defaultTicket?.id || 1 };
    }
  }
  const ticketId = orgTicket.id;

  // Clean customer display name
  const displayName = contactName ? `${organizationName.trim()} (${contactName.trim()})` : organizationName.trim();

  // Standardize organization tags
  const cleanTypeTag = (organizationType || 'ORGANISATION').toUpperCase().replace(/[\s/]+/g, '_');
  const orgTag = `ORGANISATION,RESERVATION,${cleanTypeTag}`;
  const finalTags = tags ? `${orgTag},${tags}` : orgTag;

  const specialRequestsStr = Array.isArray(specialRequests) ? specialRequests.join(', ') : (specialRequests || '');

  const insertStmt = db.prepare(`
    INSERT INTO bookings (
      order_number, ticket_id, booking_date, time_slot, quantity, 
      customer_name, customer_email, customer_phone, total_amount, 
      payment_status, fulfillment_status, tags,
      organization_name, organization_type, organization_notes,
      deposit_amount, expected_guests, special_requests, order_prefix, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'Reserved', 'Unfulfilled', ?, ?, ?, ?, 0, ?, ?, 'PAYDUE', ?)
  `);

  const insertedIds: number[] = [];

  const runTx = db.transaction(() => {
    for (const slot of timeSlots) {
      const info = insertStmt.run(
        orderNumber,
        ticketId,
        eventDate,
        slot,
        1, // 1 reservation per slot (expected_guests stored separately in expected_guests column)
        displayName,
        contactEmail,
        contactPhone,
        finalTags,
        organizationName.trim(),
        organizationType,
        organizationNotes || null,
        expectedGuests,
        specialRequestsStr,
        createdAt
      );
      insertedIds.push(Number(info.lastInsertRowid));

      // Block public booking for this slot if requested
      if (blockPublicSlots !== false) {
        try {
          const variants = normalizeBookingDateVariants(eventDate);
          for (const dv of variants) {
            blockSlotOrDate(dv, slot, `Organisation Reservation: ${organizationName.trim()}`);
          }
        } catch (blockErr) {
          console.warn("[Organisation Reservation] Could not block slot:", blockErr);
        }
      }
    }
  });

  runTx();

  return {
    orderNumber,
    primaryId: insertedIds[0] || orderNumber,
    insertedIds,
    createdAt
  };
}

export function addBooking(
  ticketId: number, 
  date: string, 
  timeSlot: string, 
  quantity: number, 
  customerName: string, 
  customerEmail: string, 
  customerPhone: string, 
  totalAmount: number,
  simulatorName?: string,
  simulatorSlot?: string,
  explicitOrderNumber?: number
) {
  const createdAt = new Date().toISOString();
  const orderNumber = explicitOrderNumber || getNextOrderNumber();
  const effectivePaymentStatus = totalAmount <= 0 ? 'Paid' : 'Unpaid';
  const orderPrefix = totalAmount <= 0 ? 'PAID' : 'PAYDUE';
  const info = db.prepare(`
    INSERT INTO bookings (
      order_number, ticket_id, booking_date, time_slot, quantity, 
      customer_name, customer_email, customer_phone, total_amount, 
      payment_status, fulfillment_status, simulator_name, simulator_slot, order_prefix, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Unfulfilled', ?, ?, ?, ?)
  `).run(orderNumber, ticketId, date, timeSlot, quantity, customerName, customerEmail, customerPhone, totalAmount, effectivePaymentStatus, simulatorName || null, simulatorSlot || null, orderPrefix, createdAt);

  return { id: Number(info.lastInsertRowid), orderNumber, orderPrefix, paymentStatus: effectivePaymentStatus, createdAt };
}

export function updateTicketStatus(id: number, active: boolean) {
  return db.prepare('UPDATE tickets SET active = ? WHERE id = ?').run(active ? 1 : 0, id);
}

export function updateTicket(
  id: number, 
  price: number, 
  capacity: number,
  hasSimulatorPerk = false,
  perkDurationMins = 30,
  perkTitle = "",
  description = "",
  benefits = "",
  perkBadge = "",
  perkDescription = "",
  allowedSimulators: string | null = null
) {
  return db.prepare(`
    UPDATE tickets 
    SET price = ?, capacity = ?, has_simulator_perk = ?, perk_duration_mins = ?, perk_title = ?, description = ?, benefits = ?, perk_badge = ?, perk_description = ?, allowed_simulators = ?
    WHERE id = ?
  `).run(
    price, 
    capacity, 
    hasSimulatorPerk ? 1 : 0, 
    perkDurationMins, 
    perkTitle.trim() || null, 
    description.trim() || null, 
    benefits.trim() || null, 
    perkBadge.trim() || null,
    perkDescription.trim() || null,
    allowedSimulators && allowedSimulators.trim() ? allowedSimulators.trim() : null,
    id
  );
}

export function createTicket(
  name: string, 
  price: number, 
  capacity: number,
  hasSimulatorPerk = false,
  perkDurationMins = 30,
  perkTitle = "",
  description = "",
  benefits = "",
  perkBadge = "",
  perkDescription = "",
  allowedSimulators: string | null = null
) {
  const formattedName = name.trim().toUpperCase().replace(/\s+/g, '_');
  return db.prepare(`
    INSERT INTO tickets (name, price, capacity, active, has_simulator_perk, perk_duration_mins, perk_title, description, benefits, perk_badge, perk_description, allowed_simulators) 
    VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    formattedName, 
    price, 
    capacity, 
    hasSimulatorPerk ? 1 : 0, 
    perkDurationMins, 
    perkTitle.trim() || null, 
    description.trim() || null, 
    benefits.trim() || null,
    perkBadge.trim() || null,
    perkDescription.trim() || null,
    allowedSimulators && allowedSimulators.trim() ? allowedSimulators.trim() : null
  );
}

export function deleteTicket(id: number) {
  // If there are existing bookings associated with this ticket, either remove them or disable foreign key cascade safely
  return db.prepare('DELETE FROM tickets WHERE id = ?').run(id);
}

export function syncOfficialTicketPricing() {
  db.prepare(`UPDATE tickets SET price = 300 WHERE UPPER(name) = 'VISITOR'`).run();
  db.prepare(`UPDATE tickets SET price = 1000 WHERE UPPER(name) = 'PARTICIPANT'`).run();
  db.prepare(`UPDATE tickets SET price = 500 WHERE UPPER(name) IN ('VIP_VISITOR', 'VIP VISITOR')`).run();
  db.prepare(`
    UPDATE tickets 
    SET price = 2000, 
        has_simulator_perk = 1, 
        perk_duration_mins = 60, 
        perk_title = '60-Min Havoc Sim Podium Session' 
    WHERE UPPER(name) IN ('VIP_PARTICIPANT', 'VIP PARTICIPANT')
  `).run();
  db.prepare(`
    UPDATE tickets 
    SET price = 500, active = 1 
    WHERE (UPPER(name) LIKE '%EXCAVATOR%' OR UPPER(name) LIKE '%DUMPER%')
  `).run();
  db.prepare(`
    UPDATE addons 
    SET price = 500, active = 1 
    WHERE UPPER(name) LIKE '%EXCAVATOR%' OR UPPER(name) LIKE '%DUMPER%'
  `).run();
  db.prepare(`
    UPDATE tickets 
    SET active = 0 
    WHERE UPPER(name) = 'VVIP'
  `).run();
  return getTickets();
}

// Coupon Database Methods
export function getCoupons(): CouponRow[] {
  return db.prepare('SELECT * FROM coupons ORDER BY id DESC').all() as CouponRow[];
}

export function createCoupon(
  code: string, 
  discountType: 'percentage' | 'flat', 
  value: number, 
  maxUses: number | null, 
  expiryDate: string | null,
  isBandCoupon: boolean = false,
  bandCategory: string = 'VIP',
  bandColor: string | null = null
) {
  return db.prepare(`
    INSERT INTO coupons (code, discount_type, value, max_uses, expiry_date, is_band_coupon, band_category, band_color)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    code.toUpperCase().trim(), 
    discountType, 
    value, 
    maxUses, 
    expiryDate || null, 
    isBandCoupon ? 1 : 0, 
    bandCategory || 'VIP', 
    bandColor || null
  );
}

export function bulkCreateCoupons(coupons: { 
  code: string; 
  discountType: 'percentage' | 'flat'; 
  value: number; 
  maxUses: number | null;
  expiryDate?: string | null;
  isBandCoupon?: boolean;
  bandCategory?: string;
  bandColor?: string;
}[]) {
  const insert = db.prepare(`
    INSERT OR IGNORE INTO coupons (code, discount_type, value, max_uses, expiry_date, is_band_coupon, band_category, band_color)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const transaction = db.transaction((list: typeof coupons) => {
    let created = 0;
    for (const c of list) {
      const result = insert.run(
        c.code.toUpperCase().trim(), 
        c.discountType, 
        c.value, 
        c.maxUses,
        c.expiryDate || null,
        c.isBandCoupon ? 1 : 0,
        c.bandCategory || 'VIP',
        c.bandColor || null
      );
      if (result.changes > 0) created++;
    }
    return created;
  });
  return transaction(coupons);
}

export function deleteCoupon(id: number) {
  return db.prepare('DELETE FROM coupons WHERE id = ?').run(id);
}

export function deleteAllCoupons() {
  return db.prepare('DELETE FROM coupons').run();
}

export function deleteMultipleCoupons(ids: number[]) {
  if (ids.length === 0) return { changes: 0 };
  const placeholders = ids.map(() => '?').join(',');
  return db.prepare(`DELETE FROM coupons WHERE id IN (${placeholders})`).run(...ids);
}

export function getCouponByCode(code: string): CouponRow | undefined {
  return db.prepare('SELECT * FROM coupons WHERE code = ?').get(code.toUpperCase().trim()) as CouponRow | undefined;
}

export function incrementCouponUsage(code: string, context?: { customerName?: string; bookingId?: number }) {
  const now = new Date().toISOString();
  return db.prepare(`
    UPDATE coupons 
    SET used_count = used_count + 1,
        redeemed_booking_id = COALESCE(?, redeemed_booking_id),
        redeemed_by = COALESCE(?, redeemed_by),
        redeemed_at = COALESCE(?, redeemed_at)
    WHERE code = ?
  `).run(context?.bookingId || null, context?.customerName || null, now, code.toUpperCase().trim());
}

export function bulkUpdateCouponsExpiry(ids: number[], expiryDate: string | null) {
  if (ids.length === 0) return { changes: 0 };
  const placeholders = ids.map(() => '?').join(',');
  return db.prepare(`UPDATE coupons SET expiry_date = ? WHERE id IN (${placeholders})`).run(expiryDate || null, ...ids);
}

export function bulkUpdateAllCouponsExpiry(expiryDate: string | null) {
  return db.prepare(`UPDATE coupons SET expiry_date = ?`).run(expiryDate || null);
}

export function bulkConvertToBandCoupons(
  ids: number[], 
  isBandCoupon: boolean = true, 
  bandCategory: string = 'VIP', 
  bandColor: string | null = '#FFD700'
) {
  if (ids.length === 0) return { changes: 0 };
  const placeholders = ids.map(() => '?').join(',');
  return db.prepare(`
    UPDATE coupons 
    SET is_band_coupon = ?, 
        band_category = ?, 
        band_color = ? 
    WHERE id IN (${placeholders})
  `).run(isBandCoupon ? 1 : 0, bandCategory, bandColor, ...ids);
}

export function convertCouponToBandCoupon(
  id: number, 
  isBandCoupon: boolean = true, 
  bandCategory: string = 'VIP', 
  bandColor: string | null = '#FFD700'
) {
  return db.prepare(`
    UPDATE coupons 
    SET is_band_coupon = ?, 
        band_category = ?, 
        band_color = ? 
    WHERE id = ?
  `).run(isBandCoupon ? 1 : 0, bandCategory, bandColor, id);
}

export interface CouponBandInventoryItem {
  id: number;
  code: string;
  discount_type: 'percentage' | 'flat';
  value: number;
  max_uses: number | null;
  used_count: number;
  expiry_date: string | null;
  is_band_coupon: number;
  band_category: string;
  band_color: string;
  location: 'warehouse' | 'reception';
  redeemed_booking_id?: number | null;
  redeemed_by?: string | null;
  redeemed_at?: string | null;
  created_at: string;
  booking_customer?: string | null;
  booking_date?: string | null;
}

export interface CouponBandBreakdown {
  band_category: string;
  band_color: string;
  discount_type: 'percentage' | 'flat';
  value: number;
  total: number;
  warehouse: number;
  reception: number;
  redeemed: number;
  expired: number;
  sampleCodes: string[];
}

export interface CouponBandSummary {
  total: number;
  warehouse: number;
  reception: number;
  redeemed: number;
  expired: number;
  distinctOffers: number;
}

export function getCouponBandInventory(): {
  summary: CouponBandSummary;
  breakdown: CouponBandBreakdown[];
  items: CouponBandInventoryItem[];
} {
  initDB();
  const todayStr = new Date().toISOString().split('T')[0];

  const rows = db.prepare(`
    SELECT 
      c.*,
      b.id as b_booking_id,
      b.customer_name as b_customer_name,
      b.created_at as b_booking_date
    FROM coupons c
    LEFT JOIN bookings b ON UPPER(TRIM(b.applied_coupon)) = UPPER(TRIM(c.code))
    WHERE c.is_band_coupon = 1
    ORDER BY c.code ASC, c.id ASC
  `).all() as any[];

  const itemMap = new Map<number, CouponBandInventoryItem>();
  for (const r of rows) {
    if (!itemMap.has(r.id)) {
      itemMap.set(r.id, {
        id: r.id,
        code: r.code,
        discount_type: r.discount_type,
        value: r.value,
        max_uses: r.max_uses,
        used_count: r.used_count || 0,
        expiry_date: r.expiry_date,
        is_band_coupon: 1,
        band_category: r.band_category || 'VIP',
        band_color: r.band_color || '#FFD700',
        location: (r.location === 'reception' ? 'reception' : 'warehouse'),
        redeemed_booking_id: r.redeemed_booking_id || r.b_booking_id || null,
        redeemed_by: r.redeemed_by || r.b_customer_name || null,
        redeemed_at: r.redeemed_at || r.b_booking_date || null,
        created_at: r.created_at,
        booking_customer: r.b_customer_name || r.redeemed_by || null,
        booking_date: r.b_booking_date || r.redeemed_at || null,
      });
    }
  }

  const items = Array.from(itemMap.values());

  let total = 0;
  let warehouse = 0;
  let reception = 0;
  let redeemed = 0;
  let expired = 0;

  const breakdownMap = new Map<string, CouponBandBreakdown>();

  for (const item of items) {
    total++;
    const isRedeemed = item.used_count > 0 || (item.max_uses !== null && item.used_count >= item.max_uses);
    const isExpired = !isRedeemed && Boolean(item.expiry_date && item.expiry_date < todayStr);
    const isReception = !isRedeemed && !isExpired && item.location === 'reception';
    const isWarehouse = !isRedeemed && !isExpired && item.location !== 'reception';

    if (isRedeemed) redeemed++;
    else if (isExpired) expired++;
    else if (isReception) reception++;
    else warehouse++;

    const key = `${(item.band_category || 'VIP').toUpperCase()}___${(item.band_color || '#FFD700').toUpperCase()}___${item.value}`;
    if (!breakdownMap.has(key)) {
      breakdownMap.set(key, {
        band_category: item.band_category || 'VIP',
        band_color: item.band_color || '#FFD700',
        discount_type: item.discount_type,
        value: item.value,
        total: 0,
        warehouse: 0,
        reception: 0,
        redeemed: 0,
        expired: 0,
        sampleCodes: []
      });
    }

    const b = breakdownMap.get(key)!;
    b.total++;
    if (isRedeemed) b.redeemed++;
    else if (isExpired) b.expired++;
    else if (isReception) b.reception++;
    else b.warehouse++;

    if (b.sampleCodes.length < 5) {
      b.sampleCodes.push(item.code);
    }
  }

  const breakdown = Array.from(breakdownMap.values()).sort((a, b) => b.total - a.total);

  return {
    summary: {
      total,
      warehouse,
      reception,
      redeemed,
      expired,
      distinctOffers: breakdown.length
    },
    breakdown,
    items
  };
}

export function updateCouponBandsLocation(
  couponIdsOrCodes: { ids?: number[]; codes?: string[] },
  location: 'warehouse' | 'reception'
): { changes: number } {
  initDB();
  if (couponIdsOrCodes.ids && couponIdsOrCodes.ids.length > 0) {
    const placeholders = couponIdsOrCodes.ids.map(() => '?').join(',');
    const stmt = db.prepare(`UPDATE coupons SET location = ? WHERE id IN (${placeholders})`);
    const res = stmt.run(location, ...couponIdsOrCodes.ids);
    return { changes: res.changes };
  } else if (couponIdsOrCodes.codes && couponIdsOrCodes.codes.length > 0) {
    const placeholders = couponIdsOrCodes.codes.map(() => '?').join(',');
    const cleanCodes = couponIdsOrCodes.codes.map(c => c.trim().toUpperCase());
    const stmt = db.prepare(`UPDATE coupons SET location = ? WHERE UPPER(code) IN (${placeholders})`);
    const res = stmt.run(location, ...cleanCodes);
    return { changes: res.changes };
  }
  return { changes: 0 };
}

export function handoverCouponBandsByOffer(params: {
  band_category: string;
  band_color?: string;
  amount: number;
  targetLocation: 'reception' | 'warehouse';
}): { changes: number; movedCodes: string[] } {
  initDB();
  const { band_category, band_color, amount, targetLocation } = params;
  const cleanAmount = Math.max(0, Math.floor(amount));
  if (cleanAmount <= 0) return { changes: 0, movedCodes: [] };

  const fromLocation = targetLocation === 'reception' ? 'warehouse' : 'reception';
  const todayStr = new Date().toISOString().split('T')[0];

  const whereParts = [
    "is_band_coupon = 1",
    "used_count = 0",
    "(expiry_date IS NULL OR expiry_date >= ?)",
    "COALESCE(location, 'warehouse') = ?"
  ];
  const queryParams: any[] = [todayStr, fromLocation];

  if (band_category) {
    whereParts.push("LOWER(band_category) = ?");
    queryParams.push(band_category.trim().toLowerCase());
  }
  if (band_color) {
    whereParts.push("UPPER(band_color) = ?");
    queryParams.push(band_color.trim().toUpperCase());
  }

  const eligible = db.prepare(`
    SELECT id, code FROM coupons
    WHERE ${whereParts.join(" AND ")}
    ORDER BY code ASC, id ASC
    LIMIT ?
  `).all(...queryParams, cleanAmount) as { id: number; code: string }[];

  if (eligible.length === 0) return { changes: 0, movedCodes: [] };

  const ids = eligible.map(e => e.id);
  const placeholders = ids.map(() => '?').join(',');
  const updateRes = db.prepare(`UPDATE coupons SET location = ? WHERE id IN (${placeholders})`).run(targetLocation, ...ids);

  return {
    changes: updateRes.changes,
    movedCodes: eligible.map(e => e.code)
  };
}

export interface AdminUser {
  id: number;
  username: string;
  password_hash: string;
  name: string;
  role: string;
  permissions?: string;
  must_change_password?: number;
  created_at: string;
}

export function getAllAdminUsers(): Omit<AdminUser, 'password_hash'>[] {
  return db.prepare('SELECT id, username, name, role, permissions, must_change_password, created_at FROM admin_users ORDER BY id ASC').all() as Omit<AdminUser, 'password_hash'>[];
}

export function getAdminUserById(id: number): AdminUser | undefined {
  return db.prepare('SELECT * FROM admin_users WHERE id = ?').get(id) as AdminUser | undefined;
}

export function getAdminUserByUsername(username: string): AdminUser | undefined {
  const clean = username.trim().toLowerCase();
  return db.prepare('SELECT * FROM admin_users WHERE LOWER(username) = ?').get(clean) as AdminUser | undefined;
}

export function createAdminStaffUser(username: string, passwordHash: string, name: string, role: string, permissions: string, mustChangePassword = 1) {
  return db.prepare(`
    INSERT INTO admin_users (username, password_hash, name, role, permissions, must_change_password)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(username.trim().toLowerCase(), passwordHash, name.trim(), role, permissions, mustChangePassword);
}

export function updateStaffRoleAndPerms(id: number, role: string, permissions: string) {
  return db.prepare(`
    UPDATE admin_users 
    SET role = ?, permissions = ? 
    WHERE id = ?
  `).run(role, permissions, id);
}

export function resetStaffUserPassword(id: number, passwordHash: string, mustChangePassword = 1) {
  return db.prepare(`
    UPDATE admin_users 
    SET password_hash = ?, must_change_password = ? 
    WHERE id = ?
  `).run(passwordHash, mustChangePassword, id);
}

export function deleteStaffUser(id: number) {
  return db.prepare('DELETE FROM admin_users WHERE id = ?').run(id);
}

export function updateAdminPassword(username: string, passwordHash: string) {
  return db.prepare('UPDATE admin_users SET password_hash = ?, must_change_password = 0 WHERE username = ?').run(passwordHash, username.trim());
}

// VIP Perks (Simulator options for VIP Participant pass)
export interface VipPerkRow {
  id: number;
  name: string;
  category: string;
  tagline: string;
  image: string;
  active: number;
  sort_order: number;
  created_at?: string;
}

export function getVipPerks(activeOnly = false): VipPerkRow[] {
  if (activeOnly) {
    return db.prepare('SELECT * FROM vip_perks WHERE active = 1 ORDER BY sort_order ASC, id ASC').all() as VipPerkRow[];
  }
  return db.prepare('SELECT * FROM vip_perks ORDER BY sort_order ASC, id ASC').all() as VipPerkRow[];
}

export function createVipPerk(name: string, category: string, tagline: string, image: string, sortOrder = 0) {
  return db.prepare(`
    INSERT INTO vip_perks (name, category, tagline, image, active, sort_order)
    VALUES (?, ?, ?, ?, 1, ?)
  `).run(name.trim(), category.trim(), tagline.trim(), image.trim(), sortOrder);
}

export function updateVipPerk(id: number, name: string, category: string, tagline: string, image: string, sortOrder = 0) {
  return db.prepare(`
    UPDATE vip_perks 
    SET name = ?, category = ?, tagline = ?, image = ?, sort_order = ?
    WHERE id = ?
  `).run(name.trim(), category.trim(), tagline.trim(), image.trim(), sortOrder, id);
}

export function toggleVipPerkStatus(id: number, active: boolean) {
  return db.prepare('UPDATE vip_perks SET active = ? WHERE id = ?').run(active ? 1 : 0, id);
}

export function deleteVipPerk(id: number) {
  return db.prepare('DELETE FROM vip_perks WHERE id = ?').run(id);
}

export function syncSimPodiumSimulators(sims: Array<{ name: string; category: string; tagline: string; image: string }>) {
  const existing = db.prepare('SELECT id, name FROM vip_perks').all() as { id: number; name: string }[];
  const existingNames = new Set(existing.map(e => e.name.trim().toLowerCase()));

  const insert = db.prepare(`
    INSERT INTO vip_perks (name, category, tagline, image, active, sort_order)
    VALUES (?, ?, ?, ?, 1, ?)
  `);

  let order = existing.length + 1;
  for (const sim of sims) {
    if (!existingNames.has(sim.name.trim().toLowerCase())) {
      insert.run(sim.name.trim(), sim.category.trim(), sim.tagline.trim(), sim.image.trim(), order++);
    }
  }
}

// Blocked Slots & Dates Management
export interface BlockedSlotRow {
  id: number;
  booking_date: string;
  time_slot: string;
  ticket_id?: number | null;
  ticket_name?: string | null;
  reason?: string | null;
  created_at?: string;
}

export function cleanupExpiredBlockedSlots(): number {
  try {
    const all = db.prepare("SELECT id, booking_date FROM blocked_slots WHERE booking_date != 'ALL'").all() as { id: number; booking_date: string }[];
    const expiredIds: number[] = [];
    for (const row of all) {
      if (isBookingDatePast(row.booking_date)) {
        expiredIds.push(row.id);
      }
    }
    if (expiredIds.length > 0) {
      const placeholders = expiredIds.map(() => '?').join(', ');
      db.prepare(`DELETE FROM blocked_slots WHERE id IN (${placeholders})`).run(...expiredIds);
      console.log(`[Blocked Slots Cleanup] Purged ${expiredIds.length} expired past blocked slot records.`);
    }
    return expiredIds.length;
  } catch (err) {
    console.error("[Blocked Slots Cleanup Error]", err);
    return 0;
  }
}

export function getBlockedSlots(includePast = false): BlockedSlotRow[] {
  // Purge any expired records from the database
  cleanupExpiredBlockedSlots();

  const rows = db.prepare(`
    SELECT b.*, t.name as ticket_name 
    FROM blocked_slots b
    LEFT JOIN tickets t ON b.ticket_id = t.id
    ORDER BY b.id DESC
  `).all() as BlockedSlotRow[];

  if (includePast) {
    return rows;
  }
  return rows.filter(r => !isBookingDatePast(r.booking_date));
}

export function getBlockedSlotsForDate(date: string): BlockedSlotRow[] {
  const variants = normalizeBookingDateVariants(date);
  const placeholders = variants.map(() => '?').join(', ');
  return db.prepare(`
    SELECT b.*, t.name as ticket_name 
    FROM blocked_slots b
    LEFT JOIN tickets t ON b.ticket_id = t.id
    WHERE b.booking_date IN (${placeholders}) OR b.booking_date = 'ALL'
  `).all(...variants) as BlockedSlotRow[];
}

export function isDateOrSlotBlocked(date: string, timeSlot?: string, ticketId?: number): boolean {
  const variants = normalizeBookingDateVariants(date);
  const placeholders = variants.map(() => '?').join(', ');
  if (timeSlot) {
    const res = db.prepare(`
      SELECT COUNT(*) as count FROM blocked_slots
      WHERE (booking_date IN (${placeholders}) OR booking_date = 'ALL')
        AND (time_slot = ? OR time_slot = 'ALL_DAY')
        AND (ticket_id IS NULL OR ? IS NULL OR ticket_id = ?)
    `).get(...variants, timeSlot.trim(), ticketId || null, ticketId || null) as { count: number };
    return res.count > 0;
  } else {
    // Check if entire date is blocked
    const res = db.prepare(`
      SELECT COUNT(*) as count FROM blocked_slots
      WHERE (booking_date IN (${placeholders}) OR booking_date = 'ALL')
        AND time_slot = 'ALL_DAY'
        AND (ticket_id IS NULL OR ? IS NULL OR ticket_id = ?)
    `).get(...variants, ticketId || null, ticketId || null) as { count: number };
    return res.count > 0;
  }
}

export interface DistrictWaitingBookingRow {
  id: number;
  message_id?: string | null;
  booking_code: string;
  customer_name: string;
  customer_email?: string | null;
  customer_phone?: string | null;
  event_date: string;
  time_slot: string;
  total_amount: number;
  items_json: string;
  reason?: string | null;
  status: 'pending' | 'approved' | 'dismissed';
  order_number?: number | null;
  created_at: string;
}

export function checkIfDistrictSlotClosed(
  eventDate: string,
  timeSlot: string,
  ticketIds: number[] = []
): { closed: boolean; reason: string } {
  // 1. Check Monday closure setting
  const mondayOpen = getSiteSetting('monday_open', '0') === '1';
  if (!mondayOpen && eventDate) {
    const parsed = new Date(`${eventDate}T12:00:00`);
    if (!isNaN(parsed.getTime()) && parsed.getDay() === 1) {
      return { closed: true, reason: 'Bookings closed on Monday' };
    }
  }

  // 2. Check global ALL_DAY or slot block
  if (isDateOrSlotBlocked(eventDate, timeSlot)) {
    const rows = getBlockedSlotsForDate(eventDate);
    const hit = rows.find(
      (r) =>
        (r.time_slot === 'ALL_DAY' || r.time_slot === timeSlot.trim()) &&
        !r.ticket_id
    );
    const detail = hit?.reason ? `: ${hit.reason}` : '';
    return {
      closed: true,
      reason: hit?.time_slot === 'ALL_DAY'
        ? `Date blocked (${eventDate})${detail}`
        : `Slot ${timeSlot} blocked${detail}`,
    };
  }

  // 3. Check ticket-specific block
  for (const tid of ticketIds) {
    if (isDateOrSlotBlocked(eventDate, timeSlot, tid)) {
      const rows = getBlockedSlotsForDate(eventDate);
      const hit = rows.find(
        (r) =>
          (r.time_slot === 'ALL_DAY' || r.time_slot === timeSlot.trim()) &&
          r.ticket_id === tid
      );
      const detail = hit?.reason ? `: ${hit.reason}` : '';
      return {
        closed: true,
        reason: `Pass blocked for ${eventDate} (${timeSlot})${detail}`,
      };
    }
  }

  return { closed: false, reason: '' };
}

export function createDistrictWaitingBooking(data: {
  messageId?: string | null;
  bookingCode: string;
  customerName: string;
  customerEmail?: string | null;
  customerPhone?: string | null;
  eventDate: string;
  timeSlot: string;
  totalAmount: number;
  itemsJson: string;
  reason?: string | null;
}) {
  return db.prepare(`
    INSERT INTO district_waiting_bookings (
      message_id, booking_code, customer_name, customer_email, customer_phone,
      event_date, time_slot, total_amount, items_json, reason, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
  `).run(
    data.messageId || null,
    data.bookingCode,
    data.customerName,
    data.customerEmail || null,
    data.customerPhone || null,
    data.eventDate,
    data.timeSlot,
    data.totalAmount,
    data.itemsJson,
    data.reason || null,
    new Date().toISOString()
  );
}

export function getDistrictWaitingBookings(status?: 'pending' | 'approved' | 'dismissed'): DistrictWaitingBookingRow[] {
  if (status) {
    return db
      .prepare('SELECT * FROM district_waiting_bookings WHERE status = ? ORDER BY id DESC')
      .all(status) as DistrictWaitingBookingRow[];
  }
  return db
    .prepare('SELECT * FROM district_waiting_bookings ORDER BY id DESC')
    .all() as DistrictWaitingBookingRow[];
}

export function getDistrictWaitingBookingById(id: number): DistrictWaitingBookingRow | undefined {
  return db
    .prepare('SELECT * FROM district_waiting_bookings WHERE id = ?')
    .get(id) as DistrictWaitingBookingRow | undefined;
}

export function updateDistrictWaitingBookingStatus(
  id: number,
  status: 'pending' | 'approved' | 'dismissed',
  orderNumber?: number | null
) {
  return db
    .prepare('UPDATE district_waiting_bookings SET status = ?, order_number = COALESCE(?, order_number) WHERE id = ?')
    .run(status, orderNumber ?? null, id);
}

// Auto-convert any legacy pending district_waiting_bookings rows into real bookings tagged [WAITING LIST]
try {
  const pendingLegacy = db
    .prepare("SELECT * FROM district_waiting_bookings WHERE status = 'pending'")
    .all() as DistrictWaitingBookingRow[];
  for (const w of pendingLegacy) {
    const existingByCode = db
      .prepare('SELECT id FROM bookings WHERE payment_ref LIKE ? LIMIT 1')
      .get(`%${w.booking_code}%`);
    if (existingByCode) {
      updateDistrictWaitingBookingStatus(w.id, 'approved');
      continue;
    }
    const items = JSON.parse(w.items_json || '[]') as any[];
    if (items.length === 0) continue;
    const created = addBatchBooking(
      items.map((it) => ({
        ticketId: Number(it.ticketId),
        date: w.event_date,
        timeSlot: 'Waiting List (Unassigned)',
        quantity: Math.max(1, Number(it.quantity) || 1),
        itemTotal: Number(it.itemTotal) || 0,
      })),
      w.customer_name,
      w.customer_email || '',
      w.customer_phone || '',
      null,
      'Paid'
    );
    if (created) {
      updateOrderGroupStatus(created.orderNumber, 'Paid', undefined, `DISTRICT ZOMATO: ${w.booking_code}`);
      const tagStr = `[District Zomato] [WAITING LIST] [Original District Slot: ${w.event_date} ${w.time_slot}]${w.reason ? ` [Closed: ${w.reason}]` : ''}`;
      updateOrderGroupTags(created.orderNumber, tagStr);
      updateDistrictWaitingBookingStatus(w.id, 'approved', created.orderNumber);
    }
  }
  // Ensure existing [WAITING LIST] orders still sitting on their original blocked slot are marked Unassigned
  const waitingRows = db
    .prepare("SELECT id, time_slot, tags FROM bookings WHERE tags LIKE '%[WAITING LIST]%' AND time_slot != 'Waiting List (Unassigned)'")
    .all() as { id: number; time_slot: string; tags: string }[];
  for (const row of waitingRows) {
    const m = String(row.tags || '').match(/\[Original District Slot:\s*([^\]]+)\]/i);
    if (m && row.time_slot && m[1].toUpperCase().includes(row.time_slot.trim().toUpperCase())) {
      db.prepare("UPDATE bookings SET time_slot = 'Waiting List (Unassigned)' WHERE id = ?").run(row.id);
    }
  }
} catch {}

export function blockSlotOrDate(bookingDate: string, timeSlot: string, reason?: string, ticketId?: number | null) {
  // If ticketId is specified, check for existing entry with same date, slot, and ticketId
  const tid = ticketId && ticketId > 0 ? ticketId : null;
  const existing = tid
    ? db.prepare('SELECT id FROM blocked_slots WHERE booking_date = ? AND time_slot = ? AND ticket_id = ?').get(bookingDate.trim(), timeSlot.trim(), tid) as { id: number } | undefined
    : db.prepare('SELECT id FROM blocked_slots WHERE booking_date = ? AND time_slot = ? AND ticket_id IS NULL').get(bookingDate.trim(), timeSlot.trim()) as { id: number } | undefined;

  if (existing) {
    return db.prepare('UPDATE blocked_slots SET reason = ? WHERE id = ?').run(reason?.trim() || null, existing.id);
  }

  return db.prepare(`
    INSERT INTO blocked_slots (booking_date, time_slot, reason, ticket_id)
    VALUES (?, ?, ?, ?)
  `).run(bookingDate.trim(), timeSlot.trim(), reason?.trim() || null, tid);
}

export function unblockSlot(id: number) {
  const row = db.prepare('SELECT booking_date, time_slot, ticket_id FROM blocked_slots WHERE id = ?').get(id) as { booking_date: string; time_slot: string; ticket_id: number | null } | undefined;
  if (row && row.booking_date !== 'ALL') {
    const variants = normalizeBookingDateVariants(row.booking_date);
    const placeholders = variants.map(() => '?').join(', ');
    if (row.ticket_id) {
      return db.prepare(`DELETE FROM blocked_slots WHERE booking_date IN (${placeholders}) AND time_slot = ? AND ticket_id = ?`).run(...variants, row.time_slot, row.ticket_id);
    }
    return db.prepare(`DELETE FROM blocked_slots WHERE booking_date IN (${placeholders}) AND time_slot = ? AND ticket_id IS NULL`).run(...variants, row.time_slot);
  }
  return db.prepare('DELETE FROM blocked_slots WHERE id = ?').run(id);
}

export function unblockSpecificSlot(bookingDate: string, timeSlot: string, ticketId?: number | null) {
  const tid = ticketId && ticketId > 0 ? ticketId : null;
  if (tid) {
    return db.prepare(`
      DELETE FROM blocked_slots 
      WHERE booking_date = ? AND time_slot = ? AND ticket_id = ?
    `).run(bookingDate.trim(), timeSlot.trim(), tid);
  }
  return db.prepare(`
    DELETE FROM blocked_slots 
    WHERE booking_date = ? AND time_slot = ? AND ticket_id IS NULL
  `).run(bookingDate.trim(), timeSlot.trim());
}

// Time Slots Database Methods
export interface TimeSlotRow {
  id: number;
  label: string;
  start_hour: number;
  end_hour: number;
  active: number;
  sort_order: number;
  color?: string | null;
  color_name?: string | null;
  remark?: string | null;
  created_at?: string;
}

export function getTimeSlots(activeOnly = false): TimeSlotRow[] {
  if (activeOnly) {
    return db.prepare('SELECT * FROM time_slots WHERE active = 1 ORDER BY sort_order ASC, start_hour ASC').all() as TimeSlotRow[];
  }
  return db.prepare('SELECT * FROM time_slots ORDER BY sort_order ASC, start_hour ASC').all() as TimeSlotRow[];
}

export function createTimeSlot(label: string, startHour: number, endHour: number, sortOrder = 0, color?: string, colorName?: string, remark?: string) {
  return db.prepare(`
    INSERT INTO time_slots (label, start_hour, end_hour, active, sort_order, color, color_name, remark)
    VALUES (?, ?, ?, 1, ?, ?, ?, ?)
  `).run(label.trim(), startHour, endHour, sortOrder, color?.trim() || null, colorName?.trim() || null, remark?.trim() || null);
}

export function updateTimeSlot(id: number, label: string, startHour: number, endHour: number, sortOrder = 0, color?: string, colorName?: string, remark?: string) {
  return db.prepare(`
    UPDATE time_slots 
    SET label = ?, start_hour = ?, end_hour = ?, sort_order = ?, color = ?, color_name = ?, remark = ?
    WHERE id = ?
  `).run(label.trim(), startHour, endHour, sortOrder, color?.trim() || null, colorName?.trim() || null, remark?.trim() || null, id);
}

export function getTimeSlotByLabel(label: string): TimeSlotRow | undefined {
  return db.prepare('SELECT * FROM time_slots WHERE label = ?').get(label.trim()) as TimeSlotRow | undefined;
}

export function toggleTimeSlotStatus(id: number, active: boolean) {
  return db.prepare('UPDATE time_slots SET active = ? WHERE id = ?').run(active ? 1 : 0, id);
}

export function deleteTimeSlot(id: number) {
  return db.prepare('DELETE FROM time_slots WHERE id = ?').run(id);
}

// Site Settings Methods
export function getSiteSetting(key: string, defaultValue = ""): string {
  try {
    const row = db.prepare('SELECT value FROM site_settings WHERE key = ?').get(key) as { value: string } | undefined;
    return row ? row.value : defaultValue;
  } catch (e) {
    return defaultValue;
  }
}

export function setSiteSetting(key: string, value: string, description?: string) {
  return db.prepare(`
    INSERT INTO site_settings (key, value, description)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, description = COALESCE(excluded.description, site_settings.description)
  `).run(key, value, description || null);
}

// Universal Sub-Category Bands Database Methods
export interface SubcategoryBandRow {
  id: number;
  category_name: string;
  color_hex: string;
  color_name: string;
  remark?: string | null;
  active: number;
  created_at?: string;
  updated_at?: string;
}

export function getSubcategoryBandsDB(activeOnly = false): SubcategoryBandRow[] {
  initDB();
  if (activeOnly) {
    return db.prepare('SELECT * FROM subcategory_bands WHERE active = 1 ORDER BY id ASC').all() as SubcategoryBandRow[];
  }
  return db.prepare('SELECT * FROM subcategory_bands ORDER BY id ASC').all() as SubcategoryBandRow[];
}

export function createSubcategoryBandDB(categoryName: string, colorHex: string, colorName: string, remark?: string) {
  initDB();
  return db.prepare(`
    INSERT INTO subcategory_bands (category_name, color_hex, color_name, remark, active)
    VALUES (?, ?, ?, ?, 1)
  `).run(categoryName.trim(), colorHex.trim().toUpperCase(), colorName.trim(), remark?.trim() || null);
}

export function updateSubcategoryBandDB(id: number, categoryName: string, colorHex: string, colorName: string, remark?: string) {
  initDB();
  return db.prepare(`
    UPDATE subcategory_bands 
    SET category_name = ?, color_hex = ?, color_name = ?, remark = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(categoryName.trim(), colorHex.trim().toUpperCase(), colorName.trim(), remark?.trim() || null, id);
}

export function toggleSubcategoryBandStatusDB(id: number, active: boolean) {
  initDB();
  return db.prepare('UPDATE subcategory_bands SET active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(active ? 1 : 0, id);
}

export function deleteSubcategoryBandDB(id: number) {
  initDB();
  return db.prepare('DELETE FROM subcategory_bands WHERE id = ?').run(id);
}

// -------------------------------------------------------------
// Quickbill POS / Billing Integration Types & DB Operations
// -------------------------------------------------------------

export interface QuickbillSyncState {
  id: number;
  last_synced_id: number;
  last_synced_at: string;
  total_synced_count: number;
}

export interface QuickbillLineItem {
  id: number;
  ticket_id: number;
  name: string;
  booking_date: string;
  time_slot: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  taxable_amount: number;
  gst_amount: number;
  is_addon: boolean;
  simulator_name: string | null;
  simulator_slot: string | null;
  wristband_number: string | null;
}

export interface QuickbillOrder {
  order_id: number;
  order_number: string;
  order_prefix: string;
  created_at: string;
  booking_date: string;
  time_slot: string;
  customer: {
    name: string;
    phone: string;
    email: string;
  };
  payment: {
    method: "ONLINE" | "PAY_AT_DESK";
    status: string;
    reference: string | null;
    gateway_txn_id: string | null;
  };
  fulfillment_status: string;
  financials: {
    grand_total: number;
    taxable_amount: number;
    total_gst: number;
    gst_rate: "18%";
    cgst_rate: "9%";
    cgst_amount: number;
    sgst_rate: "9%";
    sgst_amount: number;
    igst_rate: "0%";
    igst_amount: number;
  };
  items: QuickbillLineItem[];
  items_summary: string;
  total_quantity: number;
}

export interface QuickbillSalesFilter {
  limit?: number;
  sinceId?: number;
  sinceTime?: string;
  status?: string;
  includeCancelled?: boolean;
}

export function getQuickbillSyncState(): QuickbillSyncState {
  initDB();
  const row = db.prepare('SELECT * FROM quickbill_sync_state WHERE id = 1').get() as any;
  if (!row) {
    try {
      db.prepare('INSERT OR IGNORE INTO quickbill_sync_state (id, last_synced_id, total_synced_count) VALUES (1, 0, 0)').run();
    } catch (_) {}
    return { id: 1, last_synced_id: 0, last_synced_at: new Date().toISOString(), total_synced_count: 0 };
  }
  return {
    id: row.id,
    last_synced_id: Number(row.last_synced_id || 0),
    last_synced_at: row.last_synced_at || new Date().toISOString(),
    total_synced_count: Number(row.total_synced_count || 0)
  };
}

export function updateQuickbillSyncState(lastSyncedId: number, newlySyncedCount: number): QuickbillSyncState {
  initDB();
  db.prepare(`
    UPDATE quickbill_sync_state
    SET last_synced_id = ?,
        last_synced_at = CURRENT_TIMESTAMP,
        total_synced_count = total_synced_count + ?
    WHERE id = 1
  `).run(lastSyncedId, Math.max(0, newlySyncedCount));
  return getQuickbillSyncState();
}

export function resetQuickbillSyncCursor(): QuickbillSyncState {
  initDB();
  db.prepare(`
    UPDATE quickbill_sync_state
    SET last_synced_id = 0,
        last_synced_at = CURRENT_TIMESTAMP
    WHERE id = 1
  `).run();
  return getQuickbillSyncState();
}

/**
 * Standardize single order object with 18% inclusive GST breakdown
 */
export function formatQuickbillOrderObject(orderId: number, rows: any[]): QuickbillOrder {
  const first = rows[0] || {};
  const orderPrefix = String(first.order_prefix || 'PAYDUE').toUpperCase();
  const paymentStatus = String(first.payment_status || 'Unpaid');

  // Standardize payment method to either "PAY_AT_DESK" or "ONLINE"
  const isOnline = 
    orderPrefix === 'PAID' || 
    ['paid_gateway', 'paid_online', 'online'].includes(paymentStatus.toLowerCase()) || 
    Boolean(first.icici_txn_id);
  const paymentMethod: "PAY_AT_DESK" | "ONLINE" = isOnline ? "ONLINE" : "PAY_AT_DESK";

  // Calculate order totals & 18% inclusive GST
  const grandTotal = rows.reduce((sum, r) => sum + (Number(r.total_amount) || 0), 0);
  const taxableAmount = Number((grandTotal / 1.18).toFixed(2));
  const totalGst = Number((grandTotal - taxableAmount).toFixed(2));
  const cgstAmount = Number((totalGst / 2).toFixed(2));
  const sgstAmount = Number((totalGst - cgstAmount).toFixed(2));

  // Build itemized list
  const items: QuickbillLineItem[] = rows.map(r => {
    const itemTotal = Number(r.total_amount) || 0;
    const itemTaxable = Number((itemTotal / 1.18).toFixed(2));
    const itemGst = Number((itemTotal - itemTaxable).toFixed(2));
    const qty = Number(r.quantity) || 1;
    const unitPrice = Number(r.ticket_price) || (qty > 0 ? Number((itemTotal / qty).toFixed(2)) : itemTotal);

    return {
      id: Number(r.id),
      ticket_id: Number(r.ticket_id),
      name: String(r.ticket_name || 'Activity Pass'),
      booking_date: String(r.booking_date || ''),
      time_slot: String(r.time_slot || ''),
      quantity: qty,
      unit_price: unitPrice,
      total_price: itemTotal,
      taxable_amount: itemTaxable,
      gst_amount: itemGst,
      is_addon: Boolean(r.is_addon),
      simulator_name: r.simulator_name || null,
      simulator_slot: r.simulator_slot || null,
      wristband_number: r.wristband_number || r.category_wristband_number || null
    };
  });

  const totalQuantity = items.reduce((sum, i) => sum + i.quantity, 0);
  const itemsSummary = items.map(i => `${i.quantity}x ${i.name}`).join(', ');

  return {
    order_id: orderId,
    order_number: formatOrderNumber(orderId, orderPrefix, paymentStatus),
    order_prefix: orderPrefix,
    created_at: first.created_at || new Date().toISOString(),
    booking_date: first.booking_date || '',
    time_slot: first.time_slot || '',
    customer: {
      name: first.customer_name || 'Walk-In Customer',
      phone: first.customer_phone || '',
      email: first.customer_email || ''
    },
    payment: {
      method: paymentMethod,
      status: paymentStatus.toUpperCase(),
      reference: first.payment_ref || null,
      gateway_txn_id: first.icici_txn_id || null
    },
    fulfillment_status: String(first.fulfillment_status || 'Unfulfilled').toUpperCase(),
    financials: {
      grand_total: grandTotal,
      taxable_amount: taxableAmount,
      total_gst: totalGst,
      gst_rate: "18%",
      cgst_rate: "9%",
      cgst_amount: cgstAmount,
      sgst_rate: "9%",
      sgst_amount: sgstAmount,
      igst_rate: "0%",
      igst_amount: 0
    },
    items,
    items_summary: itemsSummary,
    total_quantity: totalQuantity
  };
}

/**
 * Generate formatted ASCII text for ESC/POS thermal receipt printers
 */
export function generateThermalReceiptText(order: QuickbillOrder): string {
  const line = "========================================";
  const dash = "----------------------------------------";
  const center = (text: string) => {
    const pad = Math.max(0, Math.floor((40 - text.length) / 2));
    return " ".repeat(pad) + text;
  };
  const padRight = (str: string, len: number) => (str + " ".repeat(len)).slice(0, len);
  const padLeft = (str: string, len: number) => (" ".repeat(len) + str).slice(-len);

  let formattedDate = order.created_at;
  try {
    const d = new Date(order.created_at);
    if (!isNaN(d.getTime())) {
      formattedDate = d.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
    }
  } catch (_) {}

  const lines = [
    line,
    center("HAVOC RC FUN ZONE"),
    center("RC Rock Crawling & Drift Arena"),
    center("Bengaluru, Karnataka, India"),
    center("GSTIN: 29ABCDE1234F1Z5"),
    center("Phone: +91 8618796251"),
    line,
    `Receipt #: ${order.order_number}`,
    `Date     : ${formattedDate}`,
    `Customer : ${order.customer.name}`,
    `Phone    : ${order.customer.phone || 'N/A'}`,
    `Slot     : ${order.booking_date} (${order.time_slot})`,
    `Payment  : ${order.payment.method === 'ONLINE' ? 'ONLINE (Gateway)' : 'PAY AT DESK (Cash)'} [${order.payment.status}]`,
    dash,
    padRight("Item", 20) + padLeft("Qty", 5) + padLeft("Rate", 7) + padLeft("Total", 8),
    dash
  ];

  for (const item of order.items) {
    const nameTrunc = item.name.length > 20 ? item.name.slice(0, 19) + "." : item.name;
    lines.push(
      padRight(nameTrunc, 20) + 
      padLeft(String(item.quantity), 5) + 
      padLeft(String(item.unit_price), 7) + 
      padLeft(String(item.total_price), 8)
    );
  }

  lines.push(dash);
  lines.push(padRight("Taxable Subtotal:", 26) + padLeft(`Rs. ${order.financials.taxable_amount.toFixed(2)}`, 14));
  lines.push(padRight("CGST (9%):", 26) + padLeft(`Rs. ${order.financials.cgst_amount.toFixed(2)}`, 14));
  lines.push(padRight("SGST (9%):", 26) + padLeft(`Rs. ${order.financials.sgst_amount.toFixed(2)}`, 14));
  lines.push(padRight("Total GST (18%):", 26) + padLeft(`Rs. ${order.financials.total_gst.toFixed(2)}`, 14));
  lines.push(dash);
  lines.push(padRight("GRAND TOTAL:", 24) + padLeft(`Rs. ${order.financials.grand_total.toFixed(2)}`, 16));
  lines.push(line);
  lines.push(center("Thank You for Racing with Havoc!"));
  lines.push(center("www.havocrcfunzone.in"));
  lines.push(line);

  return lines.join("\n");
}

/**
 * Fetch incremental batch of sales orders for Quickbill POS pull model
 */
export function fetchQuickbillSalesOrders(filter: QuickbillSalesFilter = {}) {
  initDB();
  const limit = Math.max(1, Math.min(200, Number(filter.limit) || 50));
  const sinceId = Number(filter.sinceId) || 0;
  const sinceTime = filter.sinceTime?.trim() || null;
  const statusFilter = filter.status?.trim() || 'Confirmed';
  const includeCancelled = Boolean(filter.includeCancelled);

  // Query limit + 1 distinct order IDs to determine hasMore accurately
  const queryLimit = limit + 1;

  const whereClauses: string[] = ['COALESCE(b.order_number, b.id) > ?'];
  const params: any[] = [sinceId];

  if (sinceTime) {
    whereClauses.push('b.created_at >= ?');
    params.push(sinceTime);
  }

  if (!includeCancelled) {
    whereClauses.push("LOWER(COALESCE(b.fulfillment_status, '')) NOT IN ('canceled', 'cancelled')");
    whereClauses.push("LOWER(COALESCE(b.payment_status, '')) NOT IN ('canceled', 'cancelled', 'refunded')");
  }

  if (statusFilter && statusFilter.toLowerCase() !== 'all') {
    if (statusFilter.toLowerCase() === 'confirmed') {
      // Confirmed: already filtered by non-cancelled check
    } else {
      whereClauses.push("(LOWER(b.payment_status) = ? OR LOWER(b.fulfillment_status) = ?)");
      params.push(statusFilter.toLowerCase(), statusFilter.toLowerCase());
    }
  }

  params.push(queryLimit);

  const distinctOrderRows = db.prepare(`
    SELECT DISTINCT COALESCE(b.order_number, b.id) AS order_id
    FROM bookings b
    WHERE ${whereClauses.join(' AND ')}
    ORDER BY order_id ASC
    LIMIT ?
  `).all(...params) as { order_id: number }[];

  const hasMore = distinctOrderRows.length > limit;
  const targetOrderRows = distinctOrderRows.slice(0, limit);
  const targetOrderIds = targetOrderRows.map(r => r.order_id);

  if (targetOrderIds.length === 0) {
    return {
      orders: [],
      hasMore: false,
      lastOrderId: null
    };
  }

  // Fetch all line items for target orders
  const placeholders = targetOrderIds.map(() => '?').join(',');
  const itemsRows = db.prepare(`
    SELECT 
      b.id,
      COALESCE(b.order_number, b.id) as order_id,
      b.order_number,
      b.booking_date,
      b.time_slot,
      b.quantity,
      b.customer_name,
      b.customer_email,
      b.customer_phone,
      b.total_amount,
      b.payment_status,
      b.fulfillment_status,
      b.tags,
      b.simulator_name,
      b.simulator_slot,
      b.applied_coupon,
      b.created_at,
      b.payment_ref,
      b.icici_txn_id,
      b.wristband_number,
      b.category_wristband_number,
      COALESCE(b.order_prefix, 'PAYDUE') as order_prefix,
      b.ticket_id,
      COALESCE(t.name, 'Activity Pass') as ticket_name,
      COALESCE(t.price, 0) as ticket_price,
      COALESCE(t.is_addon, 0) as is_addon
    FROM bookings b
    LEFT JOIN tickets t ON b.ticket_id = t.id
    WHERE COALESCE(b.order_number, b.id) IN (${placeholders})
    ORDER BY order_id ASC, b.id ASC
  `).all(...targetOrderIds) as any[];

  // Group items by order_id
  const orderMap = new Map<number, any[]>();
  for (const row of itemsRows) {
    const oId = Number(row.order_id);
    if (!orderMap.has(oId)) orderMap.set(oId, []);
    orderMap.get(oId)!.push(row);
  }

  const formattedOrders: QuickbillOrder[] = targetOrderIds.map(oId => {
    const rows = orderMap.get(oId) || [];
    return formatQuickbillOrderObject(oId, rows);
  });

  const lastOrderId = formattedOrders.length > 0 
    ? formattedOrders[formattedOrders.length - 1].order_id 
    : null;

  return {
    orders: formattedOrders,
    hasMore,
    lastOrderId
  };
}

/**
 * Fetch detailed single receipt object ready for Quickbill thermal printing & invoicing
 */
export function fetchQuickbillReceipt(orderIdQuery: number | string) {
  initDB();
  const num = Number(orderIdQuery);
  let rows: any[] = [];
  if (!isNaN(num) && num > 0) {
    rows = db.prepare(`
      SELECT 
        b.id,
        COALESCE(b.order_number, b.id) as order_id,
        b.order_number,
        b.booking_date,
        b.time_slot,
        b.quantity,
        b.customer_name,
        b.customer_email,
        b.customer_phone,
        b.total_amount,
        b.payment_status,
        b.fulfillment_status,
        b.tags,
        b.simulator_name,
        b.simulator_slot,
        b.applied_coupon,
        b.created_at,
        b.payment_ref,
        b.icici_txn_id,
        b.wristband_number,
        b.category_wristband_number,
        COALESCE(b.order_prefix, 'PAYDUE') as order_prefix,
        b.ticket_id,
        COALESCE(t.name, 'Activity Pass') as ticket_name,
        COALESCE(t.price, 0) as ticket_price,
        COALESCE(t.is_addon, 0) as is_addon
      FROM bookings b
      LEFT JOIN tickets t ON b.ticket_id = t.id
      WHERE b.order_number = ? OR (b.order_number IS NULL AND b.id = ?) OR b.id = ?
      ORDER BY b.id ASC
    `).all(num, num, num) as any[];
  }

  if (rows.length === 0) {
    return null;
  }

  const orderId = Number(rows[0].order_id);
  const order = formatQuickbillOrderObject(orderId, rows);
  const thermalText = generateThermalReceiptText(order);

  return {
    outlet: {
      name: "Havoc RC Fun Zone",
      tagline: "India's Premier RC Rock Crawling & Drift Arena",
      address: "Havoc RC Fun Zone, Bengaluru, Karnataka, India",
      phone: "+91 8618796251",
      email: "support@havocrcfunzone.in",
      website: "https://havocrcfunzone.in",
      gstin: "29ABCDE1234F1Z5"
    },
    order_id: order.order_id,
    order_number: order.order_number,
    tracking_reference: order.payment.gateway_txn_id || order.payment.reference || `REF-${order.order_id}`,
    order_date: order.booking_date,
    order_time: order.time_slot,
    created_at: order.created_at,
    customer: order.customer,
    items: order.items.map(i => ({
      item_name: i.name,
      slot_details: `${i.booking_date} • ${i.time_slot}`,
      quantity: i.quantity,
      unit_rate: i.unit_price,
      taxable_value: i.taxable_amount,
      line_total: i.total_price
    })),
    tax_breakdown: {
      taxable_amount: order.financials.taxable_amount,
      cgst_rate: order.financials.cgst_rate,
      cgst_amount: order.financials.cgst_amount,
      sgst_rate: order.financials.sgst_rate,
      sgst_amount: order.financials.sgst_amount,
      total_tax: order.financials.total_gst,
      grand_total: order.financials.grand_total
    },
    payment: {
      mode: order.payment.method,
      status: order.payment.status,
      transaction_id: order.payment.gateway_txn_id || order.payment.reference
    },
    print_receipt_text: thermalText
  };
}

// ---------------------------------------------------------------------------
// Mini E-Commerce Shop Products (Shopify Link Importer)
// ---------------------------------------------------------------------------
db.exec(`
  CREATE TABLE IF NOT EXISTS shop_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    image_url TEXT,
    sort_order INTEGER DEFAULT 0,
    is_active INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS shop_products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    shopify_url TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    handle TEXT,
    vendor TEXT,
    short_description TEXT,
    price REAL DEFAULT 0,
    compare_at_price REAL,
    currency TEXT DEFAULT 'INR',
    image_url TEXT,
    images_json TEXT DEFAULT '[]',
    in_stock INTEGER DEFAULT 1,
    is_active INTEGER DEFAULT 1,
    sort_order INTEGER DEFAULT 0,
    category_id INTEGER,
    last_synced_at TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )
`);

try { db.exec(`ALTER TABLE shop_products ADD COLUMN category_id INTEGER`); } catch (e) {}

export interface ShopCategoryRow {
  id: number;
  name: string;
  slug: string;
  image_url: string | null;
  sort_order: number;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export function getShopCategories(activeOnly = false): ShopCategoryRow[] {
  const sql = activeOnly
    ? `SELECT * FROM shop_categories WHERE is_active = 1 ORDER BY sort_order ASC, id ASC`
    : `SELECT * FROM shop_categories ORDER BY sort_order ASC, id ASC`;
  return db.prepare(sql).all() as ShopCategoryRow[];
}

export function getShopCategoryById(id: number): ShopCategoryRow | undefined {
  return db.prepare(`SELECT * FROM shop_categories WHERE id = ?`).get(id) as ShopCategoryRow | undefined;
}

export function createShopCategory(data: { name: string; image_url?: string | null; is_active?: number }): ShopCategoryRow {
  const now = new Date().toISOString();
  const baseSlug = data.name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "category";

  let slug = baseSlug;
  let counter = 2;
  while (db.prepare(`SELECT id FROM shop_categories WHERE slug = ?`).get(slug)) {
    slug = `${baseSlug}-${counter++}`;
  }

  const maxRow = db.prepare(`SELECT COALESCE(MAX(sort_order), -1) as max_order FROM shop_categories`).get() as { max_order: number };
  const nextOrder = (maxRow?.max_order ?? -1) + 1;

  const info = db.prepare(`
    INSERT INTO shop_categories (name, slug, image_url, sort_order, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.name.trim(),
    slug,
    data.image_url?.trim() || null,
    nextOrder,
    data.is_active === undefined ? 1 : data.is_active ? 1 : 0,
    now,
    now
  );

  return getShopCategoryById(Number(info.lastInsertRowid))!;
}

export function updateShopCategory(
  id: number,
  fields: Partial<{ name: string; image_url: string | null; is_active: number; sort_order: number }>
): ShopCategoryRow | undefined {
  const setParts: string[] = [];
  const values: any[] = [];
  if (fields.name !== undefined) { setParts.push(`name = ?`); values.push(fields.name.trim()); }
  if (fields.image_url !== undefined) { setParts.push(`image_url = ?`); values.push(fields.image_url?.trim() || null); }
  if (fields.is_active !== undefined) { setParts.push(`is_active = ?`); values.push(fields.is_active ? 1 : 0); }
  if (fields.sort_order !== undefined) { setParts.push(`sort_order = ?`); values.push(fields.sort_order); }
  if (setParts.length === 0) return getShopCategoryById(id);

  setParts.push(`updated_at = ?`);
  values.push(new Date().toISOString());
  values.push(id);

  db.prepare(`UPDATE shop_categories SET ${setParts.join(", ")} WHERE id = ?`).run(...values);
  return getShopCategoryById(id);
}

export function deleteShopCategory(id: number): boolean {
  db.prepare(`UPDATE shop_products SET category_id = NULL WHERE category_id = ?`).run(id);
  const res = db.prepare(`DELETE FROM shop_categories WHERE id = ?`).run(id);
  return res.changes > 0;
}

export function reorderShopCategories(orderedIds: number[]) {
  const now = new Date().toISOString();
  const stmt = db.prepare(`UPDATE shop_categories SET sort_order = ?, updated_at = ? WHERE id = ?`);
  const tx = db.transaction(() => {
    orderedIds.forEach((id, idx) => stmt.run(idx, now, Number(id)));
  });
  tx();
}

export interface ShopProductRow {
  id: number;
  shopify_url: string;
  title: string;
  handle: string | null;
  vendor: string | null;
  short_description: string | null;
  price: number;
  compare_at_price: number | null;
  currency: string;
  image_url: string | null;
  images_json: string;
  in_stock: number;
  is_active: number;
  sort_order: number;
  category_id: number | null;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
}

export function getShopProducts(activeOnly = false): ShopProductRow[] {
  const sql = activeOnly
    ? `SELECT * FROM shop_products WHERE is_active = 1 ORDER BY sort_order ASC, id ASC`
    : `SELECT * FROM shop_products ORDER BY sort_order ASC, id ASC`;
  return db.prepare(sql).all() as ShopProductRow[];
}

export function getShopProductById(id: number): ShopProductRow | undefined {
  return db.prepare(`SELECT * FROM shop_products WHERE id = ?`).get(id) as ShopProductRow | undefined;
}

export function createShopProduct(data: {
  shopify_url: string;
  title: string;
  handle?: string;
  vendor?: string;
  short_description?: string;
  price: number;
  compare_at_price?: number | null;
  currency?: string;
  image_url?: string;
  images_json?: string;
  in_stock: number;
  is_active?: number;
  category_id?: number | null;
}): ShopProductRow {
  const now = new Date().toISOString();
  const maxRow = db.prepare(`SELECT COALESCE(MAX(sort_order), -1) as max_order FROM shop_products`).get() as { max_order: number };
  const nextOrder = (maxRow?.max_order ?? -1) + 1;

  const info = db.prepare(`
    INSERT INTO shop_products (
      shopify_url, title, handle, vendor, short_description,
      price, compare_at_price, currency, image_url, images_json,
      in_stock, is_active, sort_order, category_id, last_synced_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.shopify_url,
    data.title,
    data.handle || null,
    data.vendor || null,
    data.short_description || null,
    data.price,
    data.compare_at_price ?? null,
    data.currency || "INR",
    data.image_url || null,
    data.images_json || "[]",
    data.in_stock ? 1 : 0,
    data.is_active === undefined ? 1 : data.is_active ? 1 : 0,
    nextOrder,
    data.category_id ?? null,
    now,
    now,
    now
  );

  return getShopProductById(Number(info.lastInsertRowid))!;
}

export function updateShopProduct(
  id: number,
  fields: Partial<{
    shopify_url: string;
    title: string;
    handle: string | null;
    vendor: string | null;
    short_description: string | null;
    price: number;
    compare_at_price: number | null;
    currency: string;
    image_url: string | null;
    images_json: string;
    in_stock: number;
    is_active: number;
    sort_order: number;
    category_id: number | null;
    last_synced_at: string | null;
  }>
): ShopProductRow | undefined {
  const allowed = [
    "shopify_url",
    "title",
    "handle",
    "vendor",
    "short_description",
    "price",
    "compare_at_price",
    "currency",
    "image_url",
    "images_json",
    "in_stock",
    "is_active",
    "sort_order",
    "category_id",
    "last_synced_at",
  ] as const;

  const setParts: string[] = [];
  const values: any[] = [];
  for (const key of allowed) {
    if (fields[key] !== undefined) {
      setParts.push(`${key} = ?`);
      values.push(fields[key]);
    }
  }
  if (setParts.length === 0) return getShopProductById(id);

  setParts.push(`updated_at = ?`);
  values.push(new Date().toISOString());
  values.push(id);

  db.prepare(`UPDATE shop_products SET ${setParts.join(", ")} WHERE id = ?`).run(...values);
  return getShopProductById(id);
}

export function deleteShopProduct(id: number): boolean {
  const res = db.prepare(`DELETE FROM shop_products WHERE id = ?`).run(id);
  return res.changes > 0;
}

export function reorderShopProducts(orderedIds: number[]) {
  const now = new Date().toISOString();
  const stmt = db.prepare(`UPDATE shop_products SET sort_order = ?, updated_at = ? WHERE id = ?`);
  const tx = db.transaction(() => {
    orderedIds.forEach((id, idx) => {
      stmt.run(idx, now, Number(id));
    });
  });
  tx();
}

// ---------------------------------------------------------------------------
// Customer Self-Reschedule Links
// ---------------------------------------------------------------------------
db.exec(`
  CREATE TABLE IF NOT EXISTS reschedule_links (
    token TEXT PRIMARY KEY,
    order_number INTEGER NOT NULL,
    booking_id INTEGER NOT NULL,
    status TEXT DEFAULT 'pending',
    expires_at TEXT NOT NULL,
    created_by TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    used_at TEXT
  )
`);

export interface RescheduleLinkRow {
  token: string;
  order_number: number;
  booking_id: number;
  status: string;
  expires_at: string;
  created_by: string | null;
  created_at: string;
  used_at: string | null;
}

export function createRescheduleLink(params: {
  token: string;
  orderNumber: number;
  bookingId: number;
  createdBy?: string | null;
  expiryHours?: number;
}): RescheduleLinkRow {
  const now = new Date();
  const expires = new Date(now.getTime() + (params.expiryHours ?? 48) * 60 * 60 * 1000);
  db.prepare(`
    INSERT INTO reschedule_links (token, order_number, booking_id, status, expires_at, created_by, created_at)
    VALUES (?, ?, ?, 'pending', ?, ?, ?)
  `).run(
    params.token,
    params.orderNumber,
    params.bookingId,
    expires.toISOString(),
    params.createdBy || null,
    now.toISOString()
  );
  return getRescheduleLinkByToken(params.token)!;
}

export function getRescheduleLinkByToken(token: string): RescheduleLinkRow | undefined {
  return db
    .prepare(`SELECT * FROM reschedule_links WHERE token = ?`)
    .get(token) as RescheduleLinkRow | undefined;
}

export function markRescheduleLinkUsed(token: string) {
  db.prepare(`
    UPDATE reschedule_links
    SET status = 'used', used_at = ?
    WHERE token = ?
  `).run(new Date().toISOString(), token);
}





"use client";

import { useEffect, useState, useMemo } from "react";
import { Filter, Search, ChevronDown, CheckSquare, Square, Download, Trash2, AlertTriangle, Loader2, FileSpreadsheet, ShieldCheck, TrendingUp, Building2, BellRing, Banknote, RotateCcw, Link as LinkIcon, Send } from "lucide-react";
import { fetchAllBookingsAction, deleteBookingsAction, fetchTimeSlotsAction, fetchTicketsAction, fetchCouponsAction, checkAndMarkNoShowBookingsAction, fetchDistrictWaitingBookingsAction, approveDistrictWaitingBookingAction, dismissDistrictWaitingBookingAction } from "@/app/actions/tickets";
import { formatOrderNumber, formatDateTime } from "@/lib/order-utils";
import { getSlotWristbandColor, getWristbandBadgeStyle } from "@/lib/slotColors";
import { generateBookingsExcelReport } from "@/lib/exportBookingsReport";
import { hasUserPermission } from "@/lib/permissions";
import DeskCheckInModal from "@/components/admin/DeskCheckInModal";
import OrganisationBookingModal from "@/components/admin/OrganisationBookingModal";
import AdvanceNotificationsModal from "@/components/admin/AdvanceNotificationsModal";
import CashWalkInModal from "@/components/admin/CashWalkInModal";
import CustomPaymentLinkModal from "@/components/admin/CustomPaymentLinkModal";
import type { TimeSlotRow, TicketRow } from "@/lib/db";
import Link from "next/link";
import { useRouter } from "next/navigation";

export interface GroupedOrder {
  orderNumber: number;
  orderCode: string;
  order_prefix?: string;
  created_at: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  payment_status: string;
  fulfillment_status: string;
  tags: string;
  total_amount: number;
  total_quantity: number;
  payment_ref?: string;
  applied_coupon?: string;
  organization_name?: string;
  organization_type?: string;
  organization_notes?: string;
  deposit_amount?: number;
  expected_guests?: number;
  special_requests?: string;
  advance_notified_at?: string;
  reschedule_count?: number;
  rescheduled_at?: string;
  reschedule_history?: string;
  bookingIds: number[];
  primaryId: number;
  items: any[];
  slots: { slot: string; color?: string; color_name?: string; date?: string }[];
}

export default function BookingsPage() {
  const [bookings, setBookings] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [timeSlots, setTimeSlots] = useState<TimeSlotRow[]>([]);
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [coupons, setCoupons] = useState<any[]>([]);
  const [isExporting, setIsExporting] = useState(false);
  const [isDeskCheckInOpen, setIsDeskCheckInOpen] = useState(false);
  const [isCashWalkInOpen, setIsCashWalkInOpen] = useState(false);
  const [isOrgBookingOpen, setIsOrgBookingOpen] = useState(false);
  const [isAdvanceModalOpen, setIsAdvanceModalOpen] = useState(false);
  const [isCustomPaymentLinkOpen, setIsCustomPaymentLinkOpen] = useState(false);
  const [sendingLinkOrderNum, setSendingLinkOrderNum] = useState<number | null>(null);

  const handleSendRowPaymentLink = async (e: React.MouseEvent, order: GroupedOrder) => {
    e.stopPropagation();
    if (!order.customer_phone) {
      alert("This booking does not have a customer phone number.");
      return;
    }
    const dueAmount = Math.max(0, Number(order.total_amount || 0) - Number(order.deposit_amount || 0));
    const unpaidItemIds = (order.items || [])
      .filter((i: any) => (i.payment_status || "").toLowerCase() !== "paid")
      .map((i: any) => i.id);
    const targetIds = unpaidItemIds.length > 0 ? unpaidItemIds : order.bookingIds;

    if (
      !confirm(
        `Send WhatsApp payment link to ${order.customer_name || "Customer"} (${order.customer_phone}) for ₹${dueAmount.toLocaleString("en-IN")}?`
      )
    ) {
      return;
    }

    setSendingLinkOrderNum(order.orderNumber);
    try {
      const res = await fetch("/api/admin/advance-notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_number: order.orderNumber,
          booking_ids: targetIds,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) {
        alert(data.message || `Payment link sent for ${order.orderCode}!`);
        loadBookings();
      } else {
        alert(data.error || "Failed to send payment link.");
      }
    } catch (err: any) {
      alert(err?.message || "Failed to send payment link.");
    } finally {
      setSendingLinkOrderNum(null);
    }
  };
  const [sessionUser, setSessionUser] = useState<any>(null);
  const router = useRouter();

  useEffect(() => {
    fetch("/api/auth/session")
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (data?.user) setSessionUser(data.user);
      })
      .catch(() => {});
  }, []);

  const canDelete = hasUserPermission(sessionUser, "bookings:delete");
  const canDeskCheckIn = hasUserPermission(sessionUser, "bookings:checkin");
  const canExport = hasUserPermission(sessionUser, "bookings:export");
  const canReserve = Boolean(
    !sessionUser || 
    sessionUser?.role === "Administrator" || 
    sessionUser?.role === "super_admin" || 
    sessionUser?.username?.toLowerCase() === "admin" ||
    hasUserPermission(sessionUser, "bookings:reserve") || 
    hasUserPermission(sessionUser, "bookings")
  );

  const loadBookings = () => {
    setIsLoading(true);
    Promise.all([
      fetchAllBookingsAction(),
      fetchTimeSlotsAction(),
      fetchTicketsAction(),
      fetchCouponsAction().catch(() => [])
    ])
      .then(([bookingsData, slotsData, ticketsData, couponsData]) => {
        setBookings(bookingsData || []);
        setTimeSlots(slotsData || []);
        setTickets(ticketsData || []);
        setCoupons(couponsData || []);
      })
      .catch((err) => console.error(err))
      .finally(() => setIsLoading(false));
    router.refresh();
  };

  useEffect(() => {
    loadBookings();
  }, []);

  // Group bookings by order_number (or b.id if null)
  const groupedOrders = useMemo<GroupedOrder[]>(() => {
    const map = new Map<number, GroupedOrder>();

    for (const b of bookings) {
      const orderNum = b.order_number || b.id;
      if (!map.has(orderNum)) {
        const hasStoredTotal = b.total_amount !== null && b.total_amount !== undefined && !isNaN(Number(b.total_amount));
        const baseAmount = (b.ticket_price || 0) * (b.quantity || 1);
        const effectiveAmount = hasStoredTotal ? Number(b.total_amount) : (baseAmount > 0 ? Math.round(baseAmount * 1.18) : 0);

        map.set(orderNum, {
          orderNumber: orderNum,
          orderCode: formatOrderNumber(orderNum, b.order_prefix),
          order_prefix: b.order_prefix || 'PAYDUE',
          created_at: b.created_at,
          customer_name: b.customer_name || "Guest Customer",
          customer_email: b.customer_email || "",
          customer_phone: b.customer_phone || "",
          payment_status: b.payment_status || "Unpaid",
          fulfillment_status: b.fulfillment_status || "Unfulfilled",
          tags: b.tags || "",
          total_amount: effectiveAmount,
          total_quantity: b.quantity || 1,
          payment_ref: b.payment_ref || "",
          applied_coupon: b.applied_coupon || "",
          organization_name: b.organization_name || "",
          organization_type: b.organization_type || "",
          organization_notes: b.organization_notes || "",
          deposit_amount: Number(b.deposit_amount || 0),
          expected_guests: Number(b.expected_guests || 0),
          special_requests: b.special_requests || "",
          bookingIds: [b.id],
          primaryId: b.id,
          items: [b],
          advance_notified_at: b.advance_notified_at || undefined,
          reschedule_count: Math.max(
            Number(b.reschedule_count || 0),
            (b.tags && b.tags.toLowerCase().includes('resched')) ? (b.tags.match(/resched/gi) || []).length : 0
          ),
          rescheduled_at: b.rescheduled_at || undefined,
          reschedule_history: b.reschedule_history || undefined,
          slots: b.time_slot ? [{ slot: b.time_slot, color: b.slot_color, color_name: b.slot_color_name, date: b.booking_date }] : []
        });
      } else {
        const existing = map.get(orderNum)!;
        const hasStoredTotal = b.total_amount !== null && b.total_amount !== undefined && !isNaN(Number(b.total_amount));
        const baseAmount = (b.ticket_price || 0) * (b.quantity || 1);
        const effectiveAmount = hasStoredTotal ? Number(b.total_amount) : (baseAmount > 0 ? Math.round(baseAmount * 1.18) : 0);

        existing.total_amount += effectiveAmount;
        existing.total_quantity += (b.quantity || 1);
        existing.bookingIds.push(b.id);
        existing.items.push(b);
        const itemReschedCount = Math.max(
          Number(b.reschedule_count || 0),
          (b.tags && b.tags.toLowerCase().includes('resched')) ? (b.tags.match(/resched/gi) || []).length : 0
        );
        if (itemReschedCount > (existing.reschedule_count || 0)) {
          existing.reschedule_count = itemReschedCount;
          existing.rescheduled_at = b.rescheduled_at || existing.rescheduled_at;
          existing.reschedule_history = b.reschedule_history || existing.reschedule_history;
        }
        if (b.advance_notified_at && !existing.advance_notified_at) {
          existing.advance_notified_at = b.advance_notified_at;
        }
        if (b.organization_name && !existing.organization_name) {
          existing.organization_name = b.organization_name;
          existing.organization_type = b.organization_type;
          existing.organization_notes = b.organization_notes;
          existing.deposit_amount = Number(b.deposit_amount || 0);
          existing.expected_guests = Number(b.expected_guests || 0);
          existing.special_requests = b.special_requests;
        }
        if (b.payment_ref && !existing.payment_ref) {
          existing.payment_ref = b.payment_ref;
        }
        if (b.applied_coupon && !existing.applied_coupon) {
          existing.applied_coupon = b.applied_coupon;
        }
        if (b.tags && !existing.tags.includes(b.tags)) {
          existing.tags = existing.tags ? `${existing.tags}, ${b.tags}` : b.tags;
        }
        if (b.time_slot) {
          const alreadyHasSlot = existing.slots.some(s => s.slot === b.time_slot && s.date === b.booking_date);
          if (!alreadyHasSlot) {
            existing.slots.push({ slot: b.time_slot, color: b.slot_color, color_name: b.slot_color_name, date: b.booking_date });
          }
        }
      }
    }

    // Pass across all grouped orders to compute consistent group-level payment & fulfillment status
    for (const order of map.values()) {
      const items = order.items;
      
      const allRefunded = items.length > 0 && items.every(i => (i.payment_status || "").toLowerCase() === "refunded");
      const allPaid = items.length > 0 && items.every(i => (i.payment_status || "").toLowerCase() === "paid");
      const anyPaid = items.some(i => (i.payment_status || "").toLowerCase() === "paid");
      const anyPartiallyPaid = items.some(i => (i.payment_status || "").toLowerCase() === "partially paid");

      if (allRefunded) {
        order.payment_status = "Refunded";
      } else if (allPaid) {
        order.payment_status = "Paid";
      } else if (anyPaid || anyPartiallyPaid) {
        order.payment_status = "Partially paid";
      } else {
        order.payment_status = "Unpaid";
      }

      const allCanceled = items.length > 0 && items.every(i => {
        const f = (i.fulfillment_status || "").toLowerCase();
        return f === "canceled" || f === "cancelled";
      });
      const nonCanceledItems = items.filter(i => {
        const f = (i.fulfillment_status || "").toLowerCase();
        return f !== "canceled" && f !== "cancelled";
      });
      const anyFulfilled = items.some(i => {
        const f = (i.fulfillment_status || "").toLowerCase();
        return f === "fulfilled" || f === "attended";
      });
      const allActiveFulfilled = nonCanceledItems.length > 0 && nonCanceledItems.every(i => {
        const f = (i.fulfillment_status || "").toLowerCase();
        return f === "fulfilled" || f === "attended";
      });
      const allNoShow = nonCanceledItems.length > 0 && nonCanceledItems.every(i => {
        const f = (i.fulfillment_status || "").toLowerCase();
        return f === "no show";
      });

      if (allCanceled) {
        order.fulfillment_status = "Canceled";
      } else if (allActiveFulfilled) {
        order.fulfillment_status = "Fulfilled";
      } else if (allNoShow) {
        order.fulfillment_status = "No Show";
      } else if (anyFulfilled) {
        order.fulfillment_status = "Partially fulfilled";
      } else {
        order.fulfillment_status = "Unfulfilled";
      }

      order.orderCode = formatOrderNumber(order.orderNumber, order.order_prefix);
    }

    return Array.from(map.values());
  }, [bookings]);

  const toggleSelectAll = () => {
    if (selectedIds.length === filteredOrders.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredOrders.map((o) => o.primaryId));
    }
  };

  const toggleSelectOne = (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter((item) => item !== id));
    } else {
      setSelectedIds([...selectedIds, id]);
    }
  };

  const handleDeleteSelected = async () => {
    if (selectedIds.length === 0) return;
    setIsDeleting(true);
    try {
      await deleteBookingsAction(selectedIds);
      setSelectedIds([]);
      setShowDeleteConfirm(false);
      loadBookings();
    } catch (err) {
      console.error("Failed to delete orders:", err);
      alert("Failed to delete selected orders. Please try again.");
    } finally {
      setIsDeleting(false);
    }
  };

  // Advanced Filter state
  const [isFilterDrawerOpen, setIsFilterDrawerOpen] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({
    fulfillment: false,
    product: false,
    payment: false,
    dateCreated: false,
    bookingDate: false,
    bookingMonth: false,
  });

  const [filterDateCreated, setFilterDateCreated] = useState<string>("all"); // 'all' | '7days' | '14days' | 'lastMonth' | 'custom'
  const [customDateStart, setCustomDateStart] = useState<string>("");
  const [customDateEnd, setCustomDateEnd] = useState<string>("");
  const [filterBookingDate, setFilterBookingDate] = useState<string>(""); // yyyy-mm-dd
  const [filterBookingMonths, setFilterBookingMonths] = useState<string[]>([]);
  const [filterFulfillmentStatuses, setFilterFulfillmentStatuses] = useState<string[]>([]);
  const [filterProduct, setFilterProduct] = useState<string>("ALL");
  const [filterPaymentStatuses, setFilterPaymentStatuses] = useState<string[]>([]);
  const [sourceTab, setSourceTab] = useState<"all" | "district" | "waiting">("all");
  const [waitingBookings, setWaitingBookings] = useState<any[]>([]);
  const [waitingEdits, setWaitingEdits] = useState<Record<number, { date: string; slot: string }>>({});
  const [processingWaitingId, setProcessingWaitingId] = useState<number | null>(null);

  const loadWaitingBookings = async () => {
    try {
      const list = await fetchDistrictWaitingBookingsAction();
      setWaitingBookings(list || []);
    } catch {}
  };

  useEffect(() => {
    loadWaitingBookings();
  }, []);

  const handleApproveWaiting = async (w: any) => {
    const edited = waitingEdits[w.id];
    const targetDate = edited?.date || w.event_date;
    const targetSlot = edited?.slot || w.time_slot;
    if (!confirm(`Approve District booking ${w.booking_code} for ${w.customer_name} on ${targetDate} (${targetSlot})? This will create a PAID order and send customer confirmations.`)) {
      return;
    }
    setProcessingWaitingId(w.id);
    try {
      const res = await approveDistrictWaitingBookingAction(w.id, targetDate, targetSlot);
      if (res.success) {
        alert(`Approved! Created ${res.orderCode} for ${w.customer_name}.`);
        await Promise.all([loadWaitingBookings(), loadBookings()]);
      } else {
        alert(res.error || "Failed to approve waiting booking.");
      }
    } finally {
      setProcessingWaitingId(null);
    }
  };

  const handleDismissWaiting = async (w: any) => {
    if (!confirm(`Dismiss District booking ${w.booking_code} (${w.customer_name})? Use this only if refunded/cancelled on District.`)) {
      return;
    }
    setProcessingWaitingId(w.id);
    try {
      const res = await dismissDistrictWaitingBookingAction(w.id);
      if (res.success) {
        await loadWaitingBookings();
      } else {
        alert(res.error || "Failed to dismiss.");
      }
    } finally {
      setProcessingWaitingId(null);
    }
  };

  const isDistrictOrder = (order: GroupedOrder) =>
    (order.tags || "").toLowerCase().includes("[district") ||
    (order.payment_ref || "").toUpperCase().includes("DISTRICT");

  const toggleSection = (section: string) => {
    setCollapsedSections(prev => ({ ...prev, [section]: !prev[section] }));
  };

  const toggleCheckbox = (list: string[], setList: (val: string[]) => void, item: string) => {
    if (list.includes(item)) {
      setList(list.filter(i => i !== item));
    } else {
      setList([...list, item]);
    }
  };

  const clearAllFilters = () => {
    setFilterDateCreated("all");
    setCustomDateStart("");
    setCustomDateEnd("");
    setFilterBookingDate("");
    setFilterBookingMonths([]);
    setFilterFulfillmentStatuses([]);
    setFilterProduct("ALL");
    setFilterPaymentStatuses([]);
    setSearchQuery("");
  };

  const countActiveFilters = () => {
    let count = 0;
    if (filterDateCreated !== "all") count++;
    if (filterBookingDate) count++;
    if (filterBookingMonths.length > 0) count += filterBookingMonths.length;
    if (filterFulfillmentStatuses.length > 0) count += filterFulfillmentStatuses.length;
    if (filterProduct !== "ALL") count++;
    if (filterPaymentStatuses.length > 0) count += filterPaymentStatuses.length;
    return count;
  };

  const activeFilterCount = countActiveFilters();

  // Distinct ticket product names available in current bookings
  const distinctProducts = Array.from(new Set(bookings.map(b => b.ticket_name).filter(Boolean)));
  const districtOrderCount = groupedOrders.filter(isDistrictOrder).length;

  // Filter grouped orders
  const filteredOrders = groupedOrders.filter((order) => {
    if (sourceTab === "district" && !isDistrictOrder(order)) return false;

    const q = searchQuery.toLowerCase();
    const orderNum = order.orderCode.toLowerCase();
    const customer = (order.customer_name || "").toLowerCase();
    const email = (order.customer_email || "").toLowerCase();
    const phone = (order.customer_phone || "").toLowerCase();
    const orgName = (order.organization_name || "").toLowerCase();
    const orgType = (order.organization_type || "").toLowerCase();
    const tags = (order.tags || "").toLowerCase();
    const isRescheduledMatch = q.includes("resched") && (order.reschedule_count || 0) > 0;
    const matchesSearch = !q || orderNum.includes(q) || customer.includes(q) || email.includes(q) || phone.includes(q) || orgName.includes(q) || orgType.includes(q) || tags.includes(q) || isRescheduledMatch;

    if (!matchesSearch) return false;

    // 1. Date Created filter
    if (filterDateCreated !== "all" && order.created_at) {
      const createdTime = new Date(order.created_at).getTime();
      const now = Date.now();
      if (filterDateCreated === "7days") {
        if (now - createdTime > 7 * 24 * 60 * 60 * 1000) return false;
      } else if (filterDateCreated === "14days") {
        if (now - createdTime > 14 * 24 * 60 * 60 * 1000) return false;
      } else if (filterDateCreated === "lastMonth") {
        if (now - createdTime > 30 * 24 * 60 * 60 * 1000) return false;
      } else if (filterDateCreated === "custom") {
        if (customDateStart && createdTime < new Date(customDateStart).getTime()) return false;
        if (customDateEnd && createdTime > new Date(customDateEnd).getTime() + 86400000) return false;
      }
    }

    // 2. Booking Date exact match across items
    if (filterBookingDate) {
      const parsedFilter = new Date(filterBookingDate);
      const shortM = parsedFilter.toLocaleString('en-US', { month: 'short' }).toLowerCase();
      const dayNum = parsedFilter.getDate();

      const matchesAnyItemDate = order.items.some(item => {
        if (!item.booking_date) return false;
        const rawDate = item.booking_date.toLowerCase();
        const matchesDay = rawDate.includes(shortM) && (rawDate.includes(` ${dayNum}`) || rawDate.includes(` ${String(dayNum).padStart(2, '0')}`));
        return matchesDay || rawDate.includes(filterBookingDate.toLowerCase());
      });

      if (!matchesAnyItemDate) return false;
    }

    // 3. Booking Month multi-select across items
    if (filterBookingMonths.length > 0) {
      const matchesAnyItemMonth = order.items.some(item => {
        const rawDate = (item.booking_date || "").toLowerCase();
        return filterBookingMonths.some(m => {
          const fullM = m.toLowerCase();
          const shortM = fullM.slice(0, 3);
          return rawDate.includes(fullM) || rawDate.includes(shortM);
        });
      });

      if (!matchesAnyItemMonth) return false;
    }

    // 4. Product filter across items
    if (filterProduct !== "ALL") {
      const matchesProduct = order.items.some(item => 
        (item.ticket_name || "").toUpperCase() === filterProduct.toUpperCase()
      );
      if (!matchesProduct) return false;
    }

    // 5. Fulfillment status multi-select
    if (filterFulfillmentStatuses.length > 0) {
      const fStatus = (order.fulfillment_status || "Unfulfilled").toLowerCase();
      const matchesFulfillment = filterFulfillmentStatuses.some(status => {
        const s = status.toLowerCase();
        if (s === "canceled") return fStatus === "canceled" || fStatus === "cancelled";
        return fStatus === s;
      });
      if (!matchesFulfillment) return false;
    }

    // 6. Payment status multi-select
    if (filterPaymentStatuses.length > 0) {
      const pStatus = (order.payment_status || "Unpaid").toLowerCase();
      const matchesPayment = filterPaymentStatuses.some(status => {
        const s = status.toLowerCase();
        return pStatus === s;
      });
      if (!matchesPayment) return false;
    }

    return true;
  });

  const handleExportExcel = async () => {
    try {
      setIsExporting(true);

      // Determine which items to export:
      // If user selected checkboxes, export only the selected orders
      // Else export the currently filtered orders
      let targetOrders = filteredOrders;
      if (selectedIds.length > 0) {
        targetOrders = filteredOrders.filter(o => selectedIds.includes(o.orderNumber));
      }

      if (targetOrders.length === 0) {
        alert("No orders available to export.");
        setIsExporting(false);
        return;
      }

      // Create lookup map for coupons to determine discount type & percentage
      const couponMap = new Map<string, any>();
      for (const c of coupons) {
        if (c.code) {
          couponMap.set(c.code.toUpperCase().trim(), c);
        }
      }

      // Collect all line items from the target orders
      const exportItems: any[] = [];
      for (const order of targetOrders) {
        const couponCode = (order.applied_coupon || "").toUpperCase().trim();
        const matchedCoupon = couponCode ? couponMap.get(couponCode) : undefined;

        for (const item of order.items) {
          const itemCouponCode = (item.applied_coupon || order.applied_coupon || "").toUpperCase().trim();
          const itemCoupon = itemCouponCode ? (couponMap.get(itemCouponCode) || matchedCoupon) : matchedCoupon;

          exportItems.push({
            ...item,
            order_number: order.orderNumber,
            order_code: order.orderCode,
            customer_name: order.customer_name,
            customer_phone: order.customer_phone,
            customer_email: order.customer_email,
            payment_status: order.payment_status,
            fulfillment_status: order.fulfillment_status,
            total_amount: order.total_amount,
            applied_coupon: item.applied_coupon || order.applied_coupon || "",
            coupon_code: itemCouponCode || couponCode,
            coupon_discount_type: itemCoupon ? itemCoupon.discount_type : 'percentage',
            coupon_discount_value: itemCoupon ? Number(itemCoupon.value) : 100,
            payment_ref: item.payment_ref || order.payment_ref || "",
            transaction_id: item.icici_txn_id || item.transaction_id || "",
            simulator_name: item.simulator_name || "",
            simulator_slot: item.simulator_slot || "",
            organization_name: item.organization_name || order.organization_name || "",
            organization_type: item.organization_type || order.organization_type || "",
            expected_guests: item.expected_guests || order.expected_guests || 0,
            special_requests: item.special_requests || order.special_requests || "",
            tags: item.tags || order.tags || ""
          });
        }
      }

      // Determine report title e.g. based on filterBookingDate
      let title: string | undefined = undefined;
      if (filterBookingDate) {
        const d = new Date(filterBookingDate);
        if (!isNaN(d.getTime())) {
          const dayName = d.toLocaleDateString('en-US', { weekday: 'long' }).toUpperCase();
          const monthName = d.toLocaleDateString('en-US', { month: 'long' }).toUpperCase();
          const dayNum = d.getDate();
          title = `${monthName} ${dayNum} (${dayName})`;
        }
      }

      await generateBookingsExcelReport(exportItems, timeSlots, title);
    } catch (err: any) {
      console.error("Failed to export Excel report:", err);
      alert(err.message || "Failed to generate Excel report.");
    } finally {
      setIsExporting(false);
    }
  };

  const totalSales = filteredOrders.reduce((sum, o) => sum + (o.total_amount || 0), 0);
  const totalOrders = filteredOrders.length;
  const avgOrder = totalOrders > 0 ? (totalSales / totalOrders).toFixed(2) : "0.00";

  const MONTHS_LIST = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];

  const FULFILLMENT_OPTIONS = [
    "Unfulfilled", "Fulfilled", "No Show", "Partially fulfilled", "Canceled"
  ];

  const PAYMENT_OPTIONS = [
    "Paid", "Unpaid", "Refunded", "Partially refunded", "Partially paid",
    "Authorized", "Pending", "Declined", "Canceled", "Pending refund",
    "Chargeback", "Chargeback reversed"
  ];

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* 1. Header Row - Single line on desktop */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-2 shrink-0">
          <h1 className="text-xl sm:text-2xl font-heading font-black text-gray-900 tracking-tight">
            Bookings
          </h1>
          <span className="text-sm sm:text-base font-bold text-gray-400">
            {totalOrders}
          </span>
        </div>

        <div className="flex flex-col lg:flex-row lg:flex-nowrap items-stretch lg:items-center gap-2.5 lg:gap-1.5 xl:gap-2 lg:overflow-x-auto w-full lg:w-auto">
          {/* Bulk Delete Button when items are selected - only if user has permission */}
          {canDelete && selectedIds.length > 0 && (
            <div className="flex items-center gap-1.5 shrink-0 animate-in fade-in zoom-in-95 duration-150">
              <span className="text-[11px] font-semibold px-2 py-1 rounded-lg bg-red-50 text-red-700 border border-red-200">
                {selectedIds.length} sel
              </span>
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(true)}
                className="flex-1 lg:flex-none flex items-center justify-center gap-1.5 px-4 lg:px-2.5 py-2.5 lg:py-1.5 rounded-full text-xs lg:text-[11px] xl:text-xs font-semibold bg-red-600 hover:bg-red-700 text-white shadow-sm transition-all shadow-red-600/20 whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete ({selectedIds.length})</span>
              </button>
            </div>
          )}

          {/* Organisation & Event Reservation Button */}
          {canReserve && (
            <button
              type="button"
              onClick={() => setIsOrgBookingOpen(true)}
              className="w-full lg:w-auto flex items-center justify-center gap-2 lg:gap-1.5 px-4 lg:px-2.5 xl:px-3 py-3 lg:py-1.5 rounded-full text-sm lg:text-[11px] xl:text-xs font-bold transition-all bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white shadow-sm shadow-indigo-600/20 whitespace-nowrap shrink-0 active:scale-[0.98]"
              title="Create dedicated booking for schools, birthday parties & corporate groups"
            >
              <Building2 className="w-4 h-4 lg:w-3.5 lg:h-3.5 shrink-0" />
              <span>Organisation Reservation</span>
            </button>
          )}

          {/* 1. Verify & Check-In Customer Button - green pill */}
          {canDeskCheckIn && (
            <button
              type="button"
              onClick={() => setIsDeskCheckInOpen(true)}
              className="w-full lg:w-auto flex items-center justify-center gap-2 lg:gap-1.5 px-4 lg:px-2.5 xl:px-3 py-3 lg:py-1.5 rounded-full text-sm lg:text-[11px] xl:text-xs font-bold transition-all bg-emerald-500 hover:bg-emerald-600 text-white shadow-sm shadow-emerald-500/20 whitespace-nowrap shrink-0 active:scale-[0.98]"
              title="Customer Desk Check-in & Payment Collection"
            >
              <ShieldCheck className="w-4 h-4 lg:w-3.5 lg:h-3.5 shrink-0" />
              <span>Desk Check-In Customer</span>
            </button>
          )}

          {/* 1b. Pay At Desk Booking Button - amber/orange pill */}
          {canDeskCheckIn && (
            <button
              type="button"
              onClick={() => setIsCashWalkInOpen(true)}
              className="w-full lg:w-auto flex items-center justify-center gap-2 lg:gap-1.5 px-4 lg:px-2.5 xl:px-3 py-3 lg:py-1.5 rounded-full text-sm lg:text-[11px] xl:text-xs font-bold transition-all bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white shadow-sm shadow-orange-500/20 whitespace-nowrap shrink-0 active:scale-[0.98]"
              title="Manual Booking for Guests Paying at the Desk"
            >
              <Banknote className="w-4 h-4 lg:w-3.5 lg:h-3.5 shrink-0" />
              <span>Pay At Desk Booking</span>
            </button>
          )}

          {/* Advance Booking Notifications Button */}
          <button
            type="button"
            onClick={() => setIsAdvanceModalOpen(true)}
            className="w-full lg:w-auto flex items-center justify-center gap-2 lg:gap-1.5 px-4 lg:px-2.5 xl:px-3 py-3 lg:py-1.5 rounded-full text-sm lg:text-[11px] xl:text-xs font-bold transition-all bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white shadow-sm shadow-blue-600/20 whitespace-nowrap shrink-0 active:scale-[0.98]"
            title="Send advance payment reminder with WhatsApp payment link to prior bookings"
          >
            <BellRing className="w-4 h-4 lg:w-3.5 lg:h-3.5 shrink-0" />
            <span>Advance Notifications</span>
          </button>

          {/* Custom Payment Link Button - navigates directly to /admin/payment-links */}
          <Link
            href="/admin/payment-links"
            className="w-full lg:w-auto flex items-center justify-center gap-2 lg:gap-1.5 px-4 lg:px-2.5 xl:px-3 py-3 lg:py-1.5 rounded-full text-sm lg:text-[11px] xl:text-xs font-bold transition-all bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 text-white shadow-sm shadow-purple-600/20 whitespace-nowrap shrink-0 active:scale-[0.98]"
            title="Go to Payment Links"
          >
            <LinkIcon className="w-4 h-4 lg:w-3.5 lg:h-3.5 shrink-0" />
            <span>Custom Payment Link</span>
          </Link>

          {/* 3. Export Report Excel Button - blue pill */}
          {canExport && (
            <button
              type="button"
              disabled={isExporting || isLoading || filteredOrders.length === 0}
              onClick={handleExportExcel}
              className="w-full lg:w-auto flex items-center justify-center gap-2 lg:gap-1.5 px-4 lg:px-2.5 xl:px-3 py-3 lg:py-1.5 rounded-full text-sm lg:text-[11px] xl:text-xs font-bold transition-all bg-[#2563eb] hover:bg-[#1d4ed8] text-white shadow-sm shadow-blue-600/20 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 active:scale-[0.98]"
              title="Download Excel Report"
            >
              {isExporting ? (
                <Loader2 className="w-4 h-4 lg:w-3.5 lg:h-3.5 animate-spin text-white shrink-0" />
              ) : (
                <Download className="w-4 h-4 lg:w-3.5 lg:h-3.5 text-white shrink-0" />
              )}
              <span>
                {isExporting 
                  ? "Exporting..." 
                  : selectedIds.length > 0 
                    ? `Export (${selectedIds.length})` 
                    : "Export Report"
                }
              </span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Metrics Bar - Matching screenshot placement */}
      <div className="bg-white rounded-2xl border border-gray-200/90 shadow-sm px-5 py-3.5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-6 sm:gap-10 text-xs sm:text-sm">
          {/* Sales */}
          <div className="flex items-center gap-2">
            <span className="text-gray-500 font-medium">Sales</span>
            <span className="font-heading font-black text-gray-900 text-sm sm:text-base">
              ₹{totalSales.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <span className="inline-flex items-center text-xs font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded">
              <TrendingUp className="w-3 h-3 mr-0.5" />
              100%
            </span>
          </div>

          {/* Orders */}
          <div className="flex items-center gap-2">
            <span className="text-gray-500 font-medium">Orders</span>
            <span className="font-heading font-black text-gray-900 text-sm sm:text-base">
              {totalOrders}
            </span>
            <span className="inline-flex items-center text-xs font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded">
              <TrendingUp className="w-3 h-3 mr-0.5" />
              100%
            </span>
          </div>

          {/* Avg. Order Value */}
          <div className="flex items-center gap-2">
            <span className="text-gray-500 font-medium">Avg. order value</span>
            <span className="font-heading font-black text-gray-900 text-sm sm:text-base">
              ₹{avgOrder}
            </span>
          </div>
        </div>

        {/* Date Filter Dropdown on Right */}
        <div className="flex items-center self-end md:self-auto">
          <div className="relative">
            <select
              value={filterDateCreated}
              onChange={(e) => {
                const val = e.target.value;
                setFilterDateCreated(val);
                if (val === "custom") {
                  setIsFilterDrawerOpen(true);
                }
              }}
              className="appearance-none bg-gray-50 hover:bg-gray-100 border border-gray-200 rounded-xl pl-3.5 pr-8 py-1.5 text-xs sm:text-sm font-semibold text-gray-700 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]/20 cursor-pointer transition-colors"
            >
              <option value="lastMonth">Last 30 days</option>
              <option value="7days">Last 7 days</option>
              <option value="14days">Last 14 days</option>
              <option value="all">All time</option>
              <option value="custom">Custom</option>
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-gray-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>
      </div>

      {/* Dedicated Organisation & Event Reservation Modal */}
      <OrganisationBookingModal
        isOpen={isOrgBookingOpen}
        onClose={() => setIsOrgBookingOpen(false)}
        onSuccess={() => loadBookings()}
        timeSlots={timeSlots}
        tickets={tickets}
      />

      {/* Customer Desk Check-In & Verification Modal */}
      <DeskCheckInModal
        isOpen={isDeskCheckInOpen}
        onClose={() => setIsDeskCheckInOpen(false)}
        onSuccess={() => loadBookings()}
      />

      {/* Manual Cash Walk-In Booking Modal */}
      <CashWalkInModal
        isOpen={isCashWalkInOpen}
        onClose={() => setIsCashWalkInOpen(false)}
        availableTickets={tickets}
        availableSlots={timeSlots}
      />

      {/* Advance Booking Notifications Modal */}
      <AdvanceNotificationsModal
        isOpen={isAdvanceModalOpen}
        onClose={() => setIsAdvanceModalOpen(false)}
        onSuccess={() => loadBookings()}
      />

      {/* Custom Payment Link Modal */}
      <CustomPaymentLinkModal
        isOpen={isCustomPaymentLinkOpen}
        onClose={() => setIsCustomPaymentLinkOpen(false)}
        onSuccess={() => loadBookings()}
      />

      {/* Bulk Delete Confirmation Modal */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-gray-100 text-gray-900 animate-in zoom-in-95 duration-150">
            <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 flex items-center justify-center mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-gray-900 mb-1">
              Delete {selectedIds.length} {selectedIds.length === 1 ? "Order" : "Orders"}?
            </h3>
            <p className="text-sm text-gray-600 mb-6">
              Are you sure you want to permanently delete {selectedIds.length === 1 ? "this order" : "these orders"}? This will also release any linked simulator slots. This action cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setShowDeleteConfirm(false)}
                className="px-4 py-2 rounded-xl text-sm font-semibold text-gray-700 hover:bg-gray-100 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleDeleteSelected}
                className="flex items-center gap-2 px-5 py-2 rounded-xl text-sm font-semibold bg-red-600 hover:bg-red-700 text-white transition-colors disabled:opacity-50"
              >
                {isDeleting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{isDeleting ? "Deleting..." : "Delete Permanently"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Slide-over Filter Drawer matching exact screenshots */}
      {isFilterDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-sm bg-[#161a23] text-white h-full flex flex-col shadow-2xl animate-in slide-in-from-right duration-200 border-l border-white/10">
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-5 border-b border-white/10">
              <h3 className="text-xl font-bold font-heading text-white tracking-tight">
                Filter your orders
              </h3>
              <button
                onClick={() => setIsFilterDrawerOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                ✕
              </button>
            </div>

            {/* Scrollable Filter List */}
            <div className="flex-1 overflow-y-auto divide-y divide-white/10 text-sm">
              
              {/* 1. Date Created */}
              <div className="p-5">
                <button
                  type="button"
                  onClick={() => toggleSection("dateCreated")}
                  className="w-full flex items-center justify-between text-left font-bold text-gray-200 mb-3"
                >
                  <span>Date created</span>
                  <span className="text-xs text-gray-400">
                    {collapsedSections.dateCreated ? "▶" : "▼"}
                  </span>
                </button>
                {!collapsedSections.dateCreated && (
                  <div className="space-y-2.5 pl-1">
                    {[
                      { id: "all", label: "All" },
                      { id: "7days", label: "Last 7 days" },
                      { id: "14days", label: "Last 14 days" },
                      { id: "lastMonth", label: "Last month" },
                      { id: "custom", label: "Custom" }
                    ].map((opt) => (
                      <label key={opt.id} className="flex items-center gap-3 cursor-pointer text-gray-300 hover:text-white">
                        <input
                          type="radio"
                          name="dateCreated"
                          checked={filterDateCreated === opt.id}
                          onChange={() => setFilterDateCreated(opt.id)}
                          className="w-4 h-4 text-[#ff5a1f] bg-transparent border-gray-600 focus:ring-0"
                        />
                        <span className="text-sm">{opt.label}</span>
                      </label>
                    ))}
                    {filterDateCreated === "custom" && (
                      <div className="pt-2 space-y-2">
                        <input
                          type="date"
                          value={customDateStart}
                          onChange={(e) => setCustomDateStart(e.target.value)}
                          className="w-full bg-[#202634] border border-white/10 rounded-lg p-2 text-xs text-white"
                        />
                        <input
                          type="date"
                          value={customDateEnd}
                          onChange={(e) => setCustomDateEnd(e.target.value)}
                          className="w-full bg-[#202634] border border-white/10 rounded-lg p-2 text-xs text-white"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 2. Booking Date */}
              <div className="p-5">
                <button
                  type="button"
                  onClick={() => toggleSection("bookingDate")}
                  className="w-full flex items-center justify-between text-left font-bold text-gray-200 mb-3"
                >
                  <span>Booking date</span>
                  <span className="text-xs text-gray-400">
                    {collapsedSections.bookingDate ? "▶" : "▼"}
                  </span>
                </button>
                {!collapsedSections.bookingDate && (
                  <div className="pt-1">
                    <input
                      type="date"
                      value={filterBookingDate}
                      onChange={(e) => setFilterBookingDate(e.target.value)}
                      placeholder="dd-mm-yyyy"
                      className="w-full bg-[#202634] border border-white/15 rounded-xl px-4 py-3 text-sm text-gray-200 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]/30"
                    />
                  </div>
                )}
              </div>

              {/* 3. Booking Month */}
              <div className="p-5">
                <button
                  type="button"
                  onClick={() => toggleSection("bookingMonth")}
                  className="w-full flex items-center justify-between text-left font-bold text-gray-200 mb-3"
                >
                  <span>Booking month</span>
                  <span className="text-xs text-gray-400">
                    {collapsedSections.bookingMonth ? "▶" : "▼"}
                  </span>
                </button>
                {!collapsedSections.bookingMonth && (
                  <div className="max-h-48 overflow-y-auto space-y-2.5 pr-2 pl-1">
                    {MONTHS_LIST.map((m) => (
                      <label key={m} className="flex items-center gap-3 cursor-pointer text-gray-300 hover:text-white">
                        <input
                          type="checkbox"
                          checked={filterBookingMonths.includes(m)}
                          onChange={() => toggleCheckbox(filterBookingMonths, setFilterBookingMonths, m)}
                          className="w-4 h-4 rounded bg-[#202634] border-gray-600 text-[#ff5a1f] focus:ring-0"
                        />
                        <span className="text-sm">{m}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              {/* 4. Fulfillment Status */}
              <div className="p-5">
                <button
                  type="button"
                  onClick={() => toggleSection("fulfillment")}
                  className="w-full flex items-center justify-between text-left font-bold text-gray-200 mb-3"
                >
                  <span>Fulfillment status</span>
                  <span className="text-xs text-gray-400">
                    {collapsedSections.fulfillment ? "▶" : "▼"}
                  </span>
                </button>
                {!collapsedSections.fulfillment && (
                  <div className="space-y-2.5 pl-1">
                    {FULFILLMENT_OPTIONS.map((status) => (
                      <label key={status} className="flex items-center gap-3 cursor-pointer text-gray-300 hover:text-white">
                        <input
                          type="checkbox"
                          checked={filterFulfillmentStatuses.includes(status)}
                          onChange={() => toggleCheckbox(filterFulfillmentStatuses, setFilterFulfillmentStatuses, status)}
                          className="w-4 h-4 rounded bg-[#202634] border-gray-600 text-[#ff5a1f] focus:ring-0"
                        />
                        <span className="text-sm">{status}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              {/* 5. Product */}
              <div className="p-5">
                <button
                  type="button"
                  onClick={() => toggleSection("product")}
                  className="w-full flex items-center justify-between text-left font-bold text-gray-200 mb-3"
                >
                  <span>Product</span>
                  <span className="text-xs text-gray-400">
                    {collapsedSections.product ? "▶" : "▼"}
                  </span>
                </button>
                {!collapsedSections.product && (
                  <div className="pt-1">
                    <select
                      value={filterProduct}
                      onChange={(e) => setFilterProduct(e.target.value)}
                      className="w-full bg-[#202634] border border-white/15 rounded-xl px-4 py-3 text-sm font-semibold text-gray-200 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]/30"
                    >
                      <option value="ALL">All Products</option>
                      {distinctProducts.map(p => (
                        <option key={p} value={p}>{p.replace(/_/g, ' ')}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* 6. Payment Status */}
              <div className="p-5">
                <button
                  type="button"
                  onClick={() => toggleSection("payment")}
                  className="w-full flex items-center justify-between text-left font-bold text-gray-200 mb-3"
                >
                  <span>Payment status</span>
                  <span className="text-xs text-gray-400">
                    {collapsedSections.payment ? "▶" : "▼"}
                  </span>
                </button>
                {!collapsedSections.payment && (
                  <div className="max-h-56 overflow-y-auto space-y-2.5 pr-2 pl-1">
                    {PAYMENT_OPTIONS.map((status) => (
                      <label key={status} className="flex items-center gap-3 cursor-pointer text-gray-300 hover:text-white">
                        <input
                          type="checkbox"
                          checked={filterPaymentStatuses.includes(status)}
                          onChange={() => toggleCheckbox(filterPaymentStatuses, setFilterPaymentStatuses, status)}
                          className="w-4 h-4 rounded bg-[#202634] border-gray-600 text-[#ff5a1f] focus:ring-0"
                        />
                        <span className="text-sm">{status}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

            </div>

            {/* Footer with "Clear all" and Filter Status */}
            <div className="p-5 border-t border-white/10 flex items-center justify-between text-xs bg-[#12151d]">
              <span className="text-gray-400">
                {activeFilterCount === 0 ? "No filters applied" : `${activeFilterCount} filter(s) applied`}
              </span>
              <button
                type="button"
                onClick={clearAllFilters}
                className="font-bold text-[#ff5a1f] hover:underline"
              >
                Clear all
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Orders Table Container */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        {/* Table Toolbar (Source Tabs left + Filter & Search right) */}
        <div className="px-5 py-3 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2.5 bg-white">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSourceTab("all")}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${
                sourceTab === "all"
                  ? "bg-gray-900 text-white shadow-sm"
                  : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              }`}
            >
              All Bookings ({groupedOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setSourceTab("district")}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer border ${
                sourceTab === "district"
                  ? "bg-purple-600 text-white border-purple-600 shadow-sm shadow-purple-600/20"
                  : "bg-purple-50 text-purple-800 border-purple-200 hover:bg-purple-100"
              }`}
            >
              District Zomato ({districtOrderCount})
            </button>
            <button
              type="button"
              onClick={() => setSourceTab("waiting")}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer border ${
                sourceTab === "waiting"
                  ? "bg-amber-600 text-white border-amber-600 shadow-sm shadow-amber-600/20"
                  : waitingBookings.length > 0
                  ? "bg-amber-100 text-amber-900 border-amber-400 hover:bg-amber-200 animate-pulse"
                  : "bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100"
              }`}
            >
              Waiting Area ({waitingBookings.length})
            </button>
          </div>

          <div className="flex items-center gap-2.5">
          {/* Filter button that opens slide-over filter panel */}
          <button
            type="button"
            onClick={() => setIsFilterDrawerOpen(true)}
            className={`flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-semibold transition-all border shadow-sm ${
              activeFilterCount > 0 
                ? "bg-[#ff5a1f] text-white border-[#ff5a1f] shadow-[#ff5a1f]/20" 
                : "bg-white text-gray-700 hover:bg-gray-50 border-gray-200"
            }`}
          >
            <Filter className="w-3.5 h-3.5" />
            <span>Filter {activeFilterCount > 0 ? `(${activeFilterCount})` : ""}</span>
          </button>

          {/* Search box right beside Filter */}
          <div className="relative w-48 sm:w-64">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search..."
              className="w-full bg-gray-50/70 hover:bg-white focus:bg-white border border-gray-200 rounded-xl pl-9 pr-3.5 py-1.5 text-xs sm:text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]/20 focus:border-[#ff5a1f] transition-all shadow-sm"
            />
          </div>
          </div>
        </div>

        {sourceTab === "waiting" ? (
          <div className="p-5 space-y-4">
            {waitingBookings.length === 0 ? (
              <div className="text-center py-12 text-gray-500">
                <p className="font-bold text-gray-700 text-sm">No District bookings in the Waiting Area</p>
                <p className="text-xs mt-1">
                  If a District Zomato booking arrives for a closed date or blocked slot, it will wait here for your approval.
                </p>
              </div>
            ) : (
              waitingBookings.map((w) => {
                let parsedItems: any[] = [];
                try {
                  parsedItems = JSON.parse(w.items_json || "[]");
                } catch {}
                const edit = waitingEdits[w.id] || { date: w.event_date, slot: w.time_slot };
                const isBusy = processingWaitingId === w.id;
                return (
                  <div
                    key={w.id}
                    className="p-4 rounded-2xl border-2 border-amber-300 bg-amber-50/40 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-purple-100 text-purple-800 border border-purple-200">
                            DISTRICT ZOMATO
                          </span>
                          <span className="font-mono font-black text-xs bg-white px-2 py-0.5 rounded border border-purple-300 text-purple-900">
                            {w.booking_code}
                          </span>
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-red-100 text-red-800 border border-red-200">
                            {w.reason || "Date/Slot Closed"}
                          </span>
                        </div>
                        <div className="text-sm font-black text-gray-900">
                          {w.customer_name}{" "}
                          <span className="text-xs font-medium text-gray-500">
                            • {w.customer_phone || "No phone"} {w.customer_email ? `• ${w.customer_email}` : ""}
                          </span>
                        </div>
                        <div className="text-xs text-gray-700">
                          {parsedItems.map((it, idx) => (
                            <span key={idx} className="inline-block mr-3 font-semibold">
                              {it.quantity}× {it.ticketName || `Ticket #${it.ticketId}`} (₹{it.itemTotal})
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-lg font-black font-mono text-gray-900">
                          ₹{Number(w.total_amount || 0).toFixed(2)}
                        </div>
                        <div className="text-[10px] font-bold text-emerald-700 uppercase">Paid on District</div>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-amber-200 flex flex-wrap items-end justify-between gap-3">
                      <div className="flex flex-wrap items-end gap-2">
                        <div>
                          <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                            Assign Date
                          </label>
                          <input
                            type="date"
                            value={edit.date}
                            onChange={(e) =>
                              setWaitingEdits((prev) => ({
                                ...prev,
                                [w.id]: { ...edit, date: e.target.value },
                              }))
                            }
                            className="px-2.5 py-1.5 text-xs font-semibold bg-white border border-gray-300 rounded-xl"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                            Assign Slot
                          </label>
                          <select
                            value={edit.slot}
                            onChange={(e) =>
                              setWaitingEdits((prev) => ({
                                ...prev,
                                [w.id]: { ...edit, slot: e.target.value },
                              }))
                            }
                            className="px-2.5 py-1.5 text-xs font-semibold bg-white border border-gray-300 rounded-xl"
                          >
                            <option value={w.time_slot}>{w.time_slot} (Requested)</option>
                            {timeSlots
                              .filter((s) => s.label !== w.time_slot)
                              .map((s) => (
                                <option key={s.id} value={s.label}>
                                  {s.label}
                                </option>
                              ))}
                          </select>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDismissWaiting(w)}
                          className="px-3.5 py-2 rounded-xl text-xs font-bold bg-white border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                        >
                          Dismiss
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleApproveWaiting(w)}
                          className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm disabled:opacity-50 cursor-pointer"
                        >
                          {isBusy ? "Processing..." : "Approve & Create Booking"}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            {/* Table Header matching exact column layout */}
            <thead>
              <tr className="bg-gray-50/80 border-b border-gray-200 text-[11px] font-bold uppercase tracking-wider text-gray-500 select-none">
                <th className="py-4 pl-6 pr-3 w-12 text-center">
                  <button onClick={toggleSelectAll} className="text-gray-400 hover:text-gray-700 transition-colors">
                    {selectedIds.length > 0 && selectedIds.length === filteredOrders.length ? (
                      <CheckSquare className="w-4 h-4 text-[#ff5a1f]" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                  </button>
                </th>
                <th className="py-4 px-4 whitespace-nowrap">ORDER</th>
                <th className="py-4 px-4 whitespace-nowrap">
                  <div className="flex items-center gap-1 cursor-pointer hover:text-gray-700">
                    <span>DATE CREATED</span>
                    <span className="text-xs">↓</span>
                  </div>
                </th>
                <th className="py-4 px-4 whitespace-nowrap">CUSTOMER</th>
                <th className="py-4 px-4 whitespace-nowrap">PAYMENT</th>
                <th className="py-4 px-4 whitespace-nowrap">FULFILLMENT</th>
                <th className="py-4 px-4 whitespace-nowrap">TOTAL</th>
                <th className="py-4 px-4 whitespace-nowrap">ITEMS</th>
                <th className="py-4 pr-6 pl-4 whitespace-nowrap">TAGS</th>
              </tr>
            </thead>

            {/* Table Body */}
            <tbody className="divide-y divide-gray-100 text-gray-700">
              {isLoading ? (
                <tr>
                  <td colSpan={9} className="py-16 text-center text-gray-400">
                    Loading orders...
                  </td>
                </tr>
              ) : filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-16 text-center text-gray-400">
                    No orders found.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order) => {
                  const isSelected = selectedIds.includes(order.primaryId);
                  const isPaid = (order.payment_status || "").toLowerCase() === "paid";
                  const isFulfilled = (order.fulfillment_status || "").toLowerCase() === "fulfilled";
                  const isPartiallyFulfilled = (order.fulfillment_status || "").toLowerCase() === "partially fulfilled";
                  const isNoShow = (order.fulfillment_status || "").toLowerCase() === "no show";
                  const totalFormatted = order.total_amount > 0 ? `₹${order.total_amount.toFixed(2)}` : "₹0.00";

                  return (
                    <tr
                      key={order.orderNumber}
                      onClick={() => router.push(`/admin/bookings/${order.primaryId}`)}
                      className={`hover:bg-gray-50/80 transition-colors cursor-pointer group ${
                        isSelected ? "bg-orange-50/30" : ""
                      }`}
                    >
                      {/* Checkbox */}
                      <td className="py-4 pl-6 pr-3 text-center" onClick={(e) => toggleSelectOne(order.primaryId, e)}>
                        <button className="text-gray-400 group-hover:text-gray-600 transition-colors">
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-[#ff5a1f]" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </td>

                      {/* Order Code */}
                      <td className="py-4 px-4 font-mono font-bold text-gray-900 whitespace-nowrap tracking-tight group-hover:text-[#ff5a1f] transition-colors">
                        <div>{order.orderCode}</div>
                        {((order.tags || "").toLowerCase().includes("[district") ||
                          (order.payment_ref || "").toUpperCase().startsWith("DISTRICT")) && (
                          <div className="mt-1 flex items-center gap-1 flex-wrap">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border bg-purple-100 text-purple-800 border-purple-200 shadow-2xs">
                              DISTRICT ZOMATO
                            </span>
                            {(() => {
                              const m = (order.payment_ref || "").match(/DISTRICT(?:\s+ZOMATO)?:\s*([A-Z0-9_-]+)/i);
                              if (!m) return null;
                              return (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-mono font-black tracking-wider bg-purple-50 text-purple-900 border border-purple-300">
                                  {m[1].toUpperCase()}
                                </span>
                              );
                            })()}
                          </div>
                        )}
                        {order.organization_name && (
                          <div className="mt-1">
                            <span 
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider border shadow-2xs ${
                                (order.organization_type || "").toLowerCase().includes("school") 
                                  ? "bg-blue-100 text-blue-900 border-blue-300"
                                  : (order.organization_type || "").toLowerCase().includes("birthday")
                                    ? "bg-pink-100 text-pink-900 border-pink-300"
                                    : (order.organization_type || "").toLowerCase().includes("corporate")
                                      ? "bg-purple-100 text-purple-900 border-purple-300"
                                      : "bg-indigo-100 text-indigo-900 border-indigo-300"
                              }`}
                              title={`Organisation Reservation: ${order.organization_name}`}
                            >
                              {(order.organization_type || "").toLowerCase().includes("school") ? "🏫" : (order.organization_type || "").toLowerCase().includes("birthday") ? "🎂" : (order.organization_type || "").toLowerCase().includes("corporate") ? "🏢" : "🏛️"} {order.organization_type || "ORG"}
                            </span>
                          </div>
                        )}
                        {order.applied_coupon && order.applied_coupon.toUpperCase() !== "DISTRICT" && (
                          <div className="mt-1">
                            <span 
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-950 border border-amber-300 shadow-2xs"
                              title={`VIP Band Offer Coupon: ${order.applied_coupon}`}
                            >
                              ⭐ VIP BAND: {order.applied_coupon}
                            </span>
                          </div>
                        )}
                        {order.reschedule_count && order.reschedule_count > 0 ? (
                          <div className="mt-1">
                            <span 
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-purple-100 text-purple-900 border border-purple-300 shadow-2xs"
                              title={`Rescheduled ${order.reschedule_count} time${order.reschedule_count > 1 ? 's' : ''}${order.rescheduled_at ? ` • Last on ${formatDateTime(order.rescheduled_at)}` : ''}`}
                            >
                              <RotateCcw className="w-2.5 h-2.5 text-purple-700 stroke-[2.5]" />
                              <span>Rescheduled {order.reschedule_count > 1 ? `(${order.reschedule_count}x)` : ''}</span>
                            </span>
                          </div>
                        ) : null}
                      </td>

                      {/* Date Created */}
                      <td className="py-4 px-4 text-xs text-gray-500 whitespace-nowrap">
                        {formatDateTime(order.created_at)}
                      </td>

                      {/* Customer & Slot Wristbands */}
                      <td className="py-4 px-4 whitespace-nowrap">
                        <div className="font-bold text-gray-900 flex items-center gap-2">
                          <span>{order.customer_name}</span>
                          {order.applied_coupon && order.applied_coupon.toUpperCase() !== "DISTRICT" && (
                            <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-800 border border-amber-300">
                              VIP Band Guest
                            </span>
                          )}
                          {order.advance_notified_at && (
                            <span 
                              className="inline-flex items-center gap-1 text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200"
                              title={`Advance Payment Link sent: ${formatDateTime(order.advance_notified_at)}`}
                            >
                              <BellRing className="w-2.5 h-2.5 text-teal-600" />
                              <span>Notified</span>
                            </span>
                          )}
                        </div>
                        {order.slots.length > 0 && (
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 max-w-xs">
                            {order.slots.map((s, idx) => {
                              const band = getSlotWristbandColor(s.slot, s.color, s.color_name);
                              const badgeStyle = getWristbandBadgeStyle(band.hex);
                              return (
                                <span
                                  key={idx}
                                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-extrabold border"
                                  style={{
                                    backgroundColor: badgeStyle.backgroundColor,
                                    borderColor: badgeStyle.borderColor,
                                    color: badgeStyle.color
                                  }}
                                  title={`Wristband Color: ${band.name}`}
                                >
                                  <span 
                                    className="w-2 h-2 rounded-full border shrink-0"
                                    style={{ 
                                      backgroundColor: band.hex,
                                      borderColor: badgeStyle.dotBorderColor
                                    }}
                                  />
                                  <span>{s.slot}</span>
                                  {s.date && (
                                    <span className="text-[9px] opacity-75 font-normal ml-0.5">
                                      ({s.date.startsWith('2001-') ? s.date.replace('2001-', '2026-') : s.date})
                                    </span>
                                  )}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </td>

                      {/* Payment Badge */}
                      <td className="py-4 px-4 whitespace-nowrap">
                        {order.payment_status?.toLowerCase() === "refunded" ? (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">
                            Refunded
                          </span>
                        ) : isPaid ? (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-green-50 text-green-700 border border-green-200">
                            Paid
                          </span>
                        ) : (
                          <div className="space-y-1">
                            {order.payment_status === "Partially paid" ? (
                              <>
                                <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                  Partially Paid
                                </span>
                                {order.deposit_amount && order.deposit_amount > 0 ? (
                                  <div className="text-[10px] text-amber-800 font-semibold">
                                    Adv: ₹{order.deposit_amount.toLocaleString('en-IN')} (Due: ₹{Math.max(0, order.total_amount - order.deposit_amount).toLocaleString('en-IN')})
                                  </div>
                                ) : null}
                              </>
                            ) : (
                              <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                Unpaid
                              </span>
                            )}
                            {order.fulfillment_status?.toLowerCase() !== "canceled" &&
                              order.fulfillment_status?.toLowerCase() !== "cancelled" &&
                              Math.max(0, Number(order.total_amount || 0) - Number(order.deposit_amount || 0)) > 0 && (
                                <div>
                                  <button
                                    type="button"
                                    disabled={sendingLinkOrderNum === order.orderNumber}
                                    onClick={(e) => handleSendRowPaymentLink(e, order)}
                                    title="Send WhatsApp payment link for remaining amount due"
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs transition-colors disabled:opacity-60 cursor-pointer"
                                  >
                                    {sendingLinkOrderNum === order.orderNumber ? (
                                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                    ) : (
                                      <Send className="w-2.5 h-2.5" />
                                    )}
                                    <span>{sendingLinkOrderNum === order.orderNumber ? "Sending..." : "Send Link"}</span>
                                  </button>
                                </div>
                              )}
                          </div>
                        )}
                      </td>

                      {/* Fulfillment Badge */}
                      <td className="py-4 px-4 whitespace-nowrap">
                        {order.fulfillment_status?.toLowerCase() === "canceled" || order.fulfillment_status?.toLowerCase() === "cancelled" ? (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-red-50 text-red-600 border border-red-200">
                            Canceled
                          </span>
                        ) : isFulfilled ? (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200">
                            Fulfilled
                          </span>
                        ) : isNoShow ? (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300">
                            No Show
                          </span>
                        ) : isPartiallyFulfilled ? (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-sky-50 text-sky-700 border border-sky-200">
                            Partially Fulfilled
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-orange-50 text-orange-700 border border-orange-200">
                            Unfulfilled
                          </span>
                        )}
                      </td>

                      {/* Total */}
                      <td className="py-4 px-4 font-bold text-gray-900 whitespace-nowrap">
                        {totalFormatted}
                      </td>

                      {/* Items */}
                      <td className="py-4 px-4 whitespace-nowrap text-xs font-bold text-gray-600">
                        <span className="inline-flex items-center gap-1" title={order.items.map(i => `${i.quantity}x ${i.ticket_name}`).join(", ")}>
                          <span>{order.total_quantity}</span>
                          <span className="text-[10px] text-gray-400">v</span>
                        </span>
                      </td>

                      {/* Tags */}
                      <td className="py-4 pr-6 pl-4 whitespace-nowrap text-xs text-gray-500">
                        {order.tags ? (
                          <span className="bg-gray-100 text-gray-700 px-2.5 py-1 rounded-md text-xs font-semibold">
                            {order.tags}
                          </span>
                        ) : (
                          <span className="text-gray-300">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        )}
      </div>
    </div>
  );
}

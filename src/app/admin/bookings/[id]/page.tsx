"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  fetchBookingByIdAction,
  fetchBookingsByOrderNumberAction,
  updateBookingStatusAction,
  updateBookingPaymentRefAction,
  approveWaitingListOrderAction,
  toggleOrderReconciledAction,
  updateBookingTagsAction,
  updateBookingWristbandNumberAction,
  cancelBookingAction,
  issueRefundAction,
  fetchAvailableAddonsAction,
  addAddonToOrderAction,
  removeOrderItemAction,
  upgradeBookingItemAction,
  updateBookingScheduleAndContactAction,
  clearBookingRescheduleAction,
  fetchTicketsAction,
  fetchCouponDetailsAction,
  fetchTimeSlotsAction,
  fetchSimulatorListAction,
  fetchTakenSimulatorSlotsAction,
  updateBookingSimulatorAction
} from "@/app/actions/tickets";
import { getSubcategoryBandsAction } from "@/app/actions/color-inventory";
import { formatOrderNumber, formatDateTime, parseDistrictBillingBreakdown } from "@/lib/order-utils";
import { getSlotWristbandColor, getWristbandBadgeStyle } from "@/lib/slotColors";
import { createAndSendRescheduleLinkAction } from "@/app/actions/reschedule";
import { hasUserPermission } from "@/lib/permissions";
import { ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, Edit2, Check, User, CreditCard, Tag, X, Building2, Printer, Sparkles, GraduationCap, PartyPopper, Briefcase, Flag, Users, Send, ExternalLink, Loader2, Plus, Trash2, Calendar, Clock, ArrowUpCircle, Phone, Mail, RotateCcw, Gamepad2 } from "lucide-react";
import Link from "next/link";
import { SimPerkBadgeList, parseSimPerkDisplay } from "@/components/SimPerkBadgeList";

const BASE_30MIN_SIM_SLOTS: { label: string; startHour: number }[] = [
  { label: "11AM-11:30AM", startHour: 11.0 },
  { label: "11:30AM-12PM", startHour: 11.5 },
  { label: "12PM-12:30PM", startHour: 12.0 },
  { label: "12:30PM-1PM", startHour: 12.5 },
  { label: "1PM-1:30PM", startHour: 13.0 },
  { label: "1:30PM-2PM", startHour: 13.5 },
  { label: "2PM-2:30PM", startHour: 14.0 },
  { label: "2:30PM-3PM", startHour: 14.5 },
  { label: "3PM-3:30PM", startHour: 15.0 },
  { label: "3:30PM-4PM", startHour: 15.5 },
  { label: "4PM-4:30PM", startHour: 16.0 },
  { label: "4:30PM-5PM", startHour: 16.5 },
  { label: "5PM-5:30PM", startHour: 17.0 },
  { label: "5:30PM-6PM", startHour: 17.5 },
  { label: "6PM-6:30PM", startHour: 18.0 },
  { label: "6:30PM-7PM", startHour: 18.5 },
  { label: "7PM-7:30PM", startHour: 19.0 },
  { label: "7:30PM-8PM", startHour: 19.5 },
  { label: "8PM-8:30PM", startHour: 20.0 },
  { label: "8:30PM-9PM", startHour: 20.5 },
  { label: "9PM-9:30PM", startHour: 21.0 },
  { label: "9:30PM-10PM", startHour: 21.5 }
];

const getPassEndHour = (passSlot: string): number => {
  if (!passSlot) return 0;
  const parts = passSlot.split("-");
  if (parts.length < 2) return 0;
  const end = parts[1].trim().toUpperCase();
  const isPM = end.includes("PM");
  const clean = end.replace(/AM|PM/g, "").trim();
  let h = parseInt(clean, 10);
  if (isNaN(h)) return 0;
  if (isPM && h !== 12) h += 12;
  if (!isPM && h === 12) h = 0;
  return h;
};

const getAvailableSimulatorSlots = (visitSlot?: string, showAll = false): { label: string; startHour: number }[] => {
  if (showAll || !visitSlot) return BASE_30MIN_SIM_SLOTS;
  const endHour = getPassEndHour(visitSlot);
  if (endHour <= 0) return BASE_30MIN_SIM_SLOTS;
  const filtered = BASE_30MIN_SIM_SLOTS.filter(s => s.startHour >= endHour);
  return filtered.length > 0 ? filtered : BASE_30MIN_SIM_SLOTS.slice(-4);
};

interface EditingBandState {
  id: number;
  type: 'slot' | 'category';
}

export default function OrderDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = Number(params?.id);

  const [booking, setBooking] = useState<any>(null);
  const [orderItems, setOrderItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionMenuOpen, setActionMenuOpen] = useState(false);
  const [paymentMenuOpen, setPaymentMenuOpen] = useState(false);
  const [sessionUser, setSessionUser] = useState<any>(null);
  const [subcategoryBands, setSubcategoryBands] = useState<any[]>([]);

  // Tags and Transaction ID editing
  const [isEditingTags, setIsEditingTags] = useState(false);
  const [tagsInput, setTagsInput] = useState("");
  const [isEditingPaymentRef, setIsEditingPaymentRef] = useState(false);
  const [paymentRefInput, setPaymentRefInput] = useState("");
  const [isSavingRef, setIsSavingRef] = useState(false);

  // Wristband Number editing per item (supports 'slot' and 'category')
  const [editingBand, setEditingBand] = useState<EditingBandState | null>(null);
  const [bandInputs, setBandInputs] = useState<string[]>([]);
  const [isSavingBand, setIsSavingBand] = useState(false);
  const [bandAssignError, setBandAssignError] = useState<string | null>(null);

  // Advance Payment Notification State
  const [isSendingAdvance, setIsSendingAdvance] = useState(false);
  const [isApprovingWaiting, setIsApprovingWaiting] = useState(false);
  const [advanceStatusMsg, setAdvanceStatusMsg] = useState<{ type: "success" | "error"; text: string; paymentUrl?: string; waDirectUrl?: string } | null>(null);

  // Add Add-on / Activity State
  const [isAddAddonModalOpen, setIsAddAddonModalOpen] = useState(false);
  const [addonApplyCoupon, setAddonApplyCoupon] = useState(true);
  const [availableAddons, setAvailableAddons] = useState<any[]>([]);
  const [selectedAddonId, setSelectedAddonId] = useState<number | string>("");
  const [addonQuantity, setAddonQuantity] = useState<number>(2);
  const [isSubmittingAddon, setIsSubmittingAddon] = useState(false);
  const [addonError, setAddonError] = useState<string | null>(null);
  const [isDeletingItemId, setIsDeletingItemId] = useState<number | null>(null);

  // Upgrade Package State
  const [isUpgradeModalOpen, setIsUpgradeModalOpen] = useState(false);
  const [upgradingItem, setUpgradingItem] = useState<any | null>(null);
  const [upgradeTicketsList, setUpgradeTicketsList] = useState<any[]>([]);
  const [targetUpgradeTicketId, setTargetUpgradeTicketId] = useState<number | string>("");
  const [isSubmittingUpgrade, setIsSubmittingUpgrade] = useState(false);
  const [upgradeError, setUpgradeError] = useState<string | null>(null);

  // Upgrade Payment State
  const [upgradeQty, setUpgradeQty] = useState<number>(1);
  const [upgradePaymentAction, setUpgradePaymentAction] = useState<'due' | 'link' | 'complimentary' | 'downgrade'>('due');
  const [upgradeDiffAmount, setUpgradeDiffAmount] = useState<string>("0");
  const [upgradePaymentMode, setUpgradePaymentMode] = useState<'UPI' | 'Cash' | 'Card'>('UPI');
  const [upgradePaymentRef, setUpgradePaymentRef] = useState<string>("");
  const [upgradeSendWhatsApp, setUpgradeSendWhatsApp] = useState<boolean>(true);
  const [upgradeLinkResult, setUpgradeLinkResult] = useState<{
    paymentUrl: string;
    waMeUrl?: string;
    amount: number;
    waAutoSent?: boolean;
  } | null>(null);
  const [upgradeLinkCopied, setUpgradeLinkCopied] = useState<boolean>(false);
  const [upgradeAppliedCoupon, setUpgradeAppliedCoupon] = useState<{
    code: string;
    discount_type: 'percentage' | 'flat';
    value: number;
  } | null>(null);

  // VIP Simulator Perk state for Upgrade & item assignment
  const [availableSimulators, setAvailableSimulators] = useState<Array<{ id: number | string; name: string; category?: string }>>([]);
  const [takenSimSlotsMap, setTakenSimSlotsMap] = useState<Record<string, string[]>>({});
  const [loadingTakenSlots, setLoadingTakenSlots] = useState(false);
  const [upgradeSimChoice, setUpgradeSimChoice] = useState<'now' | 'later'>('now');
  const [upgradeSimSelections, setUpgradeSimSelections] = useState<Array<{ simName: string; simSlot: string }>>([]);
  const [showAllUpgradeSlots, setShowAllUpgradeSlots] = useState(false);

  // Dedicated Simulator Modal state
  const [isSimModalOpen, setIsSimModalOpen] = useState(false);
  const [simModalItem, setSimModalItem] = useState<any | null>(null);
  const [simModalChoice, setSimModalChoice] = useState<'assign' | 'pending' | 'clear'>('assign');
  const [simModalSelections, setSimModalSelections] = useState<Array<{ simName: string; simSlot: string }>>([]);
  const [showAllSimModalSlots, setShowAllSimModalSlots] = useState(false);
  const [isSubmittingSimModal, setIsSubmittingSimModal] = useState(false);
  const [simModalError, setSimModalError] = useState<string | null>(null);

  // Reschedule (Date & Slot) State
  const [isRescheduleModalOpen, setIsRescheduleModalOpen] = useState(false);
  const [rescheduleTargetItem, setRescheduleTargetItem] = useState<any | null>(null);
  const [rescheduleScope, setRescheduleScope] = useState<'order' | 'item'>('order');
  const [rescheduleDate, setRescheduleDate] = useState<string>("");
  const [calMonthDate, setCalMonthDate] = useState<Date>(() => new Date());
  const [rescheduleTimeSlot, setRescheduleTimeSlot] = useState<string>("");
  const [availableTimeSlots, setAvailableTimeSlots] = useState<any[]>([]);
  const [isSubmittingReschedule, setIsSubmittingReschedule] = useState(false);
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);
  const [isClearingReschedule, setIsClearingReschedule] = useState(false);

  // Contact Details Edit State
  const [isEditingContact, setIsEditingContact] = useState(false);
  const [contactNameInput, setContactNameInput] = useState<string>("");
  const [contactPhoneInput, setContactPhoneInput] = useState<string>("");
  const [contactEmailInput, setContactEmailInput] = useState<string>("");
  const [isSavingContact, setIsSavingContact] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);

  // Refund Modal State
  const [refundModalOpen, setRefundModalOpen] = useState(false);
  const [refundType, setRefundType] = useState<'full' | 'partial'>('full');
  const [customRefundAmount, setCustomRefundAmount] = useState<string>('');
  const [refundMethod, setRefundMethod] = useState<'icici' | 'manual'>('manual');
  const [refundReason, setRefundReason] = useState('');
  const [cancelBookingOnRefund, setCancelBookingOnRefund] = useState(true);
  const [isRefunding, setIsRefunding] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);
  const [refundSuccessMsg, setRefundSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    getSubcategoryBandsAction()
      .then((res) => {
        if (res?.success && res.data) {
          setSubcategoryBands(res.data);
        }
      })
      .catch((err) => console.error("Failed to load subcategory bands:", err));
  }, []);

  const matchSubcategoryBand = (ticketName: string) => {
    if (!ticketName || !subcategoryBands || subcategoryBands.length === 0) return undefined;
    const clean = (s: string) => s.toLowerCase().replace(/[_\s-]+/g, '');
    const target = clean(ticketName);
    return subcategoryBands.find((b) => clean(b.category_name) === target);
  };

  const handleStartEditBand = (item: any, type: 'slot' | 'category' = 'slot') => {
    const qty = Math.max(1, item.quantity || 1);
    const rawCodes = type === 'category' ? (item.category_wristband_number || "") : (item.wristband_number || "");
    const existing = rawCodes
      .split(/[\s,]+/)
      .map((s: string) => s.trim())
      .filter(Boolean);

    // Initialize inputs matching quantity
    const initialInputs: string[] = [];
    for (let i = 0; i < qty; i++) {
      initialInputs.push(existing[i] || "");
    }
    setEditingBand({ id: item.id, type });
    setBandInputs(initialInputs);
    setBandAssignError(null);
  };

  const handleSaveWristbandNumber = async (item: any, type: 'slot' | 'category' = 'slot') => {
    setIsSavingBand(true);
    setBandAssignError(null);
    try {
      const combinedCodes = bandInputs
        .map(b => b.trim())
        .filter(Boolean)
        .join(", ");

      if (type === 'category') {
        const catBand = matchSubcategoryBand(item.ticket_name);
        const res = await updateBookingWristbandNumberAction(item.id, combinedCodes, {
          color_hex: catBand?.color_hex,
          color_name: catBand?.color_name,
          category: catBand?.category_name || item.ticket_name,
          band_type: 'category'
        });

        if (!res.success) {
          setBandAssignError(res.error || "Failed to assign ticket wristband.");
          return;
        }
      } else {
        const bandColor = getSlotWristbandColor(item.time_slot, item.slot_color, item.slot_color_name);

        const res = await updateBookingWristbandNumberAction(item.id, combinedCodes, {
          color_hex: bandColor.hex,
          color_name: bandColor.name,
          band_type: 'slot'
        });

        if (!res.success) {
          setBandAssignError(res.error || "Failed to assign slot wristband.");
          return;
        }
      }

      setEditingBand(null);
      setBandAssignError(null);
      await loadBooking();
    } catch (e: any) {
      console.error(e);
      setBandAssignError(e.message || "Failed to assign wristband.");
    } finally {
      setIsSavingBand(false);
    }
  };


  const loadBooking = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const data: any = await fetchBookingByIdAction(id);
      if (data) {
        setBooking(data);
        if (data.tags) setTagsInput(data.tags);
        if (data.payment_ref) setPaymentRefInput(data.payment_ref);
        setContactNameInput(data.customer_name || "");
        setContactPhoneInput(data.customer_phone || "");
        setContactEmailInput(data.customer_email || "");
        const orderNum = data.order_number || data.id;
        const allItems: any[] = await fetchBookingsByOrderNumberAction(orderNum);
        setOrderItems(allItems && allItems.length > 0 ? allItems : [data]);
      } else {
        setBooking(null);
        setOrderItems([]);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenAddAddonModal = async () => {
    setIsAddAddonModalOpen(true);
    setAddonError(null);
    try {
      const addons = await fetchAvailableAddonsAction();
      setAvailableAddons(addons || []);
      if (addons && addons.length > 0) {
        // Prefer excavator if available, otherwise first item
        const exc = addons.find((a: any) => a.name && a.name.toUpperCase().includes("EXCAVATOR"));
        setSelectedAddonId(exc ? exc.id : addons[0].id);
      }
    } catch (err) {
      console.error("Failed to load addons:", err);
    }
  };

  const handleAddAddonSubmit = async () => {
    if (!selectedAddonId) {
      setAddonError("Please select an add-on activity.");
      return;
    }
    setIsSubmittingAddon(true);
    setAddonError(null);
    try {
      const targetOrderNum = booking.order_number || booking.id;
      const res = await addAddonToOrderAction({
        orderNumber: targetOrderNum,
        ticketId: Number(selectedAddonId),
        quantity: addonQuantity,
        applyCoupon: addonApplyCoupon
      });
      if (!res.success) {
        setAddonError(res.error || "Failed to add add-on.");
        return;
      }
      setIsAddAddonModalOpen(false);
      await loadBooking();
    } catch (err: any) {
      setAddonError(err.message || "Failed to add add-on.");
    } finally {
      setIsSubmittingAddon(false);
    }
  };

  const handleRemoveItem = async (itemId: number, ticketName?: string) => {
    if (!window.confirm(`Delete "${ticketName ? ticketName.replace('_', ' ') : 'this product'}" from this order? This will remove it and update the order total.`)) return;
    setIsDeletingItemId(itemId);
    try {
      const targetOrderNum = booking.order_number || booking.id;
      const res = await removeOrderItemAction(itemId, targetOrderNum);
      if (!res.success) {
        alert(res.error || "Failed to delete item.");
        return;
      }
      await loadBooking();
    } catch (err: any) {
      alert(err.message || "Failed to delete item.");
    } finally {
      setIsDeletingItemId(null);
    }
  };

  const loadTakenSlotsForSim = async (simName: string, date: string) => {
    if (!simName || !date) return;
    const cacheKey = `${simName}_${date}`;
    if (takenSimSlotsMap[cacheKey]) return;
    try {
      setLoadingTakenSlots(true);
      const taken = await fetchTakenSimulatorSlotsAction(simName, date);
      setTakenSimSlotsMap(prev => ({ ...prev, [cacheKey]: taken }));
    } catch (err) {
      console.error("Error fetching taken simulator slots:", err);
    } finally {
      setLoadingTakenSlots(false);
    }
  };

  // Helper to filter simulator rigs strictly to a ticket's allowed_simulators list
  const getAllowedSimulatorsForTicket = (ticket?: any) => {
    const rawAllowed = ticket?.allowed_simulators;
    if (!rawAllowed || typeof rawAllowed !== "string" || !rawAllowed.trim()) {
      return availableSimulators;
    }
    try {
      const parsed = JSON.parse(rawAllowed);
      if (Array.isArray(parsed)) {
        const allowSet = new Set(parsed.map((n: any) => String(n).trim().toLowerCase()));
        return availableSimulators.filter(s => allowSet.has(s.name.trim().toLowerCase()));
      }
    } catch {}
    return availableSimulators;
  };

  // Synchronize upgradeSimSelections length & allowed simulator rigs when target upgrade ticket changes
  useEffect(() => {
    if (!isUpgradeModalOpen || !upgradingItem || !targetUpgradeTicketId) return;
    const selectedTarget = upgradeTicketsList.find(t => t.id === Number(targetUpgradeTicketId));
    if (!selectedTarget) return;

    const isTargetVip = Boolean(
      selectedTarget.has_simulator_perk === 1 || 
      (selectedTarget.name && selectedTarget.name.toUpperCase().includes("VIP_PARTICIPANT"))
    );
    if (!isTargetVip) return;

    const allowedSims = getAllowedSimulatorsForTicket(selectedTarget);
    const allowedNameSet = new Set(allowedSims.map(s => s.name.trim().toLowerCase()));
    const perkDuration = selectedTarget.perk_duration_mins || (selectedTarget.name.toUpperCase().includes("VIP_PARTICIPANT") ? 60 : 30);
    const requiredSlotsPerTicket = perkDuration >= 60 ? Math.floor(perkDuration / 30) : 1;
    const maxQty = Math.max(1, upgradingItem.quantity || 1);
    const qty = Math.min(maxQty, Math.max(1, upgradeQty || 1));
    const totalNeeded = qty * requiredSlotsPerTicket;
    const defaultSimName = allowedSims[0]?.name || "";
    const itemDate = upgradingItem.booking_date || booking?.booking_date || new Date().toISOString().split("T")[0];

    setUpgradeSimSelections(prev => {
      const next = [...prev];
      while (next.length < totalNeeded) {
        next.push({ simName: defaultSimName, simSlot: "" });
      }
      const sliced = next.slice(0, totalNeeded).map(s => {
        if (allowedSims.length > 0 && (!s.simName || !allowedNameSet.has(s.simName.trim().toLowerCase()))) {
          return { simName: defaultSimName, simSlot: "" };
        }
        return s;
      });
      const changed =
        sliced.length !== prev.length ||
        sliced.some((s, i) => s.simName !== prev[i]?.simName || s.simSlot !== prev[i]?.simSlot);
      if (!changed) return prev;
      sliced.forEach(s => {
        if (s.simName) loadTakenSlotsForSim(s.simName, itemDate);
      });
      return sliced;
    });
  }, [targetUpgradeTicketId, isUpgradeModalOpen, upgradingItem, upgradeTicketsList, availableSimulators, booking?.booking_date, upgradeQty]);

  // Auto-calculate upgrade price difference when target ticket or upgradeQty changes (with coupon carryover)
  useEffect(() => {
    if (!isUpgradeModalOpen || !upgradingItem || !targetUpgradeTicketId) return;
    const selectedTarget = upgradeTicketsList.find(t => t.id === Number(targetUpgradeTicketId));
    if (!selectedTarget) return;
    const maxQty = Math.max(1, upgradingItem.quantity || 1);
    const qty = Math.min(maxQty, Math.max(1, upgradeQty || 1));
    const targetStandardTotal = Math.round(Number(selectedTarget.price || 0) * qty * 1.18);
    let discountedTargetTotal = targetStandardTotal;
    if (upgradeAppliedCoupon) {
      if (upgradeAppliedCoupon.discount_type === 'percentage') {
        discountedTargetTotal = Math.max(0, Math.round(targetStandardTotal * (1 - upgradeAppliedCoupon.value / 100)));
      } else {
        discountedTargetTotal = Math.max(0, Math.round(targetStandardTotal - upgradeAppliedCoupon.value));
      }
    }
    const currentTotalFull = Number(upgradingItem.total_amount || 0);
    const portionOriginalTotal = qty < maxQty
      ? Math.round((currentTotalFull / maxQty) * qty)
      : currentTotalFull;
    const rawDiff = discountedTargetTotal - portionOriginalTotal;
    if (rawDiff < 0) {
      setUpgradeDiffAmount(String(Math.abs(rawDiff)));
      setUpgradePaymentAction('downgrade');
    } else {
      setUpgradeDiffAmount(String(rawDiff));
      setUpgradePaymentAction(rawDiff > 0 ? 'due' : 'complimentary');
    }
  }, [targetUpgradeTicketId, isUpgradeModalOpen, upgradingItem, upgradeTicketsList, upgradeAppliedCoupon, upgradeQty]);

  // Upgrade Handlers
  const handleOpenUpgradeModal = async (item: any) => {
    setUpgradingItem(item);
    setUpgradeQty(1);
    setUpgradeError(null);
    setUpgradeSimChoice("now");
    setShowAllUpgradeSlots(false);
    setUpgradeLinkResult(null);
    setUpgradeLinkCopied(false);
    setUpgradePaymentRef("");
    setUpgradePaymentMode("UPI");
    setUpgradeSendWhatsApp(true);
    setUpgradeAppliedCoupon(null);
    setUpgradePaymentAction('due');
    setIsUpgradeModalOpen(true);
    try {
      const couponCode = item.applied_coupon || booking?.applied_coupon || "";
      const [allTickets, simList, couponData] = await Promise.all([
        fetchTicketsAction(),
        availableSimulators.length > 0 ? Promise.resolve(availableSimulators) : fetchSimulatorListAction(),
        couponCode ? fetchCouponDetailsAction(couponCode) : Promise.resolve(null)
      ]);
      if (couponData) {
        setUpgradeAppliedCoupon(couponData);
      }

      if (simList && simList.length > 0) {
        setAvailableSimulators(simList);
      }

      const validTargets = (allTickets || []).filter(
        (t: any) => t.id !== item.ticket_id && t.active && !t.is_addon && !t.name.toUpperCase().includes("ORGANISATION")
      );
      setUpgradeTicketsList(validTargets);
      let targetTicket: any = null;
      if (validTargets.length > 0) {
        const higher = validTargets.find((t: any) => Number(t.price) > Number(item.ticket_price || 0));
        targetTicket = higher ? higher : validTargets[0];
        setTargetUpgradeTicketId(targetTicket.id);
      }

      // Initialize simulator selections based on perk duration (VIP Participant = 60 mins -> 2 sessions per person)
      const isTargetVip = targetTicket ? Boolean(targetTicket.has_simulator_perk === 1 || (targetTicket.name && targetTicket.name.toUpperCase().includes("VIP_PARTICIPANT"))) : false;
      const perkDuration = isTargetVip ? (targetTicket?.perk_duration_mins || (targetTicket?.name?.toUpperCase().includes("VIP_PARTICIPANT") ? 60 : 30)) : 30;
      const requiredSlotsPerTicket = perkDuration >= 60 ? Math.floor(perkDuration / 30) : 1;
      const qty = Math.max(1, item.quantity || 1);
      const totalSlotsNeeded = qty * requiredSlotsPerTicket;
      const defaultSimName = simList?.[0]?.name || "Flight Sim Pro (Airbus Edition)";
      const itemDate = item.booking_date || booking?.booking_date || new Date().toISOString().split("T")[0];

      const existing = parseSimPerkDisplay(item.simulator_name, item.simulator_slot);
      const initialSelections: Array<{ simName: string; simSlot: string }> = [];
      for (let i = 0; i < totalSlotsNeeded; i++) {
        const ex = existing[i];
        const sName = (ex && ex.simulatorName && !ex.simulatorName.toLowerCase().includes("pending") && !ex.simulatorName.toLowerCase().includes("simulator")) ? ex.simulatorName : defaultSimName;
        const sSlot = (ex && ex.slotLabel && !ex.slotLabel.toLowerCase().includes("pending")) ? ex.slotLabel : "";
        initialSelections.push({ simName: sName, simSlot: sSlot });
        loadTakenSlotsForSim(sName, itemDate);
      }
      setUpgradeSimSelections(initialSelections);
    } catch (err) {
      console.error("Failed to load tickets for upgrade:", err);
    }
  };

  const handleConfirmUpgrade = async () => {
    if (!upgradingItem || !targetUpgradeTicketId) {
      setUpgradeError("Please select a target ticket package to upgrade to.");
      return;
    }
    setIsSubmittingUpgrade(true);
    setUpgradeError(null);
    try {
      const selectedTarget = upgradeTicketsList.find(t => t.id === Number(targetUpgradeTicketId));
      const isTargetVip = selectedTarget ? Boolean(selectedTarget.has_simulator_perk || (selectedTarget.name && selectedTarget.name.toUpperCase().includes("VIP_PARTICIPANT"))) : false;
      const perkDuration = isTargetVip ? (selectedTarget?.perk_duration_mins || (selectedTarget?.name?.toUpperCase().includes("VIP_PARTICIPANT") ? 60 : 30)) : 30;
      const requiredSlotsPerTicket = perkDuration >= 60 ? Math.floor(perkDuration / 30) : 1;
      const maxQty = Math.max(1, upgradingItem.quantity || 1);
      const effectiveUpgradeQty = Math.min(maxQty, Math.max(1, upgradeQty || 1));

      let simNameToSend: string | null | undefined = undefined;
      let simSlotToSend: string | null | undefined = undefined;

      if (isTargetVip) {
        if (upgradeSimChoice === "later") {
          simNameToSend = "Pending Desk Assignment";
          simSlotToSend = "Slot Pending";
        } else {
          const missing = upgradeSimSelections.some(s => !s.simName || !s.simSlot);
          if (missing) {
            setUpgradeError(`Please select both a simulator machine and a 30-min time slot for all ${upgradeSimSelections.length > 1 ? `${upgradeSimSelections.length} sessions` : 'participants'}, or choose 'Assign Later at Reception'.`);
            setIsSubmittingUpgrade(false);
            return;
          }
          if (upgradeSimSelections.length === 1) {
            simNameToSend = upgradeSimSelections[0].simName;
            simSlotToSend = upgradeSimSelections[0].simSlot;
          } else {
            simNameToSend = upgradeSimSelections.map((s, i) => {
              const pNum = Math.floor(i / requiredSlotsPerTicket) + 1;
              return effectiveUpgradeQty > 1 ? `#${i + 1} (P${pNum}): ${s.simName}` : `#${i + 1}: ${s.simName}`;
            }).join(" | ");
            simSlotToSend = upgradeSimSelections.map((s, i) => {
              const pNum = Math.floor(i / requiredSlotsPerTicket) + 1;
              return effectiveUpgradeQty > 1 
                ? `#${i + 1} (P${pNum} - ${s.simName}): ${s.simSlot}` 
                : `#${i + 1} (${s.simName}): ${s.simSlot}`;
            }).join(" • ");
          }
        }
      }

      const parsedDiff = Math.max(0, Number(upgradeDiffAmount) || 0);
      if (upgradePaymentAction !== 'complimentary' && parsedDiff <= 0) {
        setUpgradeError(
          upgradePaymentAction === 'downgrade'
            ? "Price reduction must be greater than ₹0, or select 'No Price Change (₹0)'."
            : "Extra payment amount must be greater than ₹0, or select 'Complimentary (₹0)'."
        );
        setIsSubmittingUpgrade(false);
        return;
      }

      const targetOrderNum = booking.order_number || booking.id;
      const res: any = await upgradeBookingItemAction({
        orderNumber: targetOrderNum,
        bookingItemId: upgradingItem.id,
        targetTicketId: Number(targetUpgradeTicketId),
        upgradeQuantity: effectiveUpgradeQty,
        paymentConfirmed: false,
        paymentAction: upgradePaymentAction,
        customDiffAmount: upgradePaymentAction === 'complimentary' ? 0 : parsedDiff,
        sendWhatsApp: upgradePaymentAction === 'link' ? upgradeSendWhatsApp : false,
        simulatorName: simNameToSend,
        simulatorSlot: simSlotToSend
      });

      if (!res.success) {
        setUpgradeError(res.error || "Failed to process upgrade.");
        return;
      }

      await loadBooking();

      if (res.paymentLink) {
        setUpgradeLinkResult(res.paymentLink);
      } else {
        setIsUpgradeModalOpen(false);
        setUpgradingItem(null);
      }
    } catch (err: any) {
      setUpgradeError(err.message || "Failed to process upgrade.");
    } finally {
      setIsSubmittingUpgrade(false);
    }
  };

  // Dedicated Simulator Allocation Handlers
  const handleOpenSimModal = async (item: any) => {
    setSimModalItem(item);
    setSimModalError(null);
    setSimModalChoice("assign");
    setShowAllSimModalSlots(false);
    setIsSimModalOpen(true);
    try {
      let simList = availableSimulators;
      if (!simList || simList.length === 0) {
        simList = await fetchSimulatorListAction();
        setAvailableSimulators(simList);
      }
      const isVip = Boolean(item.ticket_name && item.ticket_name.toUpperCase().includes("VIP_PARTICIPANT")) || item.has_simulator_perk === 1;
      const perkDuration = isVip ? (item.perk_duration_mins || (item.ticket_name?.toUpperCase().includes("VIP_PARTICIPANT") ? 60 : 30)) : 30;
      const requiredSlotsPerTicket = perkDuration >= 60 ? Math.floor(perkDuration / 30) : 1;
      const qty = Math.max(1, item.quantity || 1);
      const totalNeeded = qty * requiredSlotsPerTicket;
      const defaultSimName = simList?.[0]?.name || "Flight Sim Pro (Airbus Edition)";
      const itemDate = item.booking_date || booking?.booking_date || new Date().toISOString().split("T")[0];

      const existing = parseSimPerkDisplay(item.simulator_name, item.simulator_slot);
      const initial: Array<{ simName: string; simSlot: string }> = [];
      for (let i = 0; i < totalNeeded; i++) {
        const ex = existing[i];
        const sName = (ex && ex.simulatorName && !ex.simulatorName.toLowerCase().includes("pending") && !ex.simulatorName.toLowerCase().includes("simulator")) ? ex.simulatorName : defaultSimName;
        const sSlot = (ex && ex.slotLabel && !ex.slotLabel.toLowerCase().includes("pending")) ? ex.slotLabel : "";
        initial.push({ simName: sName, simSlot: sSlot });
        loadTakenSlotsForSim(sName, itemDate);
      }
      setSimModalSelections(initial);
    } catch (err: any) {
      console.error("Failed to prepare simulator modal:", err);
      setSimModalError(err.message || "Failed to load simulator data");
    }
  };

  const handleConfirmSimModal = async () => {
    if (!simModalItem) return;
    setIsSubmittingSimModal(true);
    setSimModalError(null);
    try {
      const targetOrderNum = booking.order_number || booking.id;
      let simNameToSend: string | null = null;
      let simSlotToSend: string | null = null;

      if (simModalChoice === 'clear') {
        simNameToSend = null;
        simSlotToSend = null;
      } else if (simModalChoice === 'pending') {
        simNameToSend = "Pending Desk Assignment";
        simSlotToSend = "Slot Pending";
      } else {
        const isVip = Boolean(simModalItem.ticket_name && simModalItem.ticket_name.toUpperCase().includes("VIP_PARTICIPANT")) || simModalItem.has_simulator_perk === 1;
        const perkDuration = isVip ? (simModalItem.perk_duration_mins || (simModalItem.ticket_name?.toUpperCase().includes("VIP_PARTICIPANT") ? 60 : 30)) : 30;
        const requiredSlotsPerTicket = perkDuration >= 60 ? Math.floor(perkDuration / 30) : 1;
        const itemQty = Math.max(1, simModalItem.quantity || 1);

        const missing = simModalSelections.some(s => !s.simName || !s.simSlot);
        if (missing) {
          setSimModalError(`Please select both a simulator machine and a 30-min time slot for all ${simModalSelections.length > 1 ? `${simModalSelections.length} sessions` : 'participants'}, or select 'Mark as Pending'.`);
          setIsSubmittingSimModal(false);
          return;
        }
        if (simModalSelections.length === 1) {
          simNameToSend = simModalSelections[0].simName;
          simSlotToSend = simModalSelections[0].simSlot;
        } else {
          simNameToSend = simModalSelections.map((s, i) => {
            const pNum = Math.floor(i / requiredSlotsPerTicket) + 1;
            return itemQty > 1 ? `#${i + 1} (P${pNum}): ${s.simName}` : `#${i + 1}: ${s.simName}`;
          }).join(" | ");
          simSlotToSend = simModalSelections.map((s, i) => {
            const pNum = Math.floor(i / requiredSlotsPerTicket) + 1;
            return itemQty > 1 
              ? `#${i + 1} (P${pNum} - ${s.simName}): ${s.simSlot}` 
              : `#${i + 1} (${s.simName}): ${s.simSlot}`;
          }).join(" • ");
        }
      }

      const res = await updateBookingSimulatorAction({
        orderNumber: targetOrderNum,
        bookingItemId: simModalItem.id,
        simulatorName: simNameToSend,
        simulatorSlot: simSlotToSend
      });

      if (!res.success) {
        setSimModalError(res.error || "Failed to update simulator slot.");
        return;
      }

      setIsSimModalOpen(false);
      setSimModalItem(null);
      await loadBooking();
    } catch (err: any) {
      setSimModalError(err.message || "Failed to update simulator slot.");
    } finally {
      setIsSubmittingSimModal(false);
    }
  };

  // Helper: Normalize date string to YYYY-MM-DD for native HTML5 date picker
  const toStandardDateInput = (val: string | null | undefined): string => {
    if (!val) return new Date().toISOString().split("T")[0];
    let trimmed = val.trim();
    const currentYear = new Date().getFullYear();
    // Auto-correct accidental 2001 to current year
    if (trimmed.startsWith('2001-')) {
      trimmed = trimmed.replace('2001-', `${currentYear}-`);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const yr = parseInt(trimmed.slice(0, 4));
      if (yr < 2024) {
        trimmed = `${currentYear}${trimmed.slice(4)}`;
      }
      return trimmed;
    }
    const dmyMatch = trimmed.match(/^(\d{1,2})[-/]([A-Za-z]{3}|\d{1,2})[-/](\d{2,4})$/);
    if (dmyMatch) {
      let [, day, mon, yr] = dmyMatch;
      if (yr.length === 2) yr = `20${yr}`;
      if (parseInt(yr) < 2024) yr = String(currentYear);
      const dateObj = new Date(`${mon} ${day}, ${yr}`);
      if (!isNaN(dateObj.getTime())) {
        let y = dateObj.getFullYear();
        if (y < 2024) y = currentYear;
        const m = String(dateObj.getMonth() + 1).padStart(2, '0');
        const d = String(dateObj.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
      }
    }
    const parsed = new Date(trimmed);
    if (!isNaN(parsed.getTime())) {
      let y = parsed.getFullYear();
      if (y < 2024) y = currentYear;
      const m = String(parsed.getMonth() + 1).padStart(2, '0');
      const d = String(parsed.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    return new Date().toISOString().split("T")[0];
  };

  // Reschedule Handlers
  const handleOpenRescheduleModal = async (item?: any) => {
    setRescheduleTargetItem(item || null);
    setRescheduleScope(item ? "item" : "order");
    const rawDate = item?.booking_date || booking?.booking_date || "";
    const stdDate = toStandardDateInput(rawDate);
    setRescheduleDate(stdDate);
    if (stdDate) {
      const d = new Date(stdDate + (stdDate.includes('T') ? '' : 'T00:00:00'));
      if (!isNaN(d.getTime()) && d.getFullYear() >= 2024) setCalMonthDate(d);
      else setCalMonthDate(new Date());
    } else {
      setCalMonthDate(new Date());
    }
    setRescheduleTimeSlot(item?.time_slot || booking?.time_slot || "");
    setRescheduleError(null);
    setIsRescheduleModalOpen(true);
    try {
      const slots = await fetchTimeSlotsAction(true);
      setAvailableTimeSlots(slots || []);
    } catch (err) {
      console.error("Failed to load time slots:", err);
    }
  };

  const handleConfirmReschedule = async () => {
    if (!rescheduleDate.trim() || !rescheduleTimeSlot.trim()) {
      setRescheduleError("Please select both a booking date and a time slot.");
      return;
    }
    setIsSubmittingReschedule(true);
    setRescheduleError(null);
    try {
      const targetOrderNum = booking.order_number || booking.id;
      const res = await updateBookingScheduleAndContactAction({
        orderNumber: targetOrderNum,
        bookingItemId: rescheduleTargetItem?.id,
        scope: rescheduleScope,
        newDate: rescheduleDate.trim(),
        newTimeSlot: rescheduleTimeSlot.trim()
      });

      if (!res.success) {
        setRescheduleError(res.error || "Failed to reschedule booking.");
        return;
      }

      setIsRescheduleModalOpen(false);
      if ((res as any).notificationSent) {
        setAdvanceStatusMsg({
          type: "success",
          text: `Booking successfully rescheduled to ${rescheduleDate.trim()} (${rescheduleTimeSlot.trim()}). Rescheduling confirmation dispatched to customer!`
        });
      }
      await loadBooking();
    } catch (err: any) {
      setRescheduleError(err.message || "Failed to reschedule booking.");
    } finally {
      setIsSubmittingReschedule(false);
    }
  };

  const handleClearReschedule = async () => {
    if (!confirm("Are you sure you want to reset the reschedule status for this order? This will remove the rescheduled badge and clear its reschedule history.")) return;
    setIsClearingReschedule(true);
    try {
      const targetOrderNum = booking.order_number || booking.id;
      const res = await clearBookingRescheduleAction(targetOrderNum);
      if (res.success) {
        await loadBooking();
      } else {
        alert(res.error || "Failed to reset reschedule status");
      }
    } catch (err: any) {
      alert(err.message || "Failed to reset reschedule status");
    } finally {
      setIsClearingReschedule(false);
    }
  };

  // Contact Info Handlers
  const handleSaveContact = async () => {
    if (!contactNameInput.trim()) {
      setContactError("Customer name cannot be empty.");
      return;
    }
    setIsSavingContact(true);
    setContactError(null);
    try {
      const targetOrderNum = booking.order_number || booking.id;
      const res = await updateBookingScheduleAndContactAction({
        orderNumber: targetOrderNum,
        customerName: contactNameInput.trim(),
        customerPhone: contactPhoneInput.trim(),
        customerEmail: contactEmailInput.trim()
      });

      if (!res.success) {
        setContactError(res.error || "Failed to save contact details.");
        return;
      }

      setIsEditingContact(false);
      await loadBooking();
    } catch (err: any) {
      setContactError(err.message || "Failed to save contact details.");
    } finally {
      setIsSavingContact(false);
    }
  };

  useEffect(() => {
    fetch("/api/auth/session")
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (data?.user) setSessionUser(data.user);
      })
      .catch(() => { });
  }, []);

  const canManageStatus = hasUserPermission(sessionUser, "bookings:status");
  const canCollectPayment = hasUserPermission(sessionUser, "bookings:payment");
  const isStrictAdmin = Boolean(
    sessionUser &&
      (String(sessionUser.role || "").toLowerCase() === "administrator" ||
        String(sessionUser.role || "").toLowerCase() === "super_admin" ||
        String(sessionUser.role || "").toLowerCase() === "super admin" ||
        String(sessionUser.username || "").toLowerCase() === "admin")
  );
  const [isTogglingReconciled, setIsTogglingReconciled] = useState(false);
  const [rescheduleMenuOpen, setRescheduleMenuOpen] = useState(false);
  const [isSendingRescheduleLink, setIsSendingRescheduleLink] = useState(false);
  const [rescheduleComposeOpen, setRescheduleComposeOpen] = useState(false);
  const [rescheduleTargetPhone, setRescheduleTargetPhone] = useState("");
  const [rescheduleTargetEmail, setRescheduleTargetEmail] = useState("");
  const [rescheduleLinkModal, setRescheduleLinkModal] = useState<{
    rescheduleUrl: string;
    waMeUrl: string;
    emailSent: boolean;
    whatsappSent: boolean;
    whatsappError?: string;
    orderCode: string;
    customerName: string;
  } | null>(null);
  const [copiedRescheduleLink, setCopiedRescheduleLink] = useState(false);

  useEffect(() => {
    loadBooking();
  }, [id]);

  if (loading) {
    return (
      <div className="py-24 text-center text-gray-400">
        Loading order details...
      </div>
    );
  }

  if (!booking) {
    return (
      <div className="py-24 text-center space-y-4">
        <h2 className="text-2xl font-bold text-gray-900">Order not found</h2>
        <Link href="/admin/bookings" className="text-[#ff5a1f] font-bold hover:underline">
          Return to Orders
        </Link>
      </div>
    );
  }

  const effectiveOrderNumber = booking.order_number || booking.id;
  const orderCode = formatOrderNumber(effectiveOrderNumber, booking.order_prefix);

  // Group-level statuses: aggregate across all items in order
  const allItems = orderItems.length > 0 ? orderItems : [booking];
  const allPaid = allItems.every((item) => (item.payment_status || "").toLowerCase() === "paid");
  const anyPaid = allItems.some((item) => (item.payment_status || "").toLowerCase() === "paid");
  const anyPartiallyPaid = allItems.some((item) => (item.payment_status || "").toLowerCase() === "partially paid");

  const allCanceled = allItems.every((item) => {
    const f = (item.fulfillment_status || "").toLowerCase();
    const p = (item.payment_status || "").toLowerCase();
    return f === "canceled" || f === "cancelled" || p === "refunded";
  });
  const nonCanceledItems = allItems.filter((item) => {
    const f = (item.fulfillment_status || "").toLowerCase();
    const p = (item.payment_status || "").toLowerCase();
    return f !== "canceled" && f !== "cancelled" && p !== "refunded";
  });
  const anyFulfilled = allItems.some((item) => {
    const f = (item.fulfillment_status || "").toLowerCase();
    return f === "fulfilled" || f === "attended";
  });
  const allActiveFulfilled = nonCanceledItems.length > 0 && nonCanceledItems.every((item) => {
    const f = (item.fulfillment_status || "").toLowerCase();
    return f === "fulfilled" || f === "attended";
  });
  const allNoShow = nonCanceledItems.length > 0 && nonCanceledItems.every((item) => {
    const f = (item.fulfillment_status || "").toLowerCase();
    return f === "no show";
  });

  const isPaid = allPaid;
  const isPartiallyPaid = !allPaid && (anyPaid || anyPartiallyPaid);
  const isRefunded = allItems.every((item) => (item.payment_status || "").toLowerCase() === "refunded");
  const isCanceled = allCanceled;
  const isFulfilled = !allCanceled && allActiveFulfilled;
  const isNoShow = !allCanceled && !allActiveFulfilled && allNoShow;
  const isPartiallyFulfilled = !allCanceled && !allActiveFulfilled && !allNoShow && anyFulfilled;

  const totalQuantity = orderItems.reduce((acc, item) => acc + (item.quantity || 1), 0);

  // Check if any order item has recorded total_amount
  const hasRecordedTotal = orderItems.some(item => item.total_amount !== null && item.total_amount !== undefined && !isNaN(Number(item.total_amount)));
  const rawSumTotal = orderItems.reduce((acc, item) => acc + Number(item.total_amount || 0), 0);
  const baseItemsSubtotal = orderItems.reduce((acc, item) => {
    const qty = item.quantity || 1;
    return acc + ((item.ticket_price || 0) * qty);
  }, 0);
  const fullTariffWithGst = Math.round(baseItemsSubtotal * 1.18);

  // If total_amount was recorded in DB, use exact recorded total (even if 0 for 100% discount!)
  const totalAmount = hasRecordedTotal ? rawSumTotal : fullTariffWithGst;
  const itemsSubtotal = hasRecordedTotal ? Math.round((totalAmount / 1.18) * 100) / 100 : baseItemsSubtotal;
  const taxGst = Math.round((totalAmount - itemsSubtotal) * 100) / 100;
  const deposit = Number(booking?.deposit_amount || 0);
  const { computedPaid, computedDue } = orderItems.reduce(
    (acc, item) => {
      const itemTotal = Number(item.total_amount || 0);
      const st = (item.payment_status || "").toLowerCase();
      if (st === "paid") {
        acc.computedPaid += itemTotal;
      } else if (st === "refunded") {
        // Refunded items have no active due
      } else {
        const itemDep = Number(item.deposit_amount || 0);
        acc.computedPaid += itemDep;
        acc.computedDue += Math.max(0, itemTotal - itemDep);
      }
      return acc;
    },
    { computedPaid: 0, computedDue: 0 }
  );
  const amountDue = isPaid ? 0 : (isPartiallyPaid ? computedDue : Math.max(0, totalAmount - deposit));
  const paidAmount = isPaid ? totalAmount : (isPartiallyPaid ? computedPaid : (deposit > 0 ? deposit : 0));
  const discountTotal = Math.max(0, fullTariffWithGst - totalAmount);

  // Check strictly on the basis of payment whether this was paid through the online payment gateway
  const isGatewayPaid = Boolean(
    // 1. Explicit ICICI PG transaction ID recorded from gateway callback
    (booking?.icici_txn_id && String(booking.icici_txn_id).trim() !== "" && String(booking.icici_txn_id).toLowerCase() !== "null") ||
    allItems.some((item) => item?.icici_txn_id && String(item.icici_txn_id).trim() !== "" && String(item.icici_txn_id).toLowerCase() !== "null") ||
    // 2. Or payment_ref has valid gateway transaction pattern (numeric PG txn or ICICI/TXN_RC prefix)
    (() => {
      const allRefs = [booking?.payment_ref, ...allItems.map((it: any) => it?.payment_ref)].filter(Boolean);
      for (const rawRef of allRefs) {
        const ref = String(rawRef || "").trim();
        if (!ref) continue;
        const lower = ref.toLowerCase();
        if (["cash", "counter", "desk", "manual", "unpaid", "pos", "card swipe", "upi counter", "upi desk"].includes(lower)) continue;
        if (lower.startsWith("desk_")) continue;
        if (/^\d{8,24}$/.test(ref)) return true;
        if (lower.startsWith("icici") || lower.startsWith("txn_rc_") || lower.startsWith("pg_")) return true;
      }
      return false;
    })()
  );

  // Refund option is ONLY available for orders where payment was completed via the payment gateway
  const canIssueRefund = (canCollectPayment || canManageStatus) && !isRefunded && (isPaid || anyPaid || isPartiallyPaid) && isGatewayPaid;

  const handleTogglePayment = async (status: string) => {
    setPaymentMenuOpen(false);
    let refToSave: string | undefined = undefined;
    if (status.toLowerCase() === "paid" && !booking.payment_ref) {
      const enteredRef = prompt("Enter Transaction ID / Payment Reference (e.g. UPI Ref, POS Slip, Cash):", "");
      if (enteredRef !== null && enteredRef.trim()) {
        refToSave = enteredRef.trim();
      }
    }
    const res = await updateBookingStatusAction(booking.id, status, undefined, refToSave);
    if (res && !res.success && res.error) {
      alert(res.error);
      return;
    }
    loadBooking();
  };

  const handleSavePaymentRef = async () => {
    setIsSavingRef(true);
    await updateBookingPaymentRefAction(booking.id, paymentRefInput);
    setIsSavingRef(false);
    setIsEditingPaymentRef(false);
    loadBooking();
  };

  const handleToggleFulfillment = async (status: string) => {
    setActionMenuOpen(false);
    await updateBookingStatusAction(booking.id, undefined, status);
    loadBooking();
  };

  const handleCancelOrder = async () => {
    setActionMenuOpen(false);
    if (confirm(`Are you sure you want to cancel order ${orderCode}? The fulfillment status will be set to Canceled. Payment status will remain unchanged, and any locked simulator slots will be released.`)) {
      await cancelBookingAction(booking.id);
      loadBooking();
    }
  };

  const handleOpenRefundModal = () => {
    if (!canIssueRefund) {
      alert("Refunds can only be issued for orders paid through the online payment gateway.");
      return;
    }
    setRefundError(null);
    setRefundSuccessMsg(null);
    setRefundReason('');
    setCancelBookingOnRefund(true);
    setRefundType('full');
    const totalToRefund = paidAmount > 0 ? paidAmount : totalAmount;
    setCustomRefundAmount(String(totalToRefund.toFixed(2)));
    setRefundMethod('icici');
    setRefundModalOpen(true);
  };

  const handleProcessRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsRefunding(true);
    setRefundError(null);
    setRefundSuccessMsg(null);

    const totalToConsider = paidAmount > 0 ? paidAmount : totalAmount;
    const finalRefundAmt = refundType === 'full' ? totalToConsider : Number(customRefundAmount);

    if (isNaN(finalRefundAmt) || finalRefundAmt <= 0) {
      setRefundError("Please enter a valid refund amount greater than 0.");
      setIsRefunding(false);
      return;
    }

    if (finalRefundAmt > totalToConsider) {
      setRefundError(`Refund amount cannot exceed total amount (₹${totalToConsider.toFixed(2)}).`);
      setIsRefunding(false);
      return;
    }

    try {
      const res = await issueRefundAction({
        orderNumberOrId: effectiveOrderNumber,
        bookingId: booking?.id,
        refundAmount: finalRefundAmt,
        refundMethod: refundMethod,
        reason: refundReason.trim(),
        cancelBooking: cancelBookingOnRefund
      });

      if (res.success) {
        setRefundSuccessMsg(res.message || `Refund of ₹${finalRefundAmt.toFixed(2)} processed successfully!`);
        setTimeout(() => {
          setRefundModalOpen(false);
          loadBooking();
        }, 1500);
      } else {
        setRefundError(res.error || "Failed to process refund.");
      }
    } catch (err: any) {
      setRefundError(err?.message || "An unexpected error occurred while processing refund.");
    } finally {
      setIsRefunding(false);
    }
  };

  const handleSendAdvancePaymentNotification = async () => {
    if (!booking.customer_phone) {
      alert("This booking does not have a customer phone number.");
      return;
    }
    const unpaidItemIds = orderItems.filter(i => (i.payment_status || "").toLowerCase() !== "paid").map(i => i.id);
    const targetIds = unpaidItemIds.length > 0 ? unpaidItemIds : [booking.id];

    if (!confirm(`Send advance WhatsApp payment link notification to ${booking.customer_name || 'Customer'} (${booking.customer_phone}) for ₹${amountDue.toFixed(2)}?`)) {
      return;
    }

    setIsSendingAdvance(true);
    setAdvanceStatusMsg(null);

    try {
      const res = await fetch("/api/admin/advance-notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_number: effectiveOrderNumber,
          booking_ids: targetIds,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (data.success) {
        setAdvanceStatusMsg({
          type: "success",
          text: data.message || "Advance payment notification sent successfully via WhatsApp!",
          paymentUrl: data.paymentUrl,
          waDirectUrl: data.waDirectUrl,
        });
        loadBooking();
      } else {
        setAdvanceStatusMsg({
          type: "error",
          text: data.error || "Failed to send advance payment notification.",
        });
      }
    } catch (err: any) {
      setAdvanceStatusMsg({
        type: "error",
        text: err.message || "Network error while sending notification.",
      });
    } finally {
      setIsSendingAdvance(false);
    }
  };

  const handleSaveTags = async () => {
    await updateBookingTagsAction(booking.id, tagsInput);
    setIsEditingTags(false);
    loadBooking();
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Breadcrumb: Orders > Order #PAYDUE_... */}
      <div className="flex items-center gap-2 text-xs font-semibold text-gray-500">
        <Link href="/admin/bookings" className="hover:text-gray-900 transition-colors flex items-center gap-1">
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Orders</span>
        </Link>
        <span>&gt;</span>
        <span className="text-gray-900 font-bold">Order {orderCode}</span>
      </div>

      {/* Main Order Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl sm:text-3xl font-black font-heading text-gray-900 tracking-tight">
              Order {orderCode}
            </h1>

            {/* Payment badge */}
            {isRefunded ? (
              <span className="px-2.5 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-rose-50 text-rose-700 border border-rose-200">
                REFUNDED
              </span>
            ) : isPaid ? (
              <span className="px-2.5 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-green-50 text-green-700 border border-green-200">
                PAID
              </span>
            ) : isPartiallyPaid ? (
              <span className="px-2.5 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-yellow-50 text-yellow-800 border border-yellow-300">
                PARTIALLY PAID
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-200">
                UNPAID
              </span>
            )}

            {/* Waiting List, Reconciled & Original District Slot badges */}
            {(() => {
              const allTags = `${booking.tags || ""} ${orderItems.map(i => i.tags || "").join(" ")}`;
              const isWaiting = allTags.toUpperCase().includes("[WAITING LIST]");
              const isReconciled = /\[Reconciled(?:\s+by\s+[^\]]+)?\]/i.test(allTags);
              const origMatch = allTags.match(/\[Original District Slot:\s*([^\]]+)\]/i);
              return (
                <>
                  {isReconciled && (
                    <span className="px-2.5 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300">
                      ✓ RECONCILED
                    </span>
                  )}
                  {isWaiting && (
                    <span className="px-2.5 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-400 animate-pulse">
                      ⏳ WAITING LIST
                    </span>
                  )}
                  {origMatch && (
                    <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-900 border border-amber-300">
                      🕐 Original District Slot: {origMatch[1].trim()}
                    </span>
                  )}
                </>
              );
            })()}

            {/* Fulfillment badge */}
            {isCanceled ? (
              <span className="px-2.5 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-red-50 text-red-600 border border-red-200">
                CANCELED
              </span>
            ) : isFulfilled ? (
              <span className="px-2.5 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-blue-50 text-blue-700 border border-blue-200">
                FULFILLED
              </span>
            ) : isNoShow ? (
              <span className="px-2.5 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-300">
                NO SHOW
              </span>
            ) : isPartiallyFulfilled ? (
              <span className="px-2.5 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-sky-50 text-sky-700 border border-sky-200">
                PARTIALLY FULFILLED
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-orange-50 text-orange-700 border border-orange-200">
                UNFULFILLED
              </span>
            )}

            {/* Reschedule badge */}
            {(() => {
              const legacyReschedCount = (booking.tags && booking.tags.toLowerCase().includes('resched'))
                ? (booking.tags.match(/resched/gi) || []).length
                : 0;
              const effectiveRescheduleCount = Math.max(Number(booking.reschedule_count || 0), legacyReschedCount);
              return effectiveRescheduleCount > 0 ? (
                <span 
                  className="px-2.5 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-purple-100 text-purple-900 border border-purple-300 flex items-center gap-1 shadow-2xs"
                  title={`Rescheduled ${effectiveRescheduleCount} time${effectiveRescheduleCount > 1 ? 's' : ''}${booking.rescheduled_at ? ` • Last on ${formatDateTime(booking.rescheduled_at)}` : ''}`}
                >
                  <RotateCcw className="w-3 h-3 text-purple-700 stroke-[2.5]" />
                  <span>Rescheduled {effectiveRescheduleCount > 1 ? `(${effectiveRescheduleCount}x)` : ''}</span>
                </span>
              ) : null;
            })()}
          </div>
          <p className="text-xs text-gray-500">
            Placed on {formatDateTime(booking.created_at)}
          </p>
        </div>

        {/* Action Buttons - rendered based on permissions */}
        <div className="flex items-center gap-3">
          {/* Admin-only CA Reconciled Toggle Button */}
          {isStrictAdmin && (() => {
            const allTags = `${booking.tags || ""} ${orderItems.map(i => i.tags || "").join(" ")}`;
            const isReconciled = /\[Reconciled(?:\s+by\s+[^\]]+)?\]/i.test(allTags);
            return (
              <button
                type="button"
                disabled={isTogglingReconciled}
                onClick={async () => {
                  const nextState = !isReconciled;
                  if (
                    !confirm(
                      nextState
                        ? `Mark order ${orderCode} as Reconciled (paid & verified by CA)?`
                        : `Remove Reconciled status from order ${orderCode}?`
                    )
                  ) {
                    return;
                  }
                  setIsTogglingReconciled(true);
                  try {
                    const res = await toggleOrderReconciledAction(booking.id, nextState);
                    if (res.success) {
                      loadBooking();
                    } else {
                      alert(res.error || "Failed to update reconciled status.");
                    }
                  } finally {
                    setIsTogglingReconciled(false);
                  }
                }}
                className={`px-4 py-2.5 rounded-full font-bold text-sm flex items-center gap-1.5 border transition-all cursor-pointer disabled:opacity-60 ${
                  isReconciled
                    ? "bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-red-50 hover:text-red-700 hover:border-red-200"
                    : "bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100"
                }`}
              >
                {isTogglingReconciled ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4 stroke-[2.5]" />}
                <span>{isReconciled ? "Reconciled ✓" : "Mark Reconciled"}</span>
              </button>
            );
          })()}
          {/* Approve Waiting List Booking Button */}
          {canManageStatus && `${booking.tags || ""} ${orderItems.map(i => i.tags || "").join(" ")}`.toUpperCase().includes("[WAITING LIST]") && (
            <button
              type="button"
              disabled={isApprovingWaiting}
              onClick={async () => {
                if (!confirm(`Approve booking ${orderCode}? This marks it confirmed (removes WAITING LIST) and sends customer email/WhatsApp.`)) return;
                setIsApprovingWaiting(true);
                try {
                  const res = await approveWaitingListOrderAction(booking.id);
                  if (res.success) {
                    loadBooking();
                  } else {
                    alert(res.error || "Failed to approve booking.");
                  }
                } finally {
                  setIsApprovingWaiting(false);
                }
              }}
              className="px-4 py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm flex items-center gap-1.5 shadow-md shadow-emerald-500/20 transition-all cursor-pointer disabled:opacity-60"
            >
              {isApprovingWaiting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4 stroke-[2.5]" />}
              <span>Approve Booking</span>
            </button>
          )}

          {/* Late Check-in Quick Action Button for No Show arrivals */}
          {canManageStatus && isNoShow && (
            <button
              onClick={() => handleToggleFulfillment("Fulfilled")}
              className="px-4 py-2.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm flex items-center gap-1.5 shadow-md shadow-emerald-500/20 transition-all cursor-pointer"
              title="Customer arrived late - admit and mark as Fulfilled"
            >
              <Check className="w-4 h-4 stroke-[2.5]" />
              <span>Late Check-in (Admit)</span>
            </button>
          )}

          {/* More Actions dropdown matching screenshot - only if user has status/fulfillment permission */}
          {canManageStatus && (
            <div className="relative">
              <button
                onClick={() => {
                  setActionMenuOpen(!actionMenuOpen);
                  setPaymentMenuOpen(false);
                }}
                className="px-4 py-2.5 rounded-full bg-[#18202f] hover:bg-[#222d40] text-white font-bold text-sm flex items-center gap-1.5 shadow-sm transition-all border border-gray-700/50"
              >
                <span>More Actions</span>
                <span className="text-xs text-gray-400">∨</span>
              </button>

              {actionMenuOpen && (
                <div className="absolute right-0 mt-2 w-52 bg-[#1c2433] border border-gray-700/80 rounded-2xl shadow-2xl z-30 py-2 text-sm overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                  <button
                    onClick={() => {
                      setActionMenuOpen(false);
                      handleOpenRescheduleModal();
                    }}
                    className="w-full text-left px-4 py-2.5 text-indigo-300 hover:bg-white/10 font-bold flex items-center gap-2.5 transition-colors border-b border-gray-700/50"
                  >
                    <Calendar className="w-3.5 h-3.5 text-indigo-400" />
                    <span>Reschedule Date & Slot</span>
                  </button>
                  <button
                    onClick={() => handleToggleFulfillment("Fulfilled")}
                    className="w-full text-left px-4 py-2.5 text-white hover:bg-white/10 font-bold flex items-center gap-2.5 transition-colors"
                  >
                    <span className="text-white font-black text-sm">✓</span>
                    <span>Mark as fulfilled</span>
                  </button>
                  <button
                    onClick={() => handleToggleFulfillment("No Show")}
                    className="w-full text-left px-4 py-2.5 text-amber-300 hover:bg-white/10 font-bold flex items-center gap-2.5 transition-colors"
                  >
                    <Clock className="w-3.5 h-3.5 text-amber-400" />
                    <span>Mark as No Show</span>
                  </button>
                  <button
                    onClick={() => handleToggleFulfillment("Unfulfilled")}
                    className="w-full text-left px-4 py-2.5 text-white hover:bg-white/10 font-bold flex items-center gap-2.5 transition-colors"
                  >
                    <span className="text-white font-black text-sm">✕</span>
                    <span>Mark as unfulfilled</span>
                  </button>
                  {canIssueRefund && (
                    <button
                      onClick={() => {
                        setActionMenuOpen(false);
                        handleOpenRefundModal();
                      }}
                      className="w-full text-left px-4 py-2.5 text-amber-300 hover:bg-white/10 font-bold flex items-center gap-2.5 transition-colors border-t border-gray-700/50"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                      <span>Issue refund</span>
                    </button>
                  )}
                  <button
                    onClick={handleCancelOrder}
                    className="w-full text-left px-4 py-2.5 text-red-400 hover:bg-red-500/10 hover:text-red-300 font-bold flex items-center gap-2.5 transition-colors"
                  >
                    <span className="text-red-400 font-black text-sm">✕</span>
                    <span>Cancel order</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Reschedule Dropdown (Manual Reschedule or Send Customer Link) */}
          {canManageStatus && !isCanceled && (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setRescheduleMenuOpen(!rescheduleMenuOpen);
                  setPaymentMenuOpen(false);
                  setActionMenuOpen(false);
                }}
                disabled={isSendingRescheduleLink}
                className="px-4 py-2.5 rounded-full bg-white hover:bg-gray-50 text-gray-700 font-bold text-xs flex items-center gap-1.5 shadow-xs transition-all border border-gray-200 cursor-pointer disabled:opacity-60"
                title="Reschedule booking or send self-reschedule link to customer"
              >
                {isSendingRescheduleLink ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
                ) : (
                  <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                )}
                <span>Reschedule</span>
                <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
              </button>

              {rescheduleMenuOpen && (
                <div className="absolute right-0 mt-2 w-56 bg-white rounded-2xl shadow-xl border border-gray-100 py-1.5 z-40">
                  <button
                    type="button"
                    onClick={() => {
                      setRescheduleMenuOpen(false);
                      handleOpenRescheduleModal();
                    }}
                    className="w-full px-4 py-2.5 text-left text-xs font-bold text-gray-700 hover:bg-indigo-50 hover:text-indigo-700 flex items-center gap-2 cursor-pointer"
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    <span>Reschedule Now</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRescheduleMenuOpen(false);
                      setRescheduleTargetPhone(booking.customer_phone || "");
                      setRescheduleTargetEmail(booking.customer_email || "");
                      setRescheduleComposeOpen(true);
                    }}
                    className="w-full px-4 py-2.5 text-left text-xs font-bold text-gray-700 hover:bg-orange-50 hover:text-[#ff5a1f] flex items-center gap-2 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send Reschedule Link</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Compose Reschedule Link Recipient Modal (lets admin test on own number/email) */}
          {rescheduleComposeOpen && (
            <div
              className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
              onClick={() => setRescheduleComposeOpen(false)}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl border border-gray-100 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-black text-gray-900">Send Reschedule Link</h3>
                    <p className="text-xs text-gray-500 mt-0.5">
                      Edit the WhatsApp number or email below if you want to send it to yourself to test.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRescheduleComposeOpen(false)}
                    className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-gray-600 mb-1">WhatsApp Number</label>
                    <input
                      type="tel"
                      value={rescheduleTargetPhone}
                      onChange={(e) => setRescheduleTargetPhone(e.target.value)}
                      placeholder="e.g. 9876543210"
                      className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm font-semibold text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]/30 focus:border-[#ff5a1f]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-600 mb-1">Email Address (optional)</label>
                    <input
                      type="email"
                      value={rescheduleTargetEmail}
                      onChange={(e) => setRescheduleTargetEmail(e.target.value)}
                      placeholder="Leave blank to skip email"
                      className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm font-semibold text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]/30 focus:border-[#ff5a1f]"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setRescheduleComposeOpen(false)}
                    className="flex-1 py-2.5 px-4 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-bold text-gray-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isSendingRescheduleLink}
                    onClick={async () => {
                      setIsSendingRescheduleLink(true);
                      try {
                        const res = await createAndSendRescheduleLinkAction(booking.id, {
                          phone: rescheduleTargetPhone.trim(),
                          email: rescheduleTargetEmail.trim(),
                        });
                        if (res.success) {
                          setRescheduleComposeOpen(false);
                          setCopiedRescheduleLink(false);
                          setRescheduleLinkModal({
                            rescheduleUrl: res.rescheduleUrl,
                            waMeUrl: res.waMeUrl,
                            emailSent: res.emailSent,
                            whatsappSent: res.whatsappSent,
                            whatsappError: res.whatsappError,
                            orderCode: res.orderCode,
                            customerName: res.customerName,
                          });
                        } else {
                          alert(res.error || "Failed to generate reschedule link.");
                        }
                      } finally {
                        setIsSendingRescheduleLink(false);
                      }
                    }}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-[#ff5a1f] hover:bg-[#e04812] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {isSendingRescheduleLink ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    <span>{isSendingRescheduleLink ? "Sending..." : "Generate & Send"}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Generated Reschedule Link Share Modal */}
          {rescheduleLinkModal && (
            <div
              className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
              onClick={() => setRescheduleLinkModal(null)}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl border border-gray-100 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-black text-gray-900">Reschedule Link Ready</h3>
                    <p className="text-xs text-gray-500 mt-0.5">
                      For {rescheduleLinkModal.customerName} ({rescheduleLinkModal.orderCode}) • Valid 48 hours
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRescheduleLinkModal(null)}
                    className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {rescheduleLinkModal.whatsappSent && (
                  <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800">
                    ✓ WhatsApp template sent automatically to customer!
                  </div>
                )}
                {!rescheduleLinkModal.whatsappSent && rescheduleLinkModal.waMeUrl && (
                  <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800">
                    Auto WhatsApp not sent yet (template pending approval). Use <strong>Send on WhatsApp</strong> below.
                  </div>
                )}
                {rescheduleLinkModal.emailSent && (
                  <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800">
                    ✓ Email sent to customer automatically!
                  </div>
                )}

                <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 text-xs font-mono text-gray-700 break-all">
                  {rescheduleLinkModal.rescheduleUrl}
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(rescheduleLinkModal.rescheduleUrl);
                      setCopiedRescheduleLink(true);
                    }}
                    className="flex-1 py-2.5 px-4 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-xs font-bold text-gray-700 cursor-pointer"
                  >
                    {copiedRescheduleLink ? "✓ Copied!" : "Copy Link"}
                  </button>
                  {rescheduleLinkModal.waMeUrl && (
                    <a
                      href={rescheduleLinkModal.waMeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold text-center inline-flex items-center justify-center gap-1.5"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Send on WhatsApp
                    </a>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Collect Payment dropdown matching screenshot - only if user has payment permission */}
          {canCollectPayment && (
            <div className="relative">
              <button
                onClick={() => {
                  setPaymentMenuOpen(!paymentMenuOpen);
                  setActionMenuOpen(false);
                }}
                className="px-5 py-2.5 rounded-full bg-[#2563eb] hover:bg-[#1d4ed8] text-white font-bold text-sm flex items-center gap-1.5 shadow-md shadow-blue-500/20 transition-all"
              >
                <span>Collect Payment</span>
                <span className="text-xs">∨</span>
              </button>

              {paymentMenuOpen && (
                <div className="absolute right-0 mt-2 w-48 bg-[#1c2433] border border-gray-700/80 rounded-2xl shadow-2xl z-30 py-2 text-sm overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                  <button
                    onClick={() => handleTogglePayment("Paid")}
                    className="w-full text-left px-4 py-2.5 text-white hover:bg-white/10 font-bold flex items-center gap-2.5 transition-colors"
                  >
                    <span className="text-white font-black text-sm">✓</span>
                    <span>Mark as paid</span>
                  </button>
                  <button
                    onClick={() => handleTogglePayment("Unpaid")}
                    className="w-full text-left px-4 py-2.5 text-white hover:bg-white/10 font-bold flex items-center gap-2.5 transition-colors"
                  >
                    <span className="text-white font-black text-sm">✕</span>
                    <span>Mark as unpaid</span>
                  </button>
                  {canIssueRefund && (
                    <button
                      onClick={() => {
                        setPaymentMenuOpen(false);
                        handleOpenRefundModal();
                      }}
                      className="w-full text-left px-4 py-2.5 text-amber-300 hover:bg-white/10 font-bold flex items-center gap-2.5 transition-colors border-t border-gray-700/50"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                      <span>Issue refund</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Advance Booking Notification Button (when unpaid/partially paid) */}
          {!isPaid && !isCanceled && !isRefunded && (
            <button
              onClick={handleSendAdvancePaymentNotification}
              disabled={isSendingAdvance}
              className="px-4 py-2.5 rounded-full bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-md shadow-emerald-600/20 transition-all disabled:opacity-60"
              title="Send WhatsApp payment link notification so customer can pay before arrival"
            >
              {isSendingAdvance ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Sending...</span>
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  <span>Send Advance Payment Link</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Refund Information Banner */}
      {isRefunded && (
        <div className="bg-rose-50 border border-rose-200/80 rounded-2xl p-4 flex items-start gap-3 text-sm animate-in fade-in">
          <div className="w-8 h-8 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
            <RotateCcw className="w-4 h-4" />
          </div>
          <div className="space-y-1">
            <div className="font-bold text-rose-900 flex items-center gap-2">
              <span>Order Refunded</span>
              {booking?.refund_amount && (
                <span className="bg-rose-200/70 text-rose-800 text-xs px-2 py-0.5 rounded-full font-mono font-bold">
                  ₹{Number(booking.refund_amount).toFixed(2)}
                </span>
              )}
            </div>
            <p className="text-xs text-rose-700 leading-relaxed">
              {booking?.refund_reason && <span>Reason: &ldquo;{booking.refund_reason}&rdquo; • </span>}
              {booking?.refund_ref && <span>Refund Ref: <span className="font-mono font-semibold">{booking.refund_ref}</span> • </span>}
              {booking?.refunded_at && <span>Processed: {formatDateTime(booking.refunded_at)}</span>}
            </p>
          </div>
        </div>
      )}

      {/* Notification Feedback Banner */}
      {advanceStatusMsg && (
        <div className={`p-4 rounded-2xl border text-sm flex items-start justify-between gap-3 ${advanceStatusMsg.type === "success"
            ? "bg-emerald-50 border-emerald-200 text-emerald-900"
            : "bg-red-50 border-red-200 text-red-900"
          }`}>
          <div className="space-y-1">
            <p className="font-bold flex items-center gap-2">
              <span>{advanceStatusMsg.type === "success" ? "✓" : "✕"}</span>
              <span>{advanceStatusMsg.text}</span>
            </p>
            {advanceStatusMsg.paymentUrl && (
              <p className="text-xs">
                Payment Link: <a href={advanceStatusMsg.paymentUrl} target="_blank" rel="noreferrer" className="underline font-mono font-bold">{advanceStatusMsg.paymentUrl}</a>
              </p>
            )}
            {advanceStatusMsg.waDirectUrl && (
              <p className="text-xs">
                WhatsApp Direct Link: <a href={advanceStatusMsg.waDirectUrl} target="_blank" rel="noreferrer" className="underline font-bold text-teal-800">Open in WhatsApp Web</a>
              </p>
            )}
          </div>
          <button
            onClick={() => setAdvanceStatusMsg(null)}
            className="text-gray-400 hover:text-gray-600 p-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Advance Notification Timestamp Banner (if already sent) */}
      {booking.advance_notified_at && (
        <div className="p-3.5 rounded-2xl border border-teal-200 bg-teal-50/70 text-teal-900 text-xs font-medium flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-sm">🔔</span>
            <span>
              <strong>Advance Payment Link sent:</strong> Customer received the advance payment notification on <strong className="font-semibold">{formatDateTime(booking.advance_notified_at)}</strong>.
            </span>
          </div>
          <span className="px-2 py-0.5 rounded-md bg-teal-100 text-teal-800 font-bold text-[11px] border border-teal-300">
            Advance Notified
          </span>
        </div>
      )}

      {/* Main Two-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

        {/* Left Column (Items + Payment Info) */}
        <div className="lg:col-span-8 space-y-6">

          {/* VIP Band Offer Banner if Coupon Used */}
          {(booking.applied_coupon || orderItems.some(i => i.applied_coupon)) && (() => {
            const couponCode = booking.applied_coupon || orderItems.find(i => i.applied_coupon)?.applied_coupon;
            return (
              <div className="rounded-2xl border-2 border-amber-400 bg-gradient-to-r from-amber-500/10 via-amber-100/60 to-yellow-50 p-5 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-base">⭐</span>
                      <span className="text-xs font-black uppercase tracking-wider text-amber-950">
                        VIP Offer Wristband / Discount Pass Activated
                      </span>
                    </div>
                    <p className="text-xs text-amber-900 font-medium">
                      Customer redeemed promotional pass code: <strong className="font-mono font-black text-amber-950 text-sm px-2 py-0.5 rounded bg-amber-200/80 border border-amber-300">{couponCode}</strong>
                    </p>
                  </div>
                  <div className="shrink-0">
                    <span className="inline-flex items-center px-3 py-1.5 rounded-xl font-mono font-bold text-xs bg-amber-950 text-amber-300 shadow-sm border border-amber-800">
                      VIP WRISTBAND
                    </span>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Organisation Reservation Details Card */}
          {booking?.organization_name && (
            <div className="rounded-2xl border-2 border-indigo-200 bg-gradient-to-br from-indigo-50/70 via-white to-violet-50/50 p-6 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-indigo-100 pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-600/20">
                    <Building2 className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-black uppercase tracking-wider text-indigo-900">
                        {booking.organization_type || "Organisation"} Reservation
                      </span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200">
                        Group Booking
                      </span>
                    </div>
                    <h2 className="text-lg font-black text-gray-900 font-heading">
                      {booking.organization_name}
                    </h2>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white hover:bg-gray-50 border border-gray-200 text-xs font-bold text-gray-700 shadow-xs transition-colors self-start sm:self-auto"
                >
                  <Printer className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Print Slip</span>
                </button>
              </div>

              {/* Grid with Headcount and Reserved Slots */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-white/80 p-4 rounded-xl border border-indigo-100/60 text-xs">
                <div>
                  <span className="text-gray-400 uppercase font-bold text-[10px] block">Expected Headcount</span>
                  <span className="font-bold text-gray-900 text-sm">
                    {booking.expected_guests ? `${booking.expected_guests} Attendees` : `${booking.quantity || 1} Attendees`}
                  </span>
                </div>
                <div>
                  <span className="text-gray-400 uppercase font-bold text-[10px] block">Reservation Status</span>
                  <span className="font-bold text-emerald-700 text-sm">Pure Reservation (Slot Locked)</span>
                </div>
                <div>
                  <span className="text-gray-400 uppercase font-bold text-[10px] block">Reserved Arena Slots</span>
                  <span className="font-bold text-indigo-700 text-sm font-mono">{orderItems.length} Slot{orderItems.length > 1 ? "s" : ""}</span>
                </div>
              </div>

              {/* Special Requests */}
              {booking.special_requests && (
                <div className="text-xs space-y-1 bg-amber-50/60 p-3 rounded-xl border border-amber-200/60">
                  <span className="font-bold text-amber-900 block">Requested Arrangements & Setups:</span>
                  <p className="text-amber-800">{booking.special_requests}</p>
                </div>
              )}

              {/* Organization Notes */}
              {booking.organization_notes && (
                <div className="text-xs space-y-1 bg-gray-50 p-3 rounded-xl border border-gray-200">
                  <span className="font-bold text-gray-700 block">Staff / Internal Notes:</span>
                  <p className="text-gray-600">{booking.organization_notes}</p>
                </div>
              )}

              {/* Collect Balance Action Button */}
              {amountDue > 0 && canCollectPayment && (
                <div className="pt-1 flex items-center justify-between bg-amber-50 border border-amber-200 p-3 rounded-xl">
                  <div className="text-xs">
                    <span className="font-bold text-amber-900">Remaining Balance: ₹{amountDue.toLocaleString('en-IN')}</span>
                    <p className="text-[11px] text-amber-700">Collect payment upon arrival and mark reservation as fully paid.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleTogglePayment("Paid")}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm shadow-emerald-600/20 transition-all active:scale-95 shrink-0"
                  >
                    Collect Balance (₹{amountDue.toLocaleString('en-IN')})
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Items / Reserved Slots Card */}
          <div className="bg-white rounded-2xl border border-gray-200 p-6 sm:p-8 shadow-sm">
            <h2 className="text-lg font-bold text-gray-900 mb-6 border-b border-gray-100 pb-3 flex items-center justify-between">
              <span>{booking?.organization_name ? "Reserved Arena Slots" : "Items"} ({booking?.organization_name ? orderItems.length : totalQuantity})</span>
              {booking?.organization_name ? (
                <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200">
                  Fixed Quotation / Pure Reservation
                </span>
              ) : (
                <button
                  type="button"
                  onClick={handleOpenAddAddonModal}
                  className="px-3.5 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all"
                  title="Add an activity or addon (e.g. RC Excavator Activity) to this booking"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ Add Add-On</span>
                </button>
              )}
            </h2>

            <div className="space-y-6">
              {orderItems.map((item, idx) => {
                const isOrgReservation = Boolean(booking?.organization_name || item.organization_name);
                const itemQty = item.quantity || 1;
                const hasItemTotal = item.total_amount !== null && item.total_amount !== undefined && !isNaN(Number(item.total_amount));
                const catalogUnitPrice = item.ticket_price || 0;
                const catalogLineTotalWithGst = Math.round(catalogUnitPrice * itemQty * 1.18);
                const itemLineEffective = hasItemTotal ? Number(item.total_amount) : catalogLineTotalWithGst;
                const itemEffectiveSubtotalBeforeTax = Math.round((itemLineEffective / 1.18) * 100) / 100;
                const itemUnitPrice = itemQty > 0 ? (itemEffectiveSubtotalBeforeTax / itemQty) : 0;
                const isDiscounted = hasItemTotal && itemLineEffective < catalogLineTotalWithGst;
                const itemIsPaid = (item.payment_status || "").toLowerCase() === "paid";
                const itemIsPartiallyPaid = (item.payment_status || "").toLowerCase() === "partially paid";
                const itemIsRefunded = (item.payment_status || "").toLowerCase() === "refunded";
                const itemIsCanceled = (item.fulfillment_status || "").toLowerCase() === "canceled" || (item.fulfillment_status || "").toLowerCase() === "cancelled";
                const itemIsFulfilled = (item.fulfillment_status || "").toLowerCase() === "fulfilled" || (item.fulfillment_status || "").toLowerCase() === "attended";
                const itemIsNoShow = (item.fulfillment_status || "").toLowerCase() === "no show";
                const isAddonActivity = Boolean(
                  item.is_addon === 1 ||
                  (item.ticket_name && (
                    item.ticket_name.toUpperCase().includes("EXCAVATOR") ||
                    item.ticket_name.toUpperCase().includes("DUMP") ||
                    item.ticket_name.toUpperCase().includes("ADDON") ||
                    item.ticket_name.toUpperCase().includes("ADD-ON")
                  ))
                );

                return (
                  <div key={item.id || idx} className="flex flex-col sm:flex-row sm:items-start justify-between pb-6 border-b border-gray-100 gap-4 last:pb-0 last:border-0">
                    <div className="space-y-2 flex-1 min-w-0">
                      {/* Ticket Type & Sub-Category Band Row */}
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-extrabold text-gray-900 text-sm tracking-tight uppercase">
                          {isOrgReservation
                            ? `${booking?.organization_type || "Organisation"} Reservation Session`
                            : (item.ticket_name ? item.ticket_name.replace("_", " ") : "Havoc Funzone Pass")}
                        </span>

                        {/* Ticket Sub-Category Band Badge (if configured and not standard Participant) */}
                        {!isOrgReservation && !(() => {
                          const cleanName = (item.ticket_name || "").toUpperCase().replace(/[_\s-]+/g, "");
                          return cleanName === "PARTICIPANT";
                        })() && (() => {
                          const catBand = matchSubcategoryBand(item.ticket_name);
                          if (catBand) {
                            const badgeStyle = getWristbandBadgeStyle(catBand.color_hex);
                            return (
                              <span
                                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border shadow-xs"
                                style={{
                                  backgroundColor: badgeStyle.backgroundColor,
                                  borderColor: badgeStyle.borderColor,
                                  color: badgeStyle.color
                                }}
                              >
                                <span
                                  className="w-2.5 h-2.5 rounded-full border shrink-0 shadow-inner"
                                  style={{
                                    backgroundColor: catBand.color_hex,
                                    borderColor: badgeStyle.dotBorderColor
                                  }}
                                />
                                <span>{catBand.color_name} Band</span>
                              </span>
                            );
                          }
                          return null;
                        })()}

                        {/* Upgrade Package Button */}
                        {!isOrgReservation && !isAddonActivity && canManageStatus && !itemIsCanceled && (
                          <button
                            type="button"
                            onClick={() => handleOpenUpgradeModal(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-gradient-to-r from-indigo-50 to-violet-50 hover:from-indigo-100 hover:to-violet-100 text-indigo-700 border border-indigo-200 hover:border-indigo-300 transition-all shadow-2xs active:scale-95 cursor-pointer"
                            title={`Upgrade ${item.ticket_name} to higher package`}
                          >
                            <Sparkles className="w-3 h-3 text-indigo-600" />
                            <span>Upgrade</span>
                          </button>
                        )}

                        {/* Item Payment Status Badge */}
                        {itemIsRefunded ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-rose-50 text-rose-700 border border-rose-200">
                            REFUNDED
                          </span>
                        ) : itemIsPaid ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-green-50 text-green-700 border border-green-200">
                            PAID
                          </span>
                        ) : itemIsPartiallyPaid ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-yellow-50 text-yellow-800 border border-yellow-300">
                            PARTIALLY PAID
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-amber-50 text-amber-700 border border-amber-200">
                            UNPAID
                          </span>
                        )}

                        {/* Item Fulfillment Status Badge */}
                        {itemIsCanceled ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-red-50 text-red-600 border border-red-200">
                            CANCELED
                          </span>
                        ) : itemIsFulfilled ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-blue-50 text-blue-700 border border-blue-200">
                            FULFILLED
                          </span>
                        ) : itemIsNoShow ? (
                          <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-amber-100 text-amber-900 border border-amber-300">
                            NO SHOW
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-orange-50 text-orange-700 border border-orange-200">
                            UNFULFILLED
                          </span>
                        )}

                        {/* Ticket Type Wristband Assignment (Standard Participant has no category band) */}
                        {(() => {
                          const cleanName = (item.ticket_name || "").toUpperCase().replace(/[_\s-]+/g, "");
                          const isStandardParticipant = cleanName === "PARTICIPANT";
                          if (isStandardParticipant) return null;

                          if (editingBand?.id === item.id && editingBand?.type === 'category') {
                            return (
                              <div className="inline-flex flex-col gap-1.5 bg-gray-50 border border-indigo-400 rounded-xl p-2 shadow-xs">
                                <div className="flex items-center justify-between text-[10px] font-bold text-gray-700 uppercase tracking-wide border-b border-gray-200 pb-1">
                                  <span>Assign {item.ticket_name ? item.ticket_name.replace("_", " ") : "Ticket"} Band #{bandInputs.length > 1 ? ` (1 to ${bandInputs.length})` : ''}:</span>
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => handleSaveWristbandNumber(item, 'category')}
                                      disabled={isSavingBand}
                                      className="text-white bg-indigo-600 hover:bg-indigo-700 px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 shadow-xs"
                                      title="Save Ticket Bands"
                                    >
                                      <Check className="w-3 h-3" />
                                      <span>Save</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingBand(null)}
                                      disabled={isSavingBand}
                                      className="text-gray-500 hover:text-gray-700 p-0.5 hover:bg-gray-200 rounded"
                                      title="Cancel"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                  {bandInputs.map((val, bIdx) => (
                                    <div key={bIdx} className="flex items-center gap-1">
                                      {bandInputs.length > 1 && (
                                        <span className="text-[10px] font-black text-gray-400 font-mono">
                                          #{bIdx + 1}:
                                        </span>
                                      )}
                                      <input
                                        type="text"
                                        value={val}
                                        onChange={(e) => {
                                          const next = [...bandInputs];
                                          next[bIdx] = e.target.value;
                                          setBandInputs(next);
                                        }}
                                        placeholder={`Band ${bIdx + 1}`}
                                        className="w-24 text-xs font-semibold text-gray-900 bg-white border border-gray-300 rounded px-1.5 py-1 focus:outline-none focus:ring-1 focus:ring-indigo-500 font-mono"
                                        autoFocus={bIdx === 0}
                                        onKeyDown={(e) => {
                                          if (e.key === "Enter") handleSaveWristbandNumber(item, 'category');
                                          if (e.key === "Escape") setEditingBand(null);
                                        }}
                                      />
                                    </div>
                                  ))}
                                </div>
                                {bandAssignError && (
                                  <div className="text-[10px] font-bold text-red-600 bg-red-50 border border-red-200 rounded px-2 py-1 mt-1 leading-tight flex items-start gap-1">
                                    <span className="font-black text-red-500">⚠️</span>
                                    <span>{bandAssignError}</span>
                                  </div>
                                )}
                              </div>
                            );
                          }

                          if (item.category_wristband_number) {
                            return (
                              <div className="inline-flex items-center gap-1.5 flex-wrap">
                                <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 rounded">
                                  Ticket Band:
                                </span>
                                {item.category_wristband_number.split(/[\s,]+/).filter(Boolean).map((bCode: string, bIdx: number) => (
                                  <span key={bIdx} className="inline-flex items-center gap-1 bg-indigo-50 border border-indigo-300 text-indigo-900 px-2 py-0.5 rounded-full text-[11px] font-bold shadow-xs">
                                    <span className="text-indigo-600 text-xs font-black">#</span>
                                    <span><strong className="text-indigo-950 font-black font-mono">{bCode}</strong></span>
                                  </span>
                                ))}
                                <button
                                  onClick={() => handleStartEditBand(item, 'category')}
                                  className="text-indigo-700 hover:text-indigo-950 p-1 hover:bg-indigo-100 rounded-full transition-colors"
                                  title="Edit Assigned Ticket Bands"
                                >
                                  <Edit2 className="w-3 h-3" />
                                </button>
                              </div>
                            );
                          }

                          return (
                            <button
                              onClick={() => handleStartEditBand(item, 'category')}
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 border-dashed px-2.5 py-0.5 rounded-full transition-all shadow-2xs"
                              title={`Assign wristband numbers for ${item.ticket_name || 'Ticket'}`}
                            >
                              <span>+ Assign {item.ticket_name ? item.ticket_name.replace("_", " ") : "Ticket"} Band # ({Math.max(1, item.quantity || 1)})</span>
                            </button>
                          );
                        })()}
                      </div>

                      {/* Date Row */}
                      <div className="flex items-center gap-2 text-xs text-gray-500">
                        <span>Select Date:</span>
                        <strong className="text-gray-900 font-semibold">
                          {item.booking_date?.startsWith('2001-') ? item.booking_date.replace('2001-', '2026-') : item.booking_date}
                        </strong>
                        {canManageStatus && !itemIsCanceled && (
                          <button
                            type="button"
                            onClick={() => handleOpenRescheduleModal(item)}
                            className="text-gray-400 hover:text-indigo-600 p-0.5 rounded hover:bg-gray-100 transition-colors flex items-center gap-1"
                            title="Reschedule Date / Time Slot"
                          >
                            <Edit2 className="w-3 h-3" />
                            <span className="text-[10px] text-indigo-600 font-bold hover:underline">Reschedule</span>
                          </button>
                        )}
                      </div>

                      {/* Time Slot & Slot Band Row */}
                      <div className="text-xs text-gray-500 flex flex-wrap items-center gap-2 pt-0.5">
                        <span>Select Time Slot:</span>
                        <strong className="text-gray-900 font-bold">{item.time_slot || "Waiting List (Unassigned)"}</strong>
                        {canManageStatus && !itemIsCanceled && (
                          <button
                            type="button"
                            onClick={() => handleOpenRescheduleModal(item)}
                            className="text-gray-400 hover:text-indigo-600 p-0.5 rounded hover:bg-gray-100 transition-colors"
                            title="Reschedule Time Slot"
                          >
                            <Edit2 className="w-3 h-3" />
                          </button>
                        )}
                        {(() => {
                          const itemOrOrderTags = `${item.tags || ""} ${booking.tags || ""}`;
                          const origMatch = itemOrOrderTags.match(/\[Original District Slot:\s*([^\]]+)\]/i);
                          const isUnassignedSlot = !item.time_slot || item.time_slot.trim().toLowerCase() === "waiting list (unassigned)";
                          if (!isUnassignedSlot) return null;
                          return origMatch ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-300">
                              🕐 Original District Slot: {origMatch[1].trim()}
                            </span>
                          ) : null;
                        })()}
                        {isAddonActivity ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                            Add-on Activity (No Slot Band Required)
                          </span>
                        ) : (!item.time_slot || item.time_slot.trim().toLowerCase() === "waiting list (unassigned)") ? null : (
                          <>
                            {item.time_slot && (() => {
                              const band = getSlotWristbandColor(item.time_slot, item.slot_color, item.slot_color_name);
                              const badgeStyle = getWristbandBadgeStyle(band.hex);
                              return (
                                <span
                                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border shadow-xs"
                                  style={{
                                    backgroundColor: badgeStyle.backgroundColor,
                                    borderColor: badgeStyle.borderColor,
                                    color: badgeStyle.color
                                  }}
                                >
                                  <span
                                    className="w-2.5 h-2.5 rounded-full border shrink-0 shadow-inner"
                                    style={{
                                      backgroundColor: band.hex,
                                      borderColor: badgeStyle.dotBorderColor
                                    }}
                                  />
                                  <span>{band.name} Slot Band</span>
                                </span>
                              );
                            })()}

                            {/* Slot Wristband Number Section */}
                            {editingBand?.id === item.id && editingBand?.type === 'slot' ? (
                              <div className="inline-flex flex-col gap-1.5 bg-gray-50 border border-blue-400 rounded-xl p-2 shadow-xs">
                                <div className="flex items-center justify-between text-[10px] font-bold text-gray-500 uppercase tracking-wide border-b border-gray-200 pb-1">
                                  <span>Assign Slot Band #{bandInputs.length > 1 ? ` (1 to ${bandInputs.length})` : ''}:</span>
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => handleSaveWristbandNumber(item, 'slot')}
                                      disabled={isSavingBand}
                                      className="text-white bg-green-600 hover:bg-green-700 px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 shadow-xs"
                                      title="Save All Bands"
                                    >
                                      <Check className="w-3 h-3" />
                                      <span>Save</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingBand(null)}
                                      disabled={isSavingBand}
                                      className="text-gray-500 hover:text-gray-700 p-0.5 hover:bg-gray-200 rounded"
                                      title="Cancel"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                  {bandInputs.map((val, idx) => (
                                    <div key={idx} className="flex items-center gap-1">
                                      {bandInputs.length > 1 && (
                                        <span className="text-[10px] font-black text-gray-400 font-mono">
                                          #{idx + 1}:
                                        </span>
                                      )}
                                      <input
                                        type="text"
                                        value={val}
                                        onChange={(e) => {
                                          const next = [...bandInputs];
                                          next[idx] = e.target.value;
                                          setBandInputs(next);
                                        }}
                                        placeholder={`Band ${idx + 1}`}
                                        className="w-24 text-xs font-semibold text-gray-900 bg-white border border-gray-300 rounded px-1.5 py-1 focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono"
                                        autoFocus={idx === 0}
                                        onKeyDown={(e) => {
                                          if (e.key === "Enter") handleSaveWristbandNumber(item, 'slot');
                                          if (e.key === "Escape") setEditingBand(null);
                                        }}
                                      />
                                    </div>
                                  ))}
                                </div>
                                {bandAssignError && (
                                  <div className="text-[10px] font-bold text-red-600 bg-red-50 border border-red-200 rounded px-2 py-1 mt-1 leading-tight flex items-start gap-1">
                                    <span className="font-black text-red-500">⚠️</span>
                                    <span>{bandAssignError}</span>
                                  </div>
                                )}
                              </div>
                            ) : item.wristband_number ? (
                              <div className="inline-flex items-center gap-1.5 flex-wrap">
                                <span className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                                  Slot Band:
                                </span>
                                {item.wristband_number.split(/[\s,]+/).filter(Boolean).map((bCode: string, bIdx: number) => (
                                  <span key={bIdx} className="inline-flex items-center gap-1 bg-amber-50 border border-amber-300 text-amber-900 px-2 py-0.5 rounded-full text-[11px] font-bold shadow-xs">
                                    <span className="text-amber-600 text-xs font-black">#</span>
                                    <span><strong className="text-amber-950 font-black font-mono">{bCode}</strong></span>
                                  </span>
                                ))}
                                <button
                                  onClick={() => handleStartEditBand(item, 'slot')}
                                  className="text-amber-700 hover:text-amber-950 p-1 hover:bg-amber-100 rounded-full transition-colors"
                                  title="Edit Assigned Slot Bands"
                                >
                                  <Edit2 className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <button
                                onClick={() => handleStartEditBand(item, 'slot')}
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 border border-blue-200 border-dashed px-2.5 py-0.5 rounded-full transition-all shadow-2xs"
                              >
                                <span>+ Assign Slot Band # ({Math.max(1, item.quantity || 1)})</span>
                              </button>
                            )}
                          </>
                        )}
                      </div>
                      {/* VIP Simulator Perks Section */}
                      {(() => {
                        const isVipTicket = item.ticket_name && (item.ticket_name.toUpperCase().includes("VIP") || item.has_simulator_perk === 1);
                        const hasSimData = Boolean(item.simulator_name || item.simulator_slot);
                        const isPending = !hasSimData || 
                          (item.simulator_name && item.simulator_name.toLowerCase().includes("pending")) || 
                          (item.simulator_slot && item.simulator_slot.toLowerCase().includes("pending"));

                        if (!isVipTicket && !hasSimData) return null;

                        if (hasSimData && !isPending) {
                          return (
                            <div className="max-w-md space-y-1">
                              <SimPerkBadgeList
                                simNameStr={item.simulator_name}
                                simSlotStr={item.simulator_slot}
                              />
                              {canManageStatus && !itemIsCanceled && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenSimModal(item)}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-orange-600 hover:text-orange-700 bg-orange-100/70 hover:bg-orange-100 px-2 py-0.5 rounded-md transition-colors cursor-pointer"
                                  title="Change Simulator Rig or Slot"
                                >
                                  <Gamepad2 className="w-3 h-3" />
                                  <span>Change Simulator / Slot ✎</span>
                                </button>
                              )}
                            </div>
                          );
                        }

                        if (isVipTicket && canManageStatus && !itemIsCanceled) {
                          return (
                            <div className="mt-2 rounded-xl border border-amber-300 bg-amber-50/80 p-2.5 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2 max-w-md">
                              <div className="flex items-center gap-1.5 font-bold">
                                <span className="text-sm">⚠️</span>
                                <span className="text-[11px] font-black uppercase tracking-wider text-amber-800">
                                  VIP Simulator Perk: Slot Pending
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleOpenSimModal(item)}
                                className="inline-flex items-center gap-1 text-xs font-black text-white bg-amber-600 hover:bg-amber-700 px-3 py-1 rounded-lg transition-colors shadow-2xs cursor-pointer active:scale-95"
                              >
                                <Gamepad2 className="w-3.5 h-3.5" />
                                <span>+ Assign Simulator Slot</span>
                              </button>
                            </div>
                          );
                        }

                        return null;
                      })()}
                    </div>

                    <div className="flex items-center gap-6 self-start sm:self-auto text-sm">
                      {isOrgReservation ? (
                        <div className="text-right">
                          <span className="inline-block px-3 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-bold text-xs border border-emerald-200">
                            🔒 Pure Slot Reservation
                          </span>
                        </div>
                      ) : (
                        <div className="flex flex-col items-end gap-1.5">
                          <div className="flex items-center gap-4 sm:gap-6 text-sm">
                            <div className="text-right">
                              {isDiscounted && catalogUnitPrice > 0 && (
                                <span className="text-xs text-slate-400 line-through mr-1.5 font-mono">
                                  ₹{catalogUnitPrice.toFixed(2)}
                                </span>
                              )}
                              <span className={`font-mono font-bold ${isDiscounted ? "text-emerald-600 font-extrabold text-sm sm:text-base" : "text-gray-900"}`}>
                                ₹{itemUnitPrice.toFixed(2)}
                              </span>
                            </div>
                            <span className="text-gray-400 font-bold text-xs sm:text-sm font-mono">× {itemQty}</span>
                            <div className="text-right">
                              <span className="font-heading font-black text-[#0d1b2a] text-base sm:text-lg font-mono">
                                ₹{itemLineEffective.toFixed(2)}
                              </span>
                            </div>
                          </div>
                          {isDiscounted && catalogUnitPrice > 0 && (
                            <span className="text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded font-semibold font-mono">
                              Catalog: ₹{catalogUnitPrice.toFixed(2)} (Promo applied)
                            </span>
                          )}
                        </div>
                      )}

                      {/* Delete / Remove Product Button */}
                      {orderItems.length > 1 && canManageStatus && (
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(item.id, item.ticket_name)}
                          disabled={isDeletingItemId === item.id}
                          className="p-1.5 rounded-lg text-red-500 hover:text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 transition-all ml-2 shrink-0 flex items-center gap-1 shadow-2xs active:scale-95"
                          title={`Delete ${item.ticket_name || 'product'} from this order`}
                        >
                          {isDeletingItemId === item.id ? (
                            <Loader2 className="w-4 h-4 animate-spin text-red-600" />
                          ) : (
                            <>
                              <Trash2 className="w-3.5 h-3.5 text-red-600" />
                              <span className="text-[11px] font-bold text-red-700">Delete</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Payment Info Card */}
          {!booking?.organization_name && (
            <div className="bg-white rounded-2xl border border-gray-200 p-6 sm:p-8 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                <h2 className="text-lg font-bold text-gray-900">Payment info</h2>
                {isPaid ? (
                  <span className="px-2.5 py-0.5 rounded text-xs font-black uppercase bg-green-50 text-green-700 border border-green-200">
                    PAID
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded text-xs font-black uppercase bg-amber-50 text-amber-700 border border-amber-200">
                    UNPAID
                  </span>
                )}
              </div>

              <div className="space-y-2.5 pt-1 text-sm text-gray-600">
                <div className="flex justify-between items-center">
                  <span className="text-gray-500">Subtotal</span>
                  <span className="font-medium text-gray-900">₹{itemsSubtotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-gray-500">Shipping / Desk Booking</span>
                  <span className="text-green-600 font-bold">Free</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-gray-500">Tax (18% GST)</span>
                  <span className="font-medium text-gray-900">₹{taxGst.toFixed(2)}</span>
                </div>
              </div>

              <div className="pt-4 border-t border-gray-100 flex justify-between items-center text-xl font-black text-gray-900">
                <span>Total</span>
                <span className="text-2xl text-[#0d1b2a]">₹{totalAmount.toFixed(2)}</span>
              </div>

              <div className="flex justify-between items-center text-sm font-semibold text-gray-500 pt-1">
                <span>Amount due</span>
                <span className={amountDue > 0 ? "text-amber-600 font-bold" : "text-gray-900 font-medium"}>
                  ₹{amountDue.toFixed(2)}
                </span>
              </div>

              {/* Transaction ID / Payment Reference Section */}
              <div className="pt-3 border-t border-gray-100 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">
                    Transaction ID / Payment Ref
                  </span>
                  {canCollectPayment && !isEditingPaymentRef && (
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentRefInput(booking.payment_ref || "");
                        setIsEditingPaymentRef(true);
                      }}
                      className="text-xs font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1 transition-colors"
                    >
                      <Edit2 className="w-3 h-3" />
                      <span>{booking.payment_ref ? "Edit" : "+ Add Transaction ID"}</span>
                    </button>
                  )}
                </div>

                {isEditingPaymentRef ? (
                  <div className="flex items-center gap-2 pt-1 animate-in fade-in duration-150">
                    <input
                      type="text"
                      value={paymentRefInput}
                      onChange={(e) => setPaymentRefInput(e.target.value)}
                      placeholder="e.g. UPI Ref / Cash / POS Slip"
                      className="flex-1 bg-gray-50 border border-gray-300 rounded-xl px-3 py-1.5 text-xs font-medium text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      autoFocus
                    />
                    <button
                      type="button"
                      disabled={isSavingRef}
                      onClick={handleSavePaymentRef}
                      className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs transition-colors shadow-xs disabled:opacity-50"
                    >
                      {isSavingRef ? "Saving..." : "Save"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditingPaymentRef(false);
                        setPaymentRefInput(booking.payment_ref || "");
                      }}
                      className="px-2.5 py-1.5 text-gray-500 hover:text-gray-700 text-xs font-semibold"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="bg-gray-50/80 border border-gray-200/80 rounded-xl px-3 py-2 text-xs font-mono font-bold text-gray-800 flex items-center justify-between">
                    <span className="truncate">
                      {booking.payment_ref ? booking.payment_ref : <span className="font-sans text-gray-400 font-normal italic">No transaction reference recorded</span>}
                    </span>
                  </div>
                )}
              </div>

              {/* District Zomato vs Direct Upgrade Billing Breakdown */}
              {(() => {
                const combinedTags = orderItems.map((i) => i.tags || "").join(" ") || (booking.tags || "");
                const combinedRef = orderItems.map((i) => i.payment_ref || "").find((r) => r.toUpperCase().includes("DISTRICT")) || booking.payment_ref || "";
                const split = parseDistrictBillingBreakdown({
                  tags: combinedTags,
                  paymentRef: combinedRef,
                  totalAmount,
                });
                if (!split.isDistrict) return null;
                return (
                  <div className="mt-3 p-3.5 rounded-xl bg-purple-50/70 border border-purple-200 space-y-2 text-xs">
                    <div className="flex items-center justify-between border-b border-purple-200/70 pb-1.5">
                      <span className="font-black uppercase tracking-wider text-purple-900 text-[11px]">
                        District Zomato Billing Split
                      </span>
                      {split.districtCode && (
                        <span className="font-mono font-black text-[10px] bg-purple-200/80 text-purple-950 px-2 py-0.5 rounded">
                          {split.districtCode}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-purple-950">
                      <span>Original District Zomato Order</span>
                      <span className="font-mono font-bold">₹{split.originalDistrictAmount.toFixed(2)}</span>
                    </div>
                    {split.hasUpgradeOrExtra && (
                      <div className="flex items-center justify-between text-emerald-800">
                        <span>
                          Direct Upgrade (Havoc)
                          {split.directRef ? <span className="block text-[10px] font-mono text-emerald-700">Ref: {split.directRef}</span> : null}
                        </span>
                        <span className="font-mono font-bold">+₹{split.directExtraAmount.toFixed(2)}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between font-black text-gray-900 pt-1.5 border-t border-purple-200/70">
                      <span>Total Order Value</span>
                      <span className="font-mono">₹{totalAmount.toFixed(2)}</span>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

        </div>

        {/* Right Column (Order info + Tags) */}
        <div className="lg:col-span-4 space-y-6">

          {/* Order Info Card */}
          <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm">
            <h2 className="text-base font-bold text-gray-900 mb-4 border-b border-gray-100 pb-3">
              Order info
            </h2>

            <div className="space-y-3.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">Contact info</p>
                {canManageStatus && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditingContact(!isEditingContact);
                      setContactNameInput(booking.customer_name || "");
                      setContactPhoneInput(booking.customer_phone || "");
                      setContactEmailInput(booking.customer_email || "");
                      setContactError(null);
                    }}
                    className="text-xs font-bold text-[#ff5a1f] hover:underline flex items-center gap-1"
                  >
                    <Edit2 className="w-3 h-3" />
                    <span>{isEditingContact ? "Cancel" : "Edit"}</span>
                  </button>
                )}
              </div>

              {isEditingContact ? (
                <div className="space-y-3 pt-1">
                  <div>
                    <label className="text-[11px] font-bold text-gray-700 block mb-1">Customer Name</label>
                    <input
                      type="text"
                      value={contactNameInput}
                      onChange={(e) => setContactNameInput(e.target.value)}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]"
                      placeholder="Customer Name"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-gray-700 block mb-1">Phone Number</label>
                    <input
                      type="text"
                      value={contactPhoneInput}
                      onChange={(e) => setContactPhoneInput(e.target.value)}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]"
                      placeholder="e.g. 9845013819"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-gray-700 block mb-1">Email (Optional)</label>
                    <input
                      type="email"
                      value={contactEmailInput}
                      onChange={(e) => setContactEmailInput(e.target.value)}
                      className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]"
                      placeholder="e.g. customer@example.com"
                    />
                  </div>
                  {contactError && (
                    <p className="text-[11px] text-red-600 font-bold bg-red-50 p-2 rounded-lg border border-red-200">{contactError}</p>
                  )}
                  <div className="flex gap-2 justify-end pt-1">
                    <button
                      type="button"
                      onClick={() => setIsEditingContact(false)}
                      className="text-xs text-gray-500 hover:text-gray-700 px-3 py-1.5"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveContact}
                      disabled={isSavingContact}
                      className="text-xs bg-[#ff5a1f] hover:bg-[#e04812] text-white px-3.5 py-1.5 rounded-xl font-bold flex items-center gap-1 shadow-xs disabled:opacity-50"
                    >
                      {isSavingContact && <Loader2 className="w-3 h-3 animate-spin" />}
                      <span>Save Contact</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-[#ff5a1f]/10 text-[#ff5a1f] font-black text-xs flex items-center justify-center shrink-0 border border-[#ff5a1f]/20">
                      {booking.customer_name ? booking.customer_name.charAt(0).toUpperCase() : "G"}
                    </div>
                    <div className="font-bold text-gray-900 text-sm">
                      {booking.customer_name || "Guest Customer"}
                    </div>
                  </div>

                  <div className="text-xs text-gray-600 space-y-1.5 pt-1 border-t border-gray-100">
                    <p className="flex items-center gap-2">
                      <span className="text-gray-400">Email:</span>
                      <span className="font-medium text-gray-900">{booking.customer_email || "No email"}</span>
                    </p>
                    <p className="flex items-center gap-2">
                      <span className="text-gray-400">Phone:</span>
                      <span className="font-medium text-gray-900">{booking.customer_phone || "No phone"}</span>
                    </p>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Reschedule History Card */}
          {(() => {
            const legacyReschedCount = (booking.tags && booking.tags.toLowerCase().includes('resched'))
              ? (booking.tags.match(/resched/gi) || []).length
              : 0;
            const effectiveRescheduleCount = Math.max(Number(booking.reschedule_count || 0), legacyReschedCount);
            if (effectiveRescheduleCount <= 0) return null;

            return (
              <div className="bg-white rounded-2xl border border-purple-200 p-6 shadow-sm space-y-3">
                <div className="flex items-center justify-between border-b border-purple-100 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="p-1.5 rounded-lg bg-purple-100 text-purple-700">
                      <RotateCcw className="w-4 h-4 font-black" />
                    </span>
                    <div>
                      <h2 className="text-sm font-bold text-gray-900">Reschedule Audit</h2>
                      <p className="text-[11px] text-gray-500">
                        Rescheduled {effectiveRescheduleCount} time{effectiveRescheduleCount > 1 ? 's' : ''}
                      </p>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-purple-100 text-purple-800 text-[10px] font-black uppercase tracking-wider border border-purple-200">
                    {effectiveRescheduleCount}x Changed
                  </span>
                </div>

                {/* Reschedule Timeline / History list */}
                <div className="space-y-2 pt-1">
                  {(() => {
                    let historyEntries: any[] = [];
                    try {
                      if (booking.reschedule_history) {
                        const parsed = JSON.parse(booking.reschedule_history);
                        if (Array.isArray(parsed)) historyEntries = parsed;
                      }
                    } catch {}

                    if (historyEntries.length === 0) {
                      const tagNotes: string[] = booking.tags ? (booking.tags.match(/\[Rescheduled[^\]]*\]/gi) || []) : [];
                      return (
                        <div className="space-y-2">
                          {tagNotes.length > 0 ? (
                            tagNotes.map((tag: string, i: number) => (
                              <div key={i} className="p-3 rounded-xl bg-purple-50/50 border border-purple-100 text-xs space-y-1">
                                <span className="text-[10px] font-black uppercase tracking-wider text-purple-700 bg-purple-100/80 px-1.5 py-0.5 rounded">
                                  Change #{i + 1}
                                </span>
                                <p className="font-semibold text-purple-950 mt-1">
                                  {tag.replace(/^\[|\]$/g, '')}
                                </p>
                                {booking.rescheduled_at && (
                                  <p className="text-[10px] text-gray-500">
                                    {formatDateTime(booking.rescheduled_at)}
                                  </p>
                                )}
                              </div>
                            ))
                          ) : (
                            <div className="text-xs text-gray-600 bg-purple-50/50 p-3 rounded-xl border border-purple-100">
                              <p className="font-semibold text-purple-950">
                                Rescheduled to {booking.booking_date} ({booking.time_slot})
                              </p>
                              {booking.rescheduled_at && (
                                <p className="text-[11px] text-gray-500 mt-0.5">
                                  Updated on {formatDateTime(booking.rescheduled_at)}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    }

                    return historyEntries.map((entry, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-xl bg-purple-50/50 border border-purple-100 text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-black uppercase tracking-wider text-purple-700 bg-purple-100/80 px-1.5 py-0.5 rounded">
                            Change #{entry.reschedule_number || idx + 1}
                          </span>
                          {entry.rescheduled_at && (
                            <span className="text-[10px] text-gray-500">
                              {formatDateTime(entry.rescheduled_at)}
                            </span>
                          )}
                        </div>
                        <div className="text-gray-800">
                          <div className="flex items-center gap-1.5 text-gray-400 text-[11px]">
                            <span>From:</span>
                            <span className="line-through text-gray-500 font-medium">
                              {entry.from_date || 'Previous Date'} ({entry.from_slot || 'Previous Slot'})
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 text-purple-900 font-bold text-xs mt-0.5">
                            <span>To:</span>
                            <span>
                              {entry.to_date || booking.booking_date} ({entry.to_slot || booking.time_slot})
                            </span>
                          </div>
                        </div>
                        {entry.scope && (
                          <div className="text-[10px] text-gray-500">
                            Scope: <strong className="text-gray-700 capitalize">{entry.scope === 'order' ? 'All items in order' : 'Single line item'}</strong>
                          </div>
                        )}
                      </div>
                    ));
                  })()}
                </div>

                {canManageStatus && (
                  <div className="pt-2 border-t border-purple-100 flex items-center gap-2">
                    {!isCanceled && (
                      <button
                        type="button"
                        onClick={() => handleOpenRescheduleModal()}
                        className="flex-1 py-2 rounded-xl text-xs font-bold text-purple-700 hover:text-purple-900 hover:bg-purple-50 border border-purple-200 transition-colors flex items-center justify-center gap-1.5"
                      >
                        <Calendar className="w-3.5 h-3.5" />
                        <span>Reschedule</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleClearReschedule}
                      disabled={isClearingReschedule}
                      title="Reset reschedule count to 0 and remove reschedule badge"
                      className="py-2 px-3 rounded-xl text-xs font-semibold text-gray-500 hover:text-rose-600 hover:bg-rose-50 border border-gray-200 hover:border-rose-200 transition-colors flex items-center justify-center gap-1 shrink-0"
                    >
                      {isClearingReschedule ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                      <span>Clear</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Tags Card */}
          <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm space-y-3">
            <div className="flex items-center gap-2 border-b border-gray-100 pb-3">
              <Tag className="w-4 h-4 text-[#ff5a1f]" />
              <h2 className="text-base font-bold text-gray-900">Tags</h2>
            </div>

            {isEditingTags ? (
              <div className="space-y-2">
                <input
                  type="text"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="e.g. VIP, Birthday, Desk"
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]"
                />
                <div className="flex gap-2 justify-end">
                  <button
                    onClick={() => setIsEditingTags(false)}
                    className="text-xs text-gray-500 hover:text-gray-700 px-2 py-1"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSaveTags}
                    className="text-xs bg-[#ff5a1f] text-white px-3 py-1 rounded-lg font-bold hover:bg-[#e04812]"
                  >
                    Save
                  </button>
                </div>
              </div>
            ) : (
              <div
                onClick={() => setIsEditingTags(true)}
                className="border border-dashed border-gray-300 hover:border-[#ff5a1f] rounded-xl p-3 text-center cursor-pointer transition-colors text-xs text-gray-500 hover:text-[#ff5a1f]"
              >
                {booking.tags ? (
                  <span className="bg-gray-100 text-gray-800 px-2.5 py-1 rounded-md font-semibold">
                    {booking.tags}
                  </span>
                ) : (
                  <span>+ Assign Tags</span>
                )}
              </div>
            )}
          </div>

        </div>

      </div>

      {/* Add Add-On / Activity Modal */}
      {isAddAddonModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-gray-100 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2">
                <span className="p-1.5 rounded-lg bg-orange-100 text-orange-600">
                  <Plus className="w-4 h-4 font-black" />
                </span>
                <h3 className="font-bold text-gray-900 text-base">Add Activity / Add-On</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsAddAddonModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">
                  Select Activity / Add-On
                </label>
                {availableAddons.length > 0 ? (
                  <select
                    value={selectedAddonId}
                    onChange={(e) => setSelectedAddonId(Number(e.target.value))}
                    className="w-full text-xs font-semibold text-gray-900 bg-gray-50 border border-gray-300 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-orange-500"
                  >
                    {availableAddons.map((addon) => {
                      const withGst = Math.round(Number(addon.price || 0) * 1.18);
                      return (
                        <option key={addon.id} value={addon.id}>
                          {addon.name} — ₹{addon.price} (+ 18% GST = ₹{withGst})
                        </option>
                      );
                    })}
                  </select>
                ) : (
                  <p className="text-xs text-gray-500 italic">No add-ons found in catalog.</p>
                )}
              </div>

              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">
                  Quantity
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={addonQuantity}
                    onChange={(e) => setAddonQuantity(Math.max(1, parseInt(e.target.value) || 1))}
                    className="w-24 text-xs font-semibold text-gray-900 bg-gray-50 border border-gray-300 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-orange-500 font-mono"
                  />
                  <span className="text-xs text-gray-600 font-medium">
                    Total with GST:{" "}
                    <strong className="text-gray-900 font-bold">
                      ₹{(() => {
                        const sel = availableAddons.find(a => a.id === Number(selectedAddonId));
                        const p = sel ? Number(sel.price || 0) : 300;
                        return Math.round(p * addonQuantity * 1.18).toLocaleString('en-IN');
                      })()}
                    </strong>
                  </span>
                </div>
              </div>

              {booking?.applied_coupon && (
                <label className="flex items-center gap-2.5 p-3 rounded-xl bg-purple-50/70 border border-purple-200 cursor-pointer text-xs font-semibold text-purple-900">
                  <input
                    type="checkbox"
                    checked={addonApplyCoupon}
                    onChange={(e) => setAddonApplyCoupon(e.target.checked)}
                    className="w-4 h-4 rounded text-[#ff5a1f] focus:ring-[#ff5a1f]"
                  />
                  <span>
                    Apply order coupon (<strong className="font-mono">{booking.applied_coupon}</strong>) to this add-on
                  </span>
                </label>
              )}

              {addonError && (
                <div className="text-xs text-red-600 font-bold bg-red-50 border border-red-200 p-2.5 rounded-xl flex items-start gap-1.5">
                  <span>⚠️</span>
                  <span>{addonError}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setIsAddAddonModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-100 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAddAddonSubmit}
                disabled={isSubmittingAddon || !selectedAddonId}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-orange-500 hover:bg-orange-600 text-white shadow-sm disabled:opacity-50 transition-all flex items-center gap-1.5 active:scale-95"
              >
                {isSubmittingAddon && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Add to Order</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Upgrade Package Modal */}
      {isUpgradeModalOpen && upgradingItem && (() => {
        const currentQty = Math.max(1, upgradingItem.quantity || 1);
        const effectiveUpgradeQty = Math.min(currentQty, Math.max(1, upgradeQty || 1));
        const currentUnitPrice = Number(upgradingItem.ticket_price || 0);
        const selectedTarget = upgradeTicketsList.find(t => t.id === Number(targetUpgradeTicketId));
        const currentTotalFull = Number(upgradingItem.total_amount || 0);
        const portionOriginalTotal = effectiveUpgradeQty < currentQty
          ? Math.round((currentTotalFull / currentQty) * effectiveUpgradeQty)
          : currentTotalFull;

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
            <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-gray-100 space-y-4 max-h-[90vh] overflow-y-auto">
              {/* Modal Header */}
              <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                <div className="flex items-center gap-2">
                  <span className="p-1.5 rounded-lg bg-indigo-100 text-indigo-700">
                    <Sparkles className="w-4 h-4 font-black" />
                  </span>
                  <div>
                    <h3 className="font-bold text-gray-900 text-base">Upgrade / Downgrade Ticket Package</h3>
                    <p className="text-xs text-gray-500">Upgrade all or selected ticket(s) — balance goes to Amount Due</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsUpgradeModalOpen(false)}
                  className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Current Ticket Info Box */}
              <div className="p-3.5 bg-gray-50 rounded-xl border border-gray-200 text-xs space-y-2.5">
                <span className="text-[10px] uppercase font-bold text-gray-400 tracking-wider block">Current Package</span>
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-gray-900 text-sm uppercase">
                    {upgradingItem.ticket_name ? upgradingItem.ticket_name.replace("_", " ") : "Ticket"}
                  </span>
                  <span className="font-mono font-bold text-gray-700">
                    ₹{currentUnitPrice.toLocaleString('en-IN')} × {currentQty} = ₹{Math.round(currentUnitPrice * currentQty * 1.18).toLocaleString('en-IN')} (incl. GST)
                  </span>
                </div>

                {/* Partial Quantity Selector when more than 1 ticket in this row */}
                {currentQty > 1 && (
                  <div className="pt-2.5 border-t border-gray-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-gray-800 block text-[11px]">
                        How many tickets to upgrade?
                      </span>
                      <span className="text-[10px] text-gray-500">
                        {effectiveUpgradeQty < currentQty
                          ? `${effectiveUpgradeQty} will be upgraded • ${currentQty - effectiveUpgradeQty} stays ${upgradingItem.ticket_name ? upgradingItem.ticket_name.replace("_", " ") : "current"}`
                          : `All ${currentQty} tickets will be upgraded`}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {Array.from({ length: currentQty }).map((_, idx) => {
                        const q = idx + 1;
                        const active = effectiveUpgradeQty === q;
                        return (
                          <button
                            key={q}
                            type="button"
                            onClick={() => setUpgradeQty(q)}
                            className={`px-3 py-1 rounded-lg text-xs font-black border transition-all cursor-pointer ${
                              active
                                ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                                : "bg-white text-gray-700 border-gray-300 hover:border-indigo-400"
                            }`}
                          >
                            {q === currentQty ? `All (${q})` : q}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Target Package Selection */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-gray-700 block">Select Upgraded Package</label>
                <div className="grid grid-cols-1 gap-2">
                  {upgradeTicketsList.map((t) => {
                    const isSelected = Number(targetUpgradeTicketId) === t.id;
                    const tPrice = Number(t.price || 0);
                    const diffPerPerson = tPrice - currentUnitPrice;
                    const diffTotalWithGst = Math.round(diffPerPerson * currentQty * 1.18);
                    return (
                      <label
                        key={t.id}
                        onClick={() => setTargetUpgradeTicketId(t.id)}
                        className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer transition-all ${isSelected
                            ? "border-indigo-600 bg-indigo-50/70 shadow-xs ring-1 ring-indigo-500"
                            : "border-gray-200 bg-white hover:bg-gray-50"
                          }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="radio"
                            name="upgradeTicket"
                            checked={isSelected}
                            onChange={() => setTargetUpgradeTicketId(t.id)}
                            className="text-indigo-600 focus:ring-indigo-500"
                          />
                          <div>
                            <span className="font-extrabold text-gray-900 text-xs uppercase block">
                              {t.name ? t.name.replace("_", " ") : "Package"}
                            </span>
                            <span className="text-[11px] text-gray-500">
                              Base: ₹{tPrice.toLocaleString('en-IN')} (+ 18% GST = ₹{Math.round(tPrice * 1.18).toLocaleString('en-IN')})
                            </span>
                          </div>
                        </div>

                        <div className="text-right">
                          <span className={`text-xs font-bold px-2.5 py-1 rounded-lg border transition-colors ${
                            isSelected ? "bg-indigo-600 text-white border-indigo-600 shadow-2xs" : "bg-gray-100 text-gray-700 border-gray-200"
                          }`}>
                            {isSelected ? "Selected" : "Select"}
                          </span>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* VIP Simulator Perk Allocation Box (If upgrading to VIP Participant / Simulator Perk Ticket) */}
              {selectedTarget && (selectedTarget.has_simulator_perk === 1 || (selectedTarget.name && selectedTarget.name.toUpperCase().includes("VIP_PARTICIPANT"))) && (() => {
                const perkDuration = selectedTarget.perk_duration_mins || (selectedTarget.name.toUpperCase().includes("VIP_PARTICIPANT") ? 60 : 30);
                const requiredSlotsPerTicket = perkDuration >= 60 ? Math.floor(perkDuration / 30) : 1;

                return (
                  <div className="p-4 bg-orange-50/70 rounded-2xl border-2 border-orange-200 text-xs space-y-3.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="p-1 rounded-md bg-[#ff5a1f] text-white shadow-2xs">
                          <Gamepad2 className="w-4 h-4" />
                        </span>
                        <div>
                          <span className="font-black text-gray-900 text-sm block">
                            VIP Simulator Perk Allocation
                          </span>
                          <span className="text-[11px] text-orange-800">
                            {requiredSlotsPerTicket > 1
                              ? `Included: 1-Hour Sim Podium session per participant (${effectiveUpgradeQty} ${effectiveUpgradeQty === 1 ? 'person' : 'people'} • 2 × 30-min sessions each)`
                              : `Included: 30-min session per participant (${effectiveUpgradeQty} ${effectiveUpgradeQty === 1 ? 'person' : 'people'})`}
                          </span>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-orange-200/80 text-orange-950 font-mono">
                        {requiredSlotsPerTicket > 1 ? "Included (1 Hour)" : "Included"}
                      </span>
                    </div>

                    {/* Choice: Now vs Later */}
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <label
                        onClick={() => setUpgradeSimChoice("now")}
                        className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition-all ${
                          upgradeSimChoice === "now"
                            ? "border-[#ff5a1f] bg-white shadow-xs font-bold text-orange-950 ring-1 ring-orange-400"
                            : "border-orange-200 bg-orange-50/40 text-gray-600 hover:bg-white"
                        }`}
                      >
                        <input
                          type="radio"
                          name="upgradeSimChoice"
                          checked={upgradeSimChoice === "now"}
                          onChange={() => setUpgradeSimChoice("now")}
                          className="text-orange-600 focus:ring-orange-500"
                        />
                        <span>Assign Rig & Slot Now</span>
                      </label>

                      <label
                        onClick={() => setUpgradeSimChoice("later")}
                        className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition-all ${
                          upgradeSimChoice === "later"
                            ? "border-amber-500 bg-white shadow-xs font-bold text-amber-950 ring-1 ring-amber-400"
                            : "border-orange-200 bg-orange-50/40 text-gray-600 hover:bg-white"
                        }`}
                      >
                        <input
                          type="radio"
                          name="upgradeSimChoice"
                          checked={upgradeSimChoice === "later"}
                          onChange={() => setUpgradeSimChoice("later")}
                          className="text-amber-600 focus:ring-amber-500"
                        />
                        <span>Assign Later at Reception</span>
                      </label>
                    </div>

                    {upgradeSimChoice === "later" ? (
                      <div className="p-3 bg-amber-50 rounded-xl border border-amber-200/80 text-[11px] text-amber-900 space-y-1">
                        <span className="font-bold flex items-center gap-1.5 text-amber-950">
                          <span>🕒</span>
                          <span>Pending Desk Allocation</span>
                        </span>
                        <p>
                          The ticket will upgrade immediately to <strong>{selectedTarget.name ? selectedTarget.name.replace("_", " ") : "VIP Package"}</strong>. The simulator session will be saved as <em>Pending Desk Assignment</em>, and reception or the simulator operator can assign the specific machine & 30-min time slot when the guest checks in.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3.5 pt-1">
                        {Array.from({ length: effectiveUpgradeQty }).map((_, pIdx) => {
                          return (
                            <div key={pIdx} className="bg-white rounded-xl border border-orange-200 p-3 shadow-2xs space-y-3">
                              <div className="flex items-center justify-between border-b border-orange-100 pb-2">
                                <span className="font-extrabold text-xs text-gray-900 uppercase tracking-tight flex items-center gap-1.5">
                                  <span className="w-5 h-5 rounded-full bg-orange-100 text-[#ff5a1f] flex items-center justify-center text-[10px] font-black">
                                    {pIdx + 1}
                                  </span>
                                  <span>{effectiveUpgradeQty > 1 ? `Participant #${pIdx + 1}` : (requiredSlotsPerTicket > 1 ? 'VIP Participant Simulator Allocation' : 'Simulator Rig & Slot Selection')}</span>
                                </span>
                                <span className="text-[10px] font-bold text-orange-950 uppercase tracking-wider bg-orange-100/80 px-2 py-0.5 rounded-full">
                                  {requiredSlotsPerTicket > 1 ? "1 Hour (2 Sessions)" : "30-Min Session"}
                                </span>
                              </div>

                              <div className="space-y-3">
                                {Array.from({ length: requiredSlotsPerTicket }).map((_, sIdx) => {
                                  const globalIdx = pIdx * requiredSlotsPerTicket + sIdx;
                                  const currentSel = upgradeSimSelections[globalIdx] || { simName: availableSimulators[0]?.name || "Flight Sim Pro (Airbus Edition)", simSlot: "" };
                                  const itemDate = upgradingItem?.booking_date || booking?.booking_date || new Date().toISOString().split("T")[0];
                                  const visitSlot = upgradingItem?.time_slot || booking?.time_slot || "";
                                  const availableSlots = getAvailableSimulatorSlots(visitSlot, showAllUpgradeSlots);
                                  const takenList = takenSimSlotsMap[`${currentSel.simName}_${itemDate}`] || [];

                                  return (
                                    <div key={sIdx} className={`rounded-xl p-2.5 space-y-2.5 border ${requiredSlotsPerTicket > 1 ? "bg-orange-50/30 border-orange-200/70" : "border-transparent !p-0"}`}>
                                      <div className="flex items-center justify-between">
                                        <span className="font-bold text-[11px] text-gray-800 uppercase tracking-tight">
                                          {requiredSlotsPerTicket > 1 ? `Session ${sIdx + 1} (30 Mins)` : "Selection"}
                                        </span>
                                        {currentSel.simSlot ? (
                                          <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold text-[10px] border border-emerald-200">
                                            ✓ Slot: {currentSel.simSlot}
                                          </span>
                                        ) : (
                                          <span className="text-[10px] text-amber-700 font-bold">
                                            * Select 30-min slot
                                          </span>
                                        )}
                                      </div>

                                      {/* Simulator Rig Selector */}
                                      <div>
                                        <label className="text-[10px] uppercase font-bold text-gray-500 block mb-1">
                                          Choose Simulator Rig {requiredSlotsPerTicket > 1 ? `(Session ${sIdx + 1})` : ''}
                                        </label>
                                        <select
                                          value={currentSel.simName}
                                          onChange={(e) => {
                                            const newSim = e.target.value;
                                            const next = [...upgradeSimSelections];
                                            next[globalIdx] = { simName: newSim, simSlot: "" };
                                            setUpgradeSimSelections(next);
                                            loadTakenSlotsForSim(newSim, itemDate);
                                          }}
                                          className="w-full text-xs font-bold text-gray-900 bg-gray-50 border border-gray-300 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-orange-500 cursor-pointer"
                                        >
                                          {getAllowedSimulatorsForTicket(selectedTarget).map((s) => (
                                            <option key={s.id} value={s.name}>
                                              {s.name} {s.category ? `(${s.category})` : ""}
                                            </option>
                                          ))}
                                        </select>
                                      </div>

                                      {/* 30-min Time Slot Grid */}
                                      <div>
                                        <div className="flex items-center justify-between mb-1">
                                          <div>
                                            <label className="text-[10px] uppercase font-bold text-gray-500 block">
                                              30-Min Time Slot ({itemDate})
                                            </label>
                                            {visitSlot && (
                                              <span className="text-[10px] text-orange-700 font-semibold block">
                                                {showAllUpgradeSlots 
                                                  ? "Showing all-day slots" 
                                                  : `Available after pass (${visitSlot.split("-")[1]?.trim() || visitSlot})`}
                                              </span>
                                            )}
                                          </div>
                                          <div className="flex items-center gap-2">
                                            {loadingTakenSlots && (
                                              <span className="text-[10px] text-gray-400 flex items-center gap-1">
                                                <Loader2 className="w-2.5 h-2.5 animate-spin" /> Checking...
                                              </span>
                                            )}
                                            {visitSlot && pIdx === 0 && sIdx === 0 && (
                                              <button
                                                type="button"
                                                onClick={() => setShowAllUpgradeSlots(prev => !prev)}
                                                className="text-[10px] text-indigo-600 hover:text-indigo-800 underline font-semibold cursor-pointer"
                                              >
                                                {showAllUpgradeSlots ? "Filter after pass" : "Show all day"}
                                              </button>
                                            )}
                                          </div>
                                        </div>
                                        <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5 max-h-36 overflow-y-auto pr-1">
                                          {availableSlots.map((slot) => {
                                            const isTakenInDb = takenList.includes(slot.label);
                                            const isSlotTakenBySameParticipant = upgradeSimSelections.some((other, oIdx) =>
                                              oIdx !== globalIdx &&
                                              Math.floor(oIdx / requiredSlotsPerTicket) === pIdx &&
                                              other.simSlot === slot.label
                                            );
                                            const isTakenByAnotherParticipant = upgradeSimSelections.some((other, oIdx) =>
                                              oIdx !== globalIdx &&
                                              other.simName === currentSel.simName &&
                                              other.simSlot === slot.label
                                            );
                                            const isTaken = isTakenInDb || isSlotTakenBySameParticipant || isTakenByAnotherParticipant;
                                            const isSelected = currentSel.simSlot === slot.label;
                                            const titleText = isSlotTakenBySameParticipant
                                              ? `Participant #${pIdx + 1} already has another session at ${slot.label}`
                                              : isTakenByAnotherParticipant
                                              ? `Already chosen by another session in this booking`
                                              : isTakenInDb
                                              ? "Occupied / Booked in Sim Podium"
                                              : `Select ${slot.label}`;

                                            return (
                                              <button
                                                key={slot.label}
                                                type="button"
                                                disabled={isTaken}
                                                onClick={() => {
                                                  const next = [...upgradeSimSelections];
                                                  next[globalIdx] = { ...currentSel, simSlot: slot.label };
                                                  setUpgradeSimSelections(next);
                                                }}
                                                title={titleText}
                                                className={`px-2 py-1.5 rounded-lg text-[10px] font-bold text-center border transition-all ${
                                                  isSelected
                                                    ? "bg-[#ff5a1f] text-white border-[#ff5a1f] shadow-xs"
                                                    : isTaken
                                                    ? "bg-gray-100 text-gray-400 border-gray-200 line-through cursor-not-allowed opacity-60"
                                                    : "bg-white text-gray-700 border-gray-200 hover:border-orange-400 hover:bg-orange-50/50 cursor-pointer"
                                                }`}
                                              >
                                                {slot.label}
                                                {isTaken && (
                                                  <span className="block text-[8px] font-normal no-underline">
                                                    {isSlotTakenBySameParticipant ? "Busy" : isTakenByAnotherParticipant ? "Selected" : "Occupied"}
                                                  </span>
                                                )}
                                              </button>
                                            );
                                          })}
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Upgrade Payment & Price Difference */}
              {upgradeLinkResult ? (
                <div className="p-4 bg-emerald-50 rounded-2xl border border-emerald-200 space-y-3 text-xs">
                  <div className="flex items-center gap-2 text-emerald-900 font-black text-sm">
                    <Check className="w-5 h-5 text-emerald-600" />
                    <span>Upgrade Applied! Payment Link Ready (₹{upgradeLinkResult.amount.toLocaleString("en-IN")})</span>
                  </div>
                  <p className="text-emerald-800 text-[11px]">
                    {upgradeLinkResult.waAutoSent
                      ? "The payment link was automatically sent to the customer via WhatsApp. The order is marked Partially Paid until this balance is cleared."
                      : "Share the payment link below with the customer. The order is marked Partially Paid until this balance is cleared."}
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={upgradeLinkResult.paymentUrl}
                      className="flex-grow bg-white border border-emerald-300 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-gray-800 select-all"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(upgradeLinkResult.paymentUrl);
                        setUpgradeLinkCopied(true);
                        setTimeout(() => setUpgradeLinkCopied(false), 2000);
                      }}
                      className="px-3 py-1.5 bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-800 rounded-lg font-bold text-[11px] shrink-0"
                    >
                      {upgradeLinkCopied ? "Copied!" : "Copy"}
                    </button>
                  </div>
                  {upgradeLinkResult.waMeUrl && (
                    <a
                      href={upgradeLinkResult.waMeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 shadow-xs"
                    >
                      <span>Send via WhatsApp Web ↗</span>
                    </a>
                  )}
                </div>
              ) : (
                <div className="p-4 bg-indigo-50/50 rounded-2xl border border-indigo-200/80 space-y-3.5 text-xs">
                  <div className="flex items-center justify-between border-b border-indigo-100 pb-2">
                    <div>
                      <span className="font-black text-gray-900 text-xs uppercase tracking-wide block">
                        {(() => {
                          const targetStd = selectedTarget ? Math.round(Number(selectedTarget.price || 0) * effectiveUpgradeQty * 1.18) : 0;
                          const isDowngrade = selectedTarget && targetStd < portionOriginalTotal;
                          const qtyLabel = effectiveUpgradeQty < currentQty ? ` (${effectiveUpgradeQty} of ${currentQty} ticket${effectiveUpgradeQty > 1 ? 's' : ''})` : '';
                          return `${isDowngrade ? 'Downgrade' : 'Upgrade'} Price Change${qtyLabel}`;
                        })()}
                      </span>
                      <span className="text-[11px] text-gray-500">
                        Original ({effectiveUpgradeQty}): ₹{portionOriginalTotal.toLocaleString("en-IN")} &rarr; New Package (incl. GST): ₹
                        {selectedTarget ? Math.round(Number(selectedTarget.price || 0) * effectiveUpgradeQty * 1.18).toLocaleString("en-IN") : 0}
                      </span>
                      {upgradeAppliedCoupon && (
                        <span className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-800 border border-purple-200">
                          <span>🎟️ Coupon {upgradeAppliedCoupon.code} Applied ({upgradeAppliedCoupon.discount_type === 'percentage' ? `${upgradeAppliedCoupon.value}% OFF` : `₹${upgradeAppliedCoupon.value} OFF`})</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 2 Action Modes */}
                  {(() => {
                    const targetStd = selectedTarget ? Math.round(Number(selectedTarget.price || 0) * effectiveUpgradeQty * 1.18) : 0;
                    const isDowngradeTarget = Boolean(selectedTarget && targetStd < portionOriginalTotal);
                    return (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {isDowngradeTarget ? (
                          <label
                            onClick={() => setUpgradePaymentAction("downgrade")}
                            className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition-all ${
                              upgradePaymentAction === "downgrade"
                                ? "border-sky-600 bg-white shadow-xs font-bold text-sky-950 ring-1 ring-sky-500"
                                : "border-gray-200 bg-white/60 text-gray-600 hover:bg-white"
                            }`}
                          >
                            <input
                              type="radio"
                              name="upgradePaymentAction"
                              checked={upgradePaymentAction === "downgrade"}
                              onChange={() => setUpgradePaymentAction("downgrade")}
                              className="text-sky-600 focus:ring-sky-500"
                            />
                            <span>Reduce Price (Downgrade)</span>
                          </label>
                        ) : (
                          <label
                            onClick={() => setUpgradePaymentAction("due")}
                            className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition-all ${
                              upgradePaymentAction === "due"
                                ? "border-amber-500 bg-white shadow-xs font-bold text-amber-950 ring-1 ring-amber-400"
                                : "border-gray-200 bg-white/60 text-gray-600 hover:bg-white"
                            }`}
                          >
                            <input
                              type="radio"
                              name="upgradePaymentAction"
                              checked={upgradePaymentAction === "due"}
                              onChange={() => setUpgradePaymentAction("due")}
                              className="text-amber-600 focus:ring-amber-500"
                            />
                            <span>Add to Amount Due</span>
                          </label>
                        )}

                        <label
                          onClick={() => setUpgradePaymentAction("complimentary")}
                          className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition-all ${
                            upgradePaymentAction === "complimentary"
                              ? "border-emerald-600 bg-white shadow-xs font-bold text-emerald-950 ring-1 ring-emerald-500"
                              : "border-gray-200 bg-white/60 text-gray-600 hover:bg-white"
                          }`}
                        >
                          <input
                            type="radio"
                            name="upgradePaymentAction"
                            checked={upgradePaymentAction === "complimentary"}
                            onChange={() => setUpgradePaymentAction("complimentary")}
                            className="text-emerald-600 focus:ring-emerald-500"
                          />
                          <span>{isDowngradeTarget ? "No Price Change (₹0)" : "Complimentary (₹0)"}</span>
                        </label>
                      </div>
                    );
                  })()}

                  {upgradePaymentAction === "complimentary" ? (
                    <div className="p-2.5 bg-emerald-50/80 border border-emerald-200 rounded-xl text-[11px] text-emerald-900">
                      No price change (₹0). Existing booking total and payment status remain unchanged.
                    </div>
                  ) : upgradePaymentAction === "downgrade" ? (
                    <div className="space-y-3 pt-1">
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                          Price Reduction to Subtract (₹)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={upgradeDiffAmount}
                          onChange={(e) => setUpgradeDiffAmount(e.target.value)}
                          className="w-full px-3 py-2 bg-white border border-sky-200 rounded-xl font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
                        />
                      </div>
                      <div className="p-2.5 bg-sky-50/80 border border-sky-200 rounded-xl text-[11px] text-sky-900">
                        <strong>−₹{Number(upgradeDiffAmount || 0).toLocaleString("en-IN")}</strong> will be deducted from this item (new total: <strong>₹{Math.max(0, portionOriginalTotal - Number(upgradeDiffAmount || 0)).toLocaleString("en-IN")}</strong>). If already covered by what the customer paid, status automatically becomes <em>Paid</em> (Amount Due ₹0).
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3 pt-1">
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                          Price Difference to Add to Amount Due (₹)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={upgradeDiffAmount}
                          onChange={(e) => setUpgradeDiffAmount(e.target.value)}
                          className="w-full px-3 py-2 bg-white border border-indigo-200 rounded-xl font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>

                      {upgradePaymentAction === "due" && (
                        <div className="p-2.5 bg-amber-50/80 border border-amber-200 rounded-xl text-[11px] text-amber-900">
                          <strong>₹{Number(upgradeDiffAmount || 0).toLocaleString("en-IN")}</strong> will be added to <strong>Amount Due</strong> (status becomes <em>Partially paid</em>). Collect it later or during <strong>Desk Check-In</strong>.
                        </div>
                      )}

                      {upgradePaymentAction === "link" && (
                        <label className="flex items-center gap-2 cursor-pointer text-[11px] font-semibold text-gray-700">
                          <input
                            type="checkbox"
                            checked={upgradeSendWhatsApp}
                            onChange={(e) => setUpgradeSendWhatsApp(e.target.checked)}
                            className="rounded text-indigo-600 focus:ring-indigo-500"
                          />
                          <span>Automatically send payment link to customer via WhatsApp</span>
                        </label>
                      )}
                    </div>
                  )}
                </div>
              )}

              {upgradeError && (
                <div className="text-xs text-red-600 font-bold bg-red-50 border border-red-200 p-2.5 rounded-xl flex items-start gap-1.5">
                  <span>⚠️</span>
                  <span>{upgradeError}</span>
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
                {upgradeLinkResult ? (
                  <button
                    type="button"
                    onClick={() => {
                      setIsUpgradeModalOpen(false);
                      setUpgradingItem(null);
                      setUpgradeLinkResult(null);
                    }}
                    className="px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-md transition-all"
                  >
                    Done
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setIsUpgradeModalOpen(false)}
                      className="px-4 py-2 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-100 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmUpgrade}
                      disabled={isSubmittingUpgrade || !targetUpgradeTicketId}
                      className="px-5 py-2.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white shadow-md shadow-indigo-600/20 disabled:opacity-50 transition-all flex items-center gap-1.5"
                    >
                      {isSubmittingUpgrade && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>
                        {upgradePaymentAction === "link"
                          ? "Upgrade & Generate Link"
                          : upgradePaymentAction === "due"
                          ? "Apply Upgrade & Update Due"
                          : upgradePaymentAction === "downgrade"
                          ? "Apply Downgrade & Update Total"
                          : "Confirm Package Change"}
                      </span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Reschedule Booking (Date & Slot) Modal */}
      {isRescheduleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-gray-100 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2">
                <span className="p-1.5 rounded-lg bg-indigo-100 text-indigo-700">
                  <Calendar className="w-4 h-4 font-black" />
                </span>
                <div>
                  <h3 className="font-bold text-gray-900 text-base">Reschedule Booking</h3>
                  <p className="text-xs text-gray-500">Update booking date or arena time slot</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsRescheduleModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3.5">
              {/* Scope Selector if multiple items */}
              {orderItems.length > 1 && (
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">Apply Reschedule To</label>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <label className={`p-2.5 rounded-xl border cursor-pointer flex items-center gap-2 ${rescheduleScope === 'order' ? "border-indigo-500 bg-indigo-50/60 font-bold text-indigo-950" : "border-gray-200 text-gray-600"
                      }`}>
                      <input
                        type="radio"
                        name="rescheduleScope"
                        checked={rescheduleScope === 'order'}
                        onChange={() => setRescheduleScope('order')}
                      />
                      <span>All Items in Order</span>
                    </label>

                    <label className={`p-2.5 rounded-xl border cursor-pointer flex items-center gap-2 ${rescheduleScope === 'item' ? "border-indigo-500 bg-indigo-50/60 font-bold text-indigo-950" : "border-gray-200 text-gray-600"
                      }`}>
                      <input
                        type="radio"
                        name="rescheduleScope"
                        checked={rescheduleScope === 'item'}
                        onChange={() => setRescheduleScope('item')}
                      />
                      <span>Selected Item Only</span>
                    </label>
                  </div>
                </div>
              )}

              {/* Date Input with Interactive Visual Calendar Picker */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Booking Date</span>
                  </label>
                  {rescheduleDate && (
                    <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-200/60">
                      {(() => {
                        try {
                          const dateObj = new Date(rescheduleDate + (rescheduleDate.includes('T') ? '' : 'T00:00:00'));
                          if (!isNaN(dateObj.getTime())) {
                            return dateObj.toLocaleDateString('en-IN', {
                              weekday: 'short',
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric'
                            });
                          }
                        } catch {}
                        return rescheduleDate;
                      })()}
                    </span>
                  )}
                </div>

                {/* Embedded Visual Month Calendar Grid */}
                <div className="bg-gray-50/90 border border-indigo-100 rounded-2xl p-3 shadow-2xs">
                  {/* Calendar Navigation Header */}
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-gray-200">
                    <button
                      type="button"
                      onClick={() => {
                        setCalMonthDate(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
                      }}
                      className="p-1 rounded-lg text-gray-600 hover:text-gray-900 hover:bg-gray-200 transition-colors"
                      title="Previous Month"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <div className="text-xs font-black text-gray-900 uppercase tracking-wider">
                      {calMonthDate.toLocaleString('en-US', { month: 'long', year: 'numeric' })}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCalMonthDate(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
                      }}
                      className="p-1 rounded-lg text-gray-600 hover:text-gray-900 hover:bg-gray-200 transition-colors"
                      title="Next Month"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Day of Week Headers */}
                  <div className="grid grid-cols-7 gap-1 text-center mb-1">
                    {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => (
                      <span key={d} className="text-[10px] font-bold text-gray-400 py-0.5">
                        {d}
                      </span>
                    ))}
                  </div>

                  {/* Days Grid */}
                  <div className="grid grid-cols-7 gap-1 text-center">
                    {(() => {
                      const year = calMonthDate.getFullYear();
                      const month = calMonthDate.getMonth();
                      const daysInMonth = new Date(year, month + 1, 0).getDate();
                      const firstDayDay = new Date(year, month, 1).getDay();
                      const startOffset = (firstDayDay + 6) % 7;

                      const now = new Date();
                      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

                      const cells = [];
                      for (let i = 0; i < startOffset; i++) {
                        cells.push(<div key={`empty-${i}`} className="h-7 w-full" />);
                      }

                      for (let day = 1; day <= daysInMonth; day++) {
                        const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                        const isSelected = dateStr === rescheduleDate;
                        const isToday = dateStr === todayStr;

                        cells.push(
                          <button
                            key={dateStr}
                            type="button"
                            onClick={() => {
                              setRescheduleDate(dateStr);
                            }}
                            className={`h-7 w-full rounded-lg text-xs font-semibold flex items-center justify-center transition-all cursor-pointer relative ${
                              isSelected
                                ? "bg-indigo-600 text-white font-black shadow-xs ring-2 ring-indigo-300 scale-105 z-10"
                                : isToday
                                ? "border border-indigo-400 text-indigo-950 font-bold bg-indigo-50/70 hover:bg-indigo-100"
                                : "text-gray-700 hover:bg-indigo-50 hover:text-indigo-900"
                            }`}
                          >
                            <span>{day}</span>
                            {isToday && !isSelected && (
                              <span className="absolute bottom-0.5 w-1 h-1 rounded-full bg-indigo-600" />
                            )}
                          </button>
                        );
                      }

                      return cells;
                    })()}
                  </div>
                </div>

                {/* Quick set shortcut buttons */}
                <div className="flex items-center gap-1.5 pt-1 flex-wrap">
                  <span className="text-[10px] text-gray-400 font-medium">Quick set:</span>
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date();
                      const y = d.getFullYear();
                      const m = String(d.getMonth() + 1).padStart(2, '0');
                      const day = String(d.getDate()).padStart(2, '0');
                      const newD = `${y}-${m}-${day}`;
                      setRescheduleDate(newD);
                      setCalMonthDate(d);
                    }}
                    className="text-[10px] font-bold text-indigo-700 hover:text-indigo-900 px-2 py-0.5 rounded-md bg-indigo-50 hover:bg-indigo-100 transition-colors border border-indigo-200/60"
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date();
                      d.setDate(d.getDate() + 1);
                      const y = d.getFullYear();
                      const m = String(d.getMonth() + 1).padStart(2, '0');
                      const day = String(d.getDate()).padStart(2, '0');
                      const newD = `${y}-${m}-${day}`;
                      setRescheduleDate(newD);
                      setCalMonthDate(d);
                    }}
                    className="text-[10px] font-bold text-indigo-700 hover:text-indigo-900 px-2 py-0.5 rounded-md bg-indigo-50 hover:bg-indigo-100 transition-colors border border-indigo-200/60"
                  >
                    Tomorrow
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date();
                      d.setDate(d.getDate() + 2);
                      const y = d.getFullYear();
                      const m = String(d.getMonth() + 1).padStart(2, '0');
                      const day = String(d.getDate()).padStart(2, '0');
                      const newD = `${y}-${m}-${day}`;
                      setRescheduleDate(newD);
                      setCalMonthDate(d);
                    }}
                    className="text-[10px] font-bold text-indigo-700 hover:text-indigo-900 px-2 py-0.5 rounded-md bg-indigo-50 hover:bg-indigo-100 transition-colors border border-indigo-200/60"
                  >
                    +2 Days
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date();
                      d.setDate(d.getDate() + 7);
                      const y = d.getFullYear();
                      const m = String(d.getMonth() + 1).padStart(2, '0');
                      const day = String(d.getDate()).padStart(2, '0');
                      const newD = `${y}-${m}-${day}`;
                      setRescheduleDate(newD);
                      setCalMonthDate(d);
                    }}
                    className="text-[10px] font-bold text-indigo-700 hover:text-indigo-900 px-2 py-0.5 rounded-md bg-indigo-50 hover:bg-indigo-100 transition-colors border border-indigo-200/60"
                  >
                    +1 Week
                  </button>
                </div>
              </div>

              {/* Time Slot Selector */}
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">Time Slot</label>
                {availableTimeSlots.length > 0 ? (
                  <select
                    value={rescheduleTimeSlot}
                    onChange={(e) => setRescheduleTimeSlot(e.target.value)}
                    className="w-full text-xs font-semibold text-gray-900 bg-gray-50 border border-gray-300 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
                  >
                    {availableTimeSlots.map((s) => (
                      <option key={s.id} value={s.label}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={rescheduleTimeSlot}
                    onChange={(e) => setRescheduleTimeSlot(e.target.value)}
                    placeholder="e.g. 12PM-1PM"
                    className="w-full text-xs font-semibold text-gray-900 bg-gray-50 border border-gray-300 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-mono"
                  />
                )}
              </div>

              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-[11px] text-amber-800 leading-snug">
                <span>⚠️ Rescheduling will reset previously assigned slot wristband numbers so desk staff can issue the matching wristband for the new time slot upon arrival.</span>
              </div>

              {rescheduleError && (
                <div className="text-xs text-red-600 font-bold bg-red-50 border border-red-200 p-2.5 rounded-xl flex items-start gap-1.5">
                  <span>⚠️</span>
                  <span>{rescheduleError}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setIsRescheduleModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-100 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReschedule}
                disabled={isSubmittingReschedule}
                className="px-5 py-2.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white shadow-md shadow-indigo-600/20 disabled:opacity-50 transition-all flex items-center gap-1.5"
              >
                {isSubmittingReschedule && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Save Rescheduled Slot</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Assign / Change VIP Simulator Slot Modal */}
      {isSimModalOpen && simModalItem && (() => {
        const isVipParticipant = Boolean(simModalItem.ticket_name && simModalItem.ticket_name.toUpperCase().includes("VIP_PARTICIPANT")) || simModalItem.has_simulator_perk === 1;
        const perkDuration = isVipParticipant ? (simModalItem.perk_duration_mins || (simModalItem.ticket_name?.toUpperCase().includes("VIP_PARTICIPANT") ? 60 : 30)) : 30;
        const requiredSlotsPerTicket = perkDuration >= 60 ? Math.floor(perkDuration / 30) : 1;
        const itemQty = Math.max(1, simModalItem.quantity || 1);

        return (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
            <div className="bg-white rounded-3xl max-w-lg w-full shadow-2xl border border-gray-100 overflow-hidden animate-in zoom-in-95 duration-150 max-h-[90vh] flex flex-col">
              {/* Modal Header */}
              <div className="px-6 py-4 bg-gradient-to-r from-orange-50 to-amber-50 border-b border-orange-100 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-[#ff5a1f] text-white flex items-center justify-center shadow-md shadow-orange-500/20">
                    <Gamepad2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-gray-900 tracking-tight">Assign VIP Simulator Perk</h3>
                    <p className="text-xs text-gray-500">
                      Order {orderCode} • {simModalItem.ticket_name ? simModalItem.ticket_name.replace("_", " ") : "VIP Package"} ({itemQty} {itemQty === 1 ? 'person' : 'people'} • {requiredSlotsPerTicket > 1 ? '1 Hour / 2 × 30-min sessions each' : '30-min session'})
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => !isSubmittingSimModal && setIsSimModalOpen(false)}
                  className="p-1.5 rounded-full hover:bg-white/80 text-gray-400 hover:text-gray-700 transition-colors"
                  disabled={isSubmittingSimModal}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4 overflow-y-auto">
                {/* Mode choice: Assign Rig & Slot vs Keep Pending */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <label
                    onClick={() => setSimModalChoice('assign')}
                    className={`p-2.5 rounded-xl border cursor-pointer flex items-center gap-2 ${
                      simModalChoice === 'assign' ? "border-[#ff5a1f] bg-orange-50/70 font-bold text-orange-950 ring-1 ring-orange-400" : "border-gray-200 text-gray-600 hover:bg-gray-50"
                    }`}
                  >
                    <input
                      type="radio"
                      name="simModalChoice"
                      checked={simModalChoice === 'assign'}
                      onChange={() => setSimModalChoice('assign')}
                      className="text-orange-600 focus:ring-orange-500"
                    />
                    <span>Assign Rig & Slot</span>
                  </label>

                  <label
                    onClick={() => setSimModalChoice('pending')}
                    className={`p-2.5 rounded-xl border cursor-pointer flex items-center gap-2 ${
                      simModalChoice === 'pending' ? "border-amber-500 bg-amber-50/70 font-bold text-amber-950 ring-1 ring-amber-400" : "border-gray-200 text-gray-600 hover:bg-gray-50"
                    }`}
                  >
                    <input
                      type="radio"
                      name="simModalChoice"
                      checked={simModalChoice === 'pending'}
                      onChange={() => setSimModalChoice('pending')}
                      className="text-amber-600 focus:ring-amber-500"
                    />
                    <span>Mark as Pending</span>
                  </label>
                </div>

                {simModalChoice === 'pending' ? (
                  <div className="p-4 bg-amber-50 rounded-2xl border border-amber-200 text-xs text-amber-900 space-y-1.5">
                    <span className="font-bold flex items-center gap-1.5 text-amber-950 text-sm">
                      <span>🕒</span>
                      <span>Pending Desk Allocation</span>
                    </span>
                    <p>
                      The simulator perk will be saved as <strong>Pending Desk Assignment</strong>. Front desk staff or the simulator operator can assign the specific rig and 30-minute time slot when the guest arrives.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {Array.from({ length: itemQty }).map((_, pIdx) => {
                      return (
                        <div key={pIdx} className="bg-orange-50/30 rounded-2xl border border-orange-200 p-3.5 space-y-3">
                          <div className="flex items-center justify-between border-b border-orange-100 pb-2">
                            <span className="font-extrabold text-xs text-gray-900 uppercase tracking-tight flex items-center gap-1.5">
                              <span className="w-5 h-5 rounded-full bg-orange-100 text-[#ff5a1f] flex items-center justify-center text-[10px] font-black">
                                {pIdx + 1}
                              </span>
                              <span>{itemQty > 1 ? `Participant #${pIdx + 1}` : (requiredSlotsPerTicket > 1 ? 'VIP Participant Simulator Allocation' : 'Simulator Rig & Slot')}</span>
                            </span>
                            <span className="text-[10px] font-bold text-orange-950 uppercase tracking-wider bg-orange-100/80 px-2 py-0.5 rounded-full">
                              {requiredSlotsPerTicket > 1 ? "1 Hour (2 Sessions)" : "30-Min Session"}
                            </span>
                          </div>

                          <div className="space-y-3">
                            {Array.from({ length: requiredSlotsPerTicket }).map((_, sIdx) => {
                              const globalIdx = pIdx * requiredSlotsPerTicket + sIdx;
                              const currentSel = simModalSelections[globalIdx] || { simName: availableSimulators[0]?.name || "Flight Sim Pro (Airbus Edition)", simSlot: "" };
                              const itemDate = simModalItem.booking_date || booking?.booking_date || new Date().toISOString().split("T")[0];
                              const visitSlot = simModalItem.time_slot || booking?.time_slot || "";
                              const availableSlots = getAvailableSimulatorSlots(visitSlot, showAllSimModalSlots);
                              const takenList = takenSimSlotsMap[`${currentSel.simName}_${itemDate}`] || [];

                              return (
                                <div key={sIdx} className={`rounded-xl p-2.5 space-y-2.5 border ${requiredSlotsPerTicket > 1 ? "bg-white border-orange-200/70" : "border-transparent !p-0"}`}>
                                  <div className="flex items-center justify-between">
                                    <span className="font-bold text-[11px] text-gray-800 uppercase tracking-tight">
                                      {requiredSlotsPerTicket > 1 ? `Session ${sIdx + 1} (30 Mins)` : "Selection"}
                                    </span>
                                    {currentSel.simSlot ? (
                                      <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold text-[10px] border border-emerald-200">
                                        ✓ {currentSel.simSlot}
                                      </span>
                                    ) : (
                                      <span className="text-[10px] text-amber-700 font-bold">
                                        * Select time slot
                                      </span>
                                    )}
                                  </div>

                                  {/* Simulator Rig Selector */}
                                  <div>
                                    <label className="text-[10px] uppercase font-bold text-gray-500 block mb-1">
                                      Choose Simulator Rig {requiredSlotsPerTicket > 1 ? `(Session ${sIdx + 1})` : ''}
                                    </label>
                                    <select
                                      value={currentSel.simName}
                                      onChange={(e) => {
                                        const newSim = e.target.value;
                                        const next = [...simModalSelections];
                                        next[globalIdx] = { simName: newSim, simSlot: "" };
                                        setSimModalSelections(next);
                                        loadTakenSlotsForSim(newSim, itemDate);
                                      }}
                                      className="w-full text-xs font-bold text-gray-900 bg-white border border-gray-300 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-orange-500 cursor-pointer"
                                    >
                                      {getAllowedSimulatorsForTicket(
                                        upgradeTicketsList.find(t => t.id === simModalItem.ticket_id)
                                      ).map((s) => (
                                        <option key={s.id} value={s.name}>
                                          {s.name} {s.category ? `(${s.category})` : ""}
                                        </option>
                                      ))}
                                    </select>
                                  </div>

                                  {/* 30-min Slot Grid */}
                                  <div>
                                    <div className="flex items-center justify-between mb-1.5">
                                      <div>
                                        <label className="text-[10px] uppercase font-bold text-gray-500 block">
                                          30-Min Time Slot ({itemDate})
                                        </label>
                                        {visitSlot && (
                                          <span className="text-[10px] text-[#ff5a1f] font-semibold block">
                                            {showAllSimModalSlots 
                                              ? "Showing all-day slots" 
                                              : `Available after pass (${visitSlot.split("-")[1]?.trim() || visitSlot})`}
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-2">
                                        {loadingTakenSlots && (
                                          <span className="text-[10px] text-gray-400 flex items-center gap-1">
                                            <Loader2 className="w-2.5 h-2.5 animate-spin" /> Checking...
                                          </span>
                                        )}
                                        {visitSlot && pIdx === 0 && sIdx === 0 && (
                                          <button
                                            type="button"
                                            onClick={() => setShowAllSimModalSlots(prev => !prev)}
                                            className="text-[10px] text-indigo-600 hover:text-indigo-800 underline font-semibold cursor-pointer"
                                          >
                                            {showAllSimModalSlots ? "Filter after pass" : "Show all day"}
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5 max-h-40 overflow-y-auto pr-1">
                                      {availableSlots.map((slot) => {
                                        const isTakenInDb = takenList.includes(slot.label);
                                        const isSlotTakenBySameParticipant = simModalSelections.some((other, oIdx) =>
                                          oIdx !== globalIdx &&
                                          Math.floor(oIdx / requiredSlotsPerTicket) === pIdx &&
                                          other.simSlot === slot.label
                                        );
                                        const isTakenByAnotherParticipant = simModalSelections.some((other, oIdx) =>
                                          oIdx !== globalIdx &&
                                          other.simName === currentSel.simName &&
                                          other.simSlot === slot.label
                                        );
                                        const isTaken = isTakenInDb || isSlotTakenBySameParticipant || isTakenByAnotherParticipant;
                                        const isSelected = currentSel.simSlot === slot.label;
                                        const titleText = isSlotTakenBySameParticipant
                                          ? `Participant #${pIdx + 1} already has another session at ${slot.label}`
                                          : isTakenByAnotherParticipant
                                          ? `Already chosen by another session in this booking`
                                          : isTakenInDb
                                          ? "Occupied / Booked in Sim Podium"
                                          : `Select ${slot.label}`;

                                        return (
                                          <button
                                            key={slot.label}
                                            type="button"
                                            disabled={isTaken}
                                            onClick={() => {
                                              const next = [...simModalSelections];
                                              next[globalIdx] = { ...currentSel, simSlot: slot.label };
                                              setSimModalSelections(next);
                                            }}
                                            title={titleText}
                                            className={`px-2 py-1.5 rounded-lg text-[10px] font-bold text-center border transition-all ${
                                              isSelected
                                                ? "bg-[#ff5a1f] text-white border-[#ff5a1f] shadow-xs"
                                                : isTaken
                                                ? "bg-gray-100 text-gray-400 border-gray-200 line-through cursor-not-allowed opacity-60"
                                                : "bg-white text-gray-700 border-gray-200 hover:border-orange-400 hover:bg-orange-50/50 cursor-pointer"
                                            }`}
                                          >
                                            {slot.label}
                                            {isTaken && (
                                              <span className="block text-[8px] font-normal no-underline">
                                                {isSlotTakenBySameParticipant ? "Busy" : isTakenByAnotherParticipant ? "Selected" : "Occupied"}
                                              </span>
                                            )}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {simModalError && (
                  <div className="text-xs text-red-700 font-bold bg-red-50 border border-red-200 p-3 rounded-xl flex items-start gap-2">
                    <span className="shrink-0">⚠️</span>
                    <span>{simModalError}</span>
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="px-6 py-4 bg-gray-50 border-t border-gray-100 flex items-center justify-between shrink-0">
                <button
                  type="button"
                  onClick={() => setSimModalChoice('clear')}
                  disabled={isSubmittingSimModal}
                  className="text-xs text-gray-500 hover:text-rose-600 transition-colors font-semibold cursor-pointer"
                >
                  Clear Simulator Perk
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsSimModalOpen(false)}
                    disabled={isSubmittingSimModal}
                    className="px-4 py-2 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-200 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmSimModal}
                    disabled={isSubmittingSimModal}
                    className="px-5 py-2 rounded-xl text-xs font-bold bg-[#ff5a1f] hover:bg-[#e04f1a] active:scale-95 text-white shadow-md shadow-orange-500/20 disabled:opacity-50 transition-all flex items-center gap-1.5 cursor-pointer"
                  >
                    {isSubmittingSimModal ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Saving Slot...</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Save Simulator Slot</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Issue Refund Modal */}
      {refundModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-gray-100 overflow-hidden animate-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="px-6 py-5 bg-gradient-to-r from-rose-50 to-orange-50 border-b border-rose-100 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-500 text-white flex items-center justify-center shadow-md shadow-rose-500/20">
                  <RotateCcw className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-gray-900 tracking-tight">Issue Refund</h3>
                  <p className="text-xs text-gray-500">Order {orderCode} • {booking?.customer_name || 'Customer'}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !isRefunding && setRefundModalOpen(false)}
                className="p-1.5 rounded-full hover:bg-white/80 text-gray-400 hover:text-gray-700 transition-colors"
                disabled={isRefunding}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleProcessRefund} className="p-6 space-y-5">
              {/* Total Order Summary */}
              <div className="bg-gray-50 rounded-2xl p-4 border border-gray-200/80 flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block">Total Paid Amount</span>
                  <span className="text-xl font-black text-gray-900">
                    ₹{(paidAmount > 0 ? paidAmount : totalAmount).toFixed(2)}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block">Online Gateway</span>
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-100 px-2.5 py-0.5 rounded-full border border-emerald-200">
                    <span>ICICI Bank PG</span>
                  </span>
                  {(booking?.icici_txn_id || booking?.payment_ref) && (
                    <span className="text-[10px] text-gray-500 block font-mono mt-0.5">
                      Txn: {booking?.icici_txn_id || booking?.payment_ref}
                    </span>
                  )}
                </div>
              </div>

              {/* Gateway Notice */}
              <div className="p-3 bg-rose-50/60 rounded-xl border border-rose-200/80 text-[11px] text-rose-800 leading-snug flex items-start gap-2">
                <CreditCard className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>This will trigger an automatic online refund via the <strong>ICICI Bank Payment Gateway</strong> directly back to the customer&apos;s source account (UPI, Card, or NetBanking).</span>
              </div>

              {/* Refund Amount Option (Full vs Partial) */}
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-2">Refund Amount</label>
                <div className="flex items-center gap-3 mb-2.5">
                  <label className="flex items-center gap-2 text-xs font-bold text-gray-800 cursor-pointer">
                    <input
                      type="radio"
                      name="refundType"
                      checked={refundType === 'full'}
                      onChange={() => {
                        setRefundType('full');
                        setCustomRefundAmount(String((paidAmount > 0 ? paidAmount : totalAmount).toFixed(2)));
                      }}
                      className="text-rose-600 focus:ring-rose-500"
                    />
                    <span>Full Refund (₹{(paidAmount > 0 ? paidAmount : totalAmount).toFixed(2)})</span>
                  </label>

                  <label className="flex items-center gap-2 text-xs font-bold text-gray-800 cursor-pointer">
                    <input
                      type="radio"
                      name="refundType"
                      checked={refundType === 'partial'}
                      onChange={() => setRefundType('partial')}
                      className="text-rose-600 focus:ring-rose-500"
                    />
                    <span>Partial Refund</span>
                  </label>
                </div>

                {refundType === 'partial' && (
                  <div className="relative mt-2">
                    <span className="absolute left-3 top-2.5 text-xs font-bold text-gray-400">₹</span>
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      max={paidAmount > 0 ? paidAmount : totalAmount}
                      value={customRefundAmount}
                      onChange={(e) => setCustomRefundAmount(e.target.value)}
                      placeholder="Enter refund amount"
                      className="w-full text-xs font-bold text-gray-900 bg-gray-50 border border-gray-300 rounded-xl pl-7 pr-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-rose-500"
                      required
                    />
                  </div>
                )}
              </div>

              {/* Refund Reason / Note */}
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">Reason / Notes</label>
                <input
                  type="text"
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="e.g. Customer cancelled, double charged, medical emergency"
                  className="w-full text-xs font-semibold text-gray-900 bg-gray-50 border border-gray-300 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>

              {/* Release Simulator & Cancel Booking Checkbox */}
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-orange-50/60 border border-orange-200/80 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={cancelBookingOnRefund}
                  onChange={(e) => setCancelBookingOnRefund(e.target.checked)}
                  className="mt-0.5 rounded text-rose-600 focus:ring-rose-500"
                />
                <div className="text-[11px] leading-tight">
                  <span className="font-bold text-gray-900 block">Mark Order as Canceled & Release Slot Locks</span>
                  <span className="text-gray-500">Releases reserved simulator slots and marks fulfillment status as Canceled.</span>
                </div>
              </label>

              {/* Error & Success Feedback */}
              {refundError && (
                <div className="text-xs text-rose-700 font-bold bg-rose-50 border border-rose-200 p-3 rounded-xl flex items-start gap-2">
                  <span className="shrink-0">⚠️</span>
                  <span>{refundError}</span>
                </div>
              )}

              {refundSuccessMsg && (
                <div className="text-xs text-emerald-800 font-bold bg-emerald-50 border border-emerald-200 p-3 rounded-xl flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{refundSuccessMsg}</span>
                </div>
              )}

              {/* Modal Actions */}
              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setRefundModalOpen(false)}
                  disabled={isRefunding}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-100 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isRefunding}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 active:scale-95 text-white shadow-md shadow-rose-600/20 disabled:opacity-50 transition-all flex items-center gap-1.5"
                >
                  {isRefunding ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Processing Refund...</span>
                    </>
                  ) : (
                    <>
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Confirm & Issue Refund</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

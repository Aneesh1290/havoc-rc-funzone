"use client";

import { useState, useEffect, useRef } from "react";
import {
  ShieldCheck,
  Phone,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  X,
  ArrowLeft,
  Send,
  CreditCard,
  Receipt,
  Loader2,
  Calendar,
  Clock,
  Car,
  ChevronRight,
  ChevronDown,
  Info,
  Star,
  Layers,
  UserMinus,
  Trash2,
  Minus,
  Plus,
  Edit3,
  Tag,
  UserX,
  Share2,
  ExternalLink,
  Copy,
  RefreshCw,
} from "lucide-react";
import { getSlotWristbandColor, getWristbandBadgeStyle } from "@/lib/slotColors";
import { updateBookingWristbandNumberAction } from "@/app/actions/tickets";
import { getSubcategoryBandsAction } from "@/app/actions/color-inventory";
import { getDeskPaymentLinkSettingsAction } from "@/app/actions/payment-settings";
import { parseSimPerkDisplay, ParsedSimSlot } from "@/components/SimPerkBadgeList";

interface DeskCheckInModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void; // Trigger reload of bookings table
}

interface SessionBooking {
  id: number;
  order_number: number;
  booking_date: string;
  time_slot: string;
  quantity: number;
  ticket_name: string;
  ticket_price: number;
  total_amount: number;
  deposit_amount?: number;
  payment_status: string;
  fulfillment_status: string;
  payment_ref?: string | null;
  tags?: string | null;
  simulator_name?: string | null;
  simulator_slot?: string | null;
  slot_color?: string | null;
  slot_color_name?: string | null;
  wristband_number?: string | null;
  category_wristband_number?: string | null;
  applied_coupon?: string | null;
  is_addon?: number | null;
}

import { 
  COUNTRY_CODES, 
  validatePhoneNumber, 
  getExpectedPhoneDigits, 
  getCountryByDialCode 
} from "@/lib/countries";

export default function DeskCheckInModal({
  isOpen,
  onClose,
  onSuccess,
}: DeskCheckInModalProps) {
  // Stepper: 1 = Phone Lookup & Session Review, 2 = Check-In & Payment
  const [currentStep, setCurrentStep] = useState<1 | 2>(1);

  // Step 1 State
  const [countryCode, setCountryCode] = useState("+91");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [foundCustomerName, setFoundCustomerName] = useState<string>("");
  const [foundSessions, setFoundSessions] = useState<SessionBooking[]>([]);
  const [unpaidCount, setUnpaidCount] = useState(0);
  const [totalDue, setTotalDue] = useState(0);

  // Check-In State (Direct without OTP)
  const [isCheckingInDirect, setIsCheckingInDirect] = useState(false);
  const [checkInError, setCheckInError] = useState<string | null>(null);

  // Step 2 State (Check-In & Payment)
  const [verifiedSessions, setVerifiedSessions] = useState<SessionBooking[]>([]);
  const [deskTransactionRef, setDeskTransactionRef] = useState("");
  const [deskAmountCollected, setDeskAmountCollected] = useState("");
  const [isCollectingPayment, setIsCollectingPayment] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentSuccess, setPaymentSuccess] = useState(false);

  // Inline Wristband Assignment State (Slot Bands)
  const [editingBandId, setEditingBandId] = useState<number | null>(null);
  const [bandInputs, setBandInputs] = useState<string[]>([]);
  const [isSavingBand, setIsSavingBand] = useState(false);
  const [bandAssignError, setBandAssignError] = useState<string | null>(null);

  // Inline Wristband Assignment State (Ticket Type / Sub-Category Bands)
  const [editingCategoryBandId, setEditingCategoryBandId] = useState<number | null>(null);
  const [categoryBandInputs, setCategoryBandInputs] = useState<string[]>([]);
  const [isSavingCategoryBand, setIsSavingCategoryBand] = useState(false);
  const [categoryBandAssignError, setCategoryBandAssignError] = useState<string | null>(null);
  const [subcategoryBands, setSubcategoryBands] = useState<any[]>([]);

  useEffect(() => {
    getSubcategoryBandsAction()
      .then((res) => {
        if (res?.success && res.data) setSubcategoryBands(res.data);
      })
      .catch((err) => console.error("DeskCheckInModal subcategory bands error:", err));
  }, []);

  const matchSubcategoryBand = (ticketName: string) => {
    if (!ticketName || !subcategoryBands || subcategoryBands.length === 0) return undefined;
    const clean = (s: string) => s.toLowerCase().replace(/[_\s-]+/g, '');
    const target = clean(ticketName);
    return subcategoryBands.find((b) => clean(b.category_name) === target);
  };

  // Selective Check-in & Walkout States
  const [activeSessionIds, setActiveSessionIds] = useState<number[]>([]);
  const [isCancelingWalkout, setIsCancelingWalkout] = useState(false);
  const [walkoutNotice, setWalkoutNotice] = useState<{ type: "success" | "error"; message: string } | null>(null);

  // Dedicated VIP Participant Elimination State (e.g. Choose between P1 or P2 with different simulators)
  const [participantEliminationModal, setParticipantEliminationModal] = useState<{
    isOpen: boolean;
    session: SessionBooking | null;
  }>({
    isOpen: false,
    session: null,
  });

  // WhatsApp Payment Link State
  const [isSendingPaymentLink, setIsSendingPaymentLink] = useState(false);
  const [isPaymentLinkEnabled, setIsPaymentLinkEnabled] = useState(true);
  const [activePaymentToken, setActivePaymentToken] = useState<string | null>(null);
  const [isCheckingPaymentStatus, setIsCheckingPaymentStatus] = useState(false);
  const [paymentLinkNotice, setPaymentLinkNotice] = useState<{
    type: "success" | "error";
    message: string;
    waMeUrl?: string;
    paymentUrl?: string;
  } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Ref for auto-focus
  const phoneInputRef = useRef<HTMLInputElement>(null);

  // Reset all state when modal opens or closes
  useEffect(() => {
    if (isOpen) {
      setCurrentStep(1);
      setPhoneNumber("");
      setLookupError(null);
      setCheckInError(null);
      setFoundCustomerName("");
      setFoundSessions([]);
      setUnpaidCount(0);
      setTotalDue(0);
      setDeskTransactionRef("");
      setDeskAmountCollected("");
      setPaymentError(null);
      setPaymentSuccess(false);
      setEditingBandId(null);
      setBandInputs([]);
      setPaymentLinkNotice(null);
      setActivePaymentToken(null);

      // Load settings
      getDeskPaymentLinkSettingsAction().then(res => {
        setIsPaymentLinkEnabled(res.enabled);
      }).catch(() => {});

      setTimeout(() => {
        phoneInputRef.current?.focus();
      }, 150);
    }
  }, [isOpen]);

  // Background auto-polling for payment confirmation while payment link notice is open
  // NOTE: Must be declared BEFORE any early return to obey React Rules of Hooks!
  useEffect(() => {
    if (!isOpen || !activePaymentToken) return;

    // Check payment status only when the browser tab is actively visible to avoid wasting database bandwidth
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      handleCheckPaymentStatus(activePaymentToken);
    }, 12000); // Check every 12 seconds instead of 4 seconds

    // Immediately check when staff returns to this tab
    const handleVisibilityChange = () => {
      if (typeof document !== "undefined" && !document.hidden) {
        handleCheckPaymentStatus(activePaymentToken);
      }
    };

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }

    return () => {
      clearInterval(interval);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
    };
  }, [isOpen, activePaymentToken]);

  const handleClose = () => {
    onSuccess();
    onClose();
  };

  if (!isOpen) return null;

  // Dynamic country rule lookup based on current country code
  const selectedCountry = COUNTRY_CODES.find((c) => c.dialCode === countryCode || c.code === countryCode) || COUNTRY_CODES[0];
  const { min: expectedMin, max: expectedMax, placeholder: expectedPlaceholder } = getExpectedPhoneDigits(selectedCountry);

  // Clean phone string (strictly numbers only, capped to selected country's max digits)
  const cleanPhoneInput = (val: string) => {
    const digits = val.replace(/\D/g, "").slice(0, expectedMax);
    setPhoneNumber(digits);
    setFoundSessions([]);
    setFoundCustomerName("");
    setUnpaidCount(0);
    setTotalDue(0);
    setLookupError(null);
    setCheckInError(null);
  };

  // Step 1: Handle Phone Lookup
  const handlePhoneLookup = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    const check = validatePhoneNumber(phoneNumber, selectedCountry);
    if (!check.valid) {
      setLookupError(check.error || "Please enter a valid mobile number.");
      return;
    }

    setIsLookingUp(true);
    setLookupError(null);
    setCheckInError(null);

    try {
      const res = await fetch("/api/admin/verify/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: phoneNumber, countryCode }),
      });

      const data = await res.json();

      if (!res.ok || !data.found) {
        setLookupError(data.error || "No active bookings found for today.");
        setFoundSessions([]);
        setFoundCustomerName("");
        return;
      }

      setFoundCustomerName(data.customer_name || "Guest Customer");
      const list = data.bookings || [];
      setFoundSessions(list);
      setActiveSessionIds([]); // By default, none of the orders/sessions are selected
      setUnpaidCount(data.unpaid_count || 0);
      setTotalDue(data.total_due || 0);
    } catch (err: any) {
      console.error("Lookup error:", err);
      setLookupError("Network error while searching bookings. Please retry.");
    } finally {
      setIsLookingUp(false);
    }
  };

  // Direct Check-In (No OTP required) -> Transition to Step 2
  const handleDirectCheckIn = async () => {
    if (activeSessionIds.length === 0) {
      setCheckInError("Please select at least one order or session to check in.");
      return;
    }

    setIsCheckingInDirect(true);
    setCheckInError(null);

    try {
      const res = await fetch("/api/admin/verify/direct-checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          phone: phoneNumber, 
          countryCode,
          sessionIds: activeSessionIds,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        setCheckInError(data.error || "Failed to check-in customer.");
        return;
      }

      // Check-in successful! Move to Step 2 (Check-In & Payment)
      const vList = data.bookings || [];
      setVerifiedSessions(vList);
      setActiveSessionIds(vList.map((s: SessionBooking) => s.id));
      setTotalDue(data.total_due || 0);
      setUnpaidCount(data.unpaid_count || 0);
      setCurrentStep(2);

      // Trigger background reload so dashboard stays fresh
      onSuccess();
    } catch (err: any) {
      console.error("Direct check-in error:", err);
      setCheckInError("Check-in failed due to network error. Please try again.");
    } finally {
      setIsCheckingInDirect(false);
    }
  };

  // Inline wristband number assignment handler
  const handleStartEditBand = (session: SessionBooking) => {
    const qty = Math.max(1, session.quantity || 1);
    const existing = (session.wristband_number || "")
      .split(/[\s,]+/)
      .map((s: string) => s.trim())
      .filter(Boolean);

    const initialInputs: string[] = [];
    for (let i = 0; i < qty; i++) {
      initialInputs.push(existing[i] || "");
    }
    setEditingBandId(session.id);
    setBandInputs(initialInputs);
  };

  const handleSaveWristband = async (session: SessionBooking) => {
    setIsSavingBand(true);
    setBandAssignError(null);
    try {
      const combinedCodes = bandInputs
        .map(b => b.trim())
        .filter(Boolean)
        .join(", ");

      const bandColor = getSlotWristbandColor(session.time_slot, session.slot_color, session.slot_color_name);

      const res = await updateBookingWristbandNumberAction(session.id, combinedCodes, {
        color_hex: bandColor.hex,
        color_name: bandColor.name,
        category: session.ticket_name
      });

      if (!res.success) {
        setBandAssignError(res.error || "Failed to assign wristband.");
        return;
      }

      setVerifiedSessions((prev) =>
        prev.map((s) => (s.id === session.id ? { ...s, wristband_number: combinedCodes || null } : s))
      );
      setFoundSessions((prev) =>
        prev.map((s) => (s.id === session.id ? { ...s, wristband_number: combinedCodes || null } : s))
      );
      setEditingBandId(null);
      setBandAssignError(null);
      onSuccess();
    } catch (e: any) {
      console.error("Save band error:", e);
      setBandAssignError(e.message || "Failed to assign wristband.");
    } finally {
      setIsSavingBand(false);
    }
  };

  const handleStartEditCategoryBand = (session: SessionBooking) => {
    const qty = Math.max(1, session.quantity || 1);
    const existing = (session.category_wristband_number || "")
      .split(/[\s,]+/)
      .map((s: string) => s.trim())
      .filter(Boolean);

    const initialInputs: string[] = [];
    for (let i = 0; i < qty; i++) {
      initialInputs.push(existing[i] || "");
    }
    setEditingCategoryBandId(session.id);
    setCategoryBandInputs(initialInputs);
    setCategoryBandAssignError(null);
  };

  const handleSaveCategoryBand = async (session: SessionBooking) => {
    setIsSavingCategoryBand(true);
    setCategoryBandAssignError(null);
    try {
      const combinedCodes = categoryBandInputs
        .map(b => b.trim())
        .filter(Boolean)
        .join(", ");

      const catBand = matchSubcategoryBand(session.ticket_name);

      const res = await updateBookingWristbandNumberAction(session.id, combinedCodes, {
        color_hex: catBand?.color_hex,
        color_name: catBand?.color_name,
        category: catBand?.category_name || session.ticket_name,
        band_type: 'category'
      });

      if (!res.success) {
        setCategoryBandAssignError(res.error || "Failed to assign ticket wristband.");
        return;
      }

      setVerifiedSessions((prev) =>
        prev.map((s) => (s.id === session.id ? { ...s, category_wristband_number: combinedCodes || null } : s))
      );
      setFoundSessions((prev) =>
        prev.map((s) => (s.id === session.id ? { ...s, category_wristband_number: combinedCodes || null } : s))
      );
      setEditingCategoryBandId(null);
      setCategoryBandAssignError(null);
      onSuccess();
    } catch (e: any) {
      console.error("Save ticket band error:", e);
      setCategoryBandAssignError(e.message || "Failed to assign ticket wristband.");
    } finally {
      setIsSavingCategoryBand(false);
    }
  };

  // Step 3: Handle Desk Payment Collection & Fulfillment
  const handleCollectAndFulfill = async (e: React.FormEvent) => {
    e.preventDefault();
    const enteredAmount = Number(deskAmountCollected);

    if (!deskTransactionRef.trim()) {
      setPaymentError("Please enter a Transaction Ref / Note (e.g. UPI Ref, Cash, POS slip).");
      return;
    }

    const effectiveDue = getComputedTotalDue(verifiedSessions);

    if (isNaN(enteredAmount) || enteredAmount !== effectiveDue) {
      setPaymentError(`Collected amount must equal exactly ₹${effectiveDue.toLocaleString("en-IN")}.`);
      return;
    }

    setIsCollectingPayment(true);
    setPaymentError(null);

    try {
      // Find all active unpaid order IDs in verified sessions
      const unpaidIds = verifiedSessions
        .filter((s) => activeSessionIds.includes(s.id) && (s.payment_status || "").toLowerCase() !== "paid")
        .map((s) => s.id);

      const res = await fetch("/api/admin/verify/collect-and-fulfill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_ids: unpaidIds,
          amount_collected: enteredAmount,
          transaction_ref: deskTransactionRef.trim(),
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        setPaymentError(data.error || "Failed to record payment.");
        return;
      }

      setPaymentSuccess(true);
      // Mark all sessions locally as Paid & Fulfilled
      setVerifiedSessions((prev) =>
        prev.map((s) => ({
          ...s,
          payment_status: "Paid",
          fulfillment_status: "Fulfilled",
          payment_ref: deskTransactionRef.trim(),
        }))
      );
      setTotalDue(0);
      setUnpaidCount(0);

      // Refresh admin bookings table
      onSuccess();
    } catch (err: any) {
      console.error("Payment collection error:", err);
      setPaymentError("Network error while recording payment.");
    } finally {
      setIsCollectingPayment(false);
    }
  };

  // Handler: Send Payment Link directly to customer via WhatsApp
  const handleSendPaymentLinkWhatsApp = async () => {
    const targetList = currentStep === 2 ? verifiedSessions : foundSessions;
    const unpaidSessions = targetList.filter(
      (s) => activeSessionIds.includes(s.id) && (s.payment_status || "").toLowerCase() !== "paid"
    );

    if (unpaidSessions.length === 0) {
      setPaymentLinkNotice({
        type: "error",
        message: "No unpaid sessions selected to generate a payment link for.",
      });
      return;
    }

    setIsSendingPaymentLink(true);
    setPaymentLinkNotice(null);

    try {
      const res = await fetch("/api/admin/verify/send-payment-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_ids: unpaidSessions.map((s) => s.id),
          phone: phoneNumber,
          country_code: countryCode,
          customer_name: foundCustomerName,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        setPaymentLinkNotice({
          type: "error",
          message: data.error || "Failed to generate payment link.",
        });
        return;
      }

      setActivePaymentToken(data.token || null);

      setPaymentLinkNotice({
        type: "success",
        message: `Payment link generated for ₹${Number(data.total_amount).toLocaleString("en-IN")}. Click 'Open WhatsApp Chat' to message customer immediately if not auto-sent.`,
        waMeUrl: data.wa_me_url,
        paymentUrl: data.payment_url,
      });

      // Auto-open wa.me link in new tab if available so staff can send with 1 click
      if (data.wa_me_url && typeof window !== "undefined") {
        window.open(data.wa_me_url, "_blank");
      }
    } catch (err: any) {
      console.error("Send payment link error:", err);
      setPaymentLinkNotice({
        type: "error",
        message: "Network error while generating payment link.",
      });
    } finally {
      setIsSendingPaymentLink(false);
    }
  };

  // Poll / Check Payment Link Status: when customer pays on phone, instantly reflect PAID & ref in Desk
  const handleCheckPaymentStatus = async (tokenToCheck?: string) => {
    const token = tokenToCheck || activePaymentToken;
    if (!token) return;

    setIsCheckingPaymentStatus(true);
    try {
      const res = await fetch(`/api/pay/${token}`);
      if (!res.ok) return;

      const data = await res.json();
      if (data.status === "completed") {
        // Customer paid! Mark sessions as Paid with their transaction reference
        const paidRef = data.payment_ref || "ICICI_ONLINE";
        const paidBookings: any[] = data.bookings || [];
        const paidBookingIds = paidBookings.map((b) => b.id);

        setVerifiedSessions((prev) =>
          prev.map((s) => {
            if (paidBookingIds.includes(s.id) || paidBookingIds.length === 0) {
              return {
                ...s,
                payment_status: "Paid",
                payment_ref: s.payment_ref || paidRef,
              };
            }
            return s;
          })
        );

        setFoundSessions((prev) =>
          prev.map((s) => {
            if (paidBookingIds.includes(s.id) || paidBookingIds.length === 0) {
              return {
                ...s,
                payment_status: "Paid",
                payment_ref: s.payment_ref || paidRef,
              };
            }
            return s;
          })
        );

        setTotalDue(0);
        setUnpaidCount(0);
        setPaymentLinkNotice({
          type: "success",
          message: `✓ Payment Received! Ref #${paidRef}. Status updated to Paid.`,
        });

        // Trigger dashboard reload
        onSuccess();
      }
    } catch (err) {
      console.error("Check payment status error:", err);
    } finally {
      setIsCheckingPaymentStatus(false);
    }
  };

  // Toggle active/interested status for an individual session
  const toggleSessionActive = (sessionId: number) => {
    setActiveSessionIds((prev) => {
      const isCurrentlyActive = prev.includes(sessionId);
      const next = isCurrentlyActive ? prev.filter((id) => id !== sessionId) : [...prev, sessionId];
      return next;
    });
  };

  // Compute dynamic total due based only on active/checked sessions
  const getComputedTotalDue = (sessions: SessionBooking[]) => {
    return sessions
      .filter((s) => activeSessionIds.includes(s.id) && (s.payment_status || "").toLowerCase() !== "paid")
      .reduce((sum, s) => {
        const isPartial = (s.payment_status || "").toLowerCase() === "partially paid";
        const due = isPartial ? Math.max(0, s.total_amount - Number(s.deposit_amount || 0)) : s.total_amount;
        return sum + due;
      }, 0);
  };

  // Helper: check if session is a VIP or simulator-perk session (where new players cannot be added without booking slots on Sim Podium)
  const isVipOrSimSession = (session: SessionBooking) => {
    return Boolean(
      (session.simulator_name && session.simulator_name.trim().length > 0) ||
      (session.simulator_slot && session.simulator_slot.trim().length > 0) ||
      (session.ticket_name && session.ticket_name.toUpperCase().includes("VIP"))
    );
  };

  // Helper: check if session has multiple participants with simulator perks configured
  const hasMultipleSimParticipants = (session: SessionBooking) => {
    if (session.quantity <= 1) return false;
    if (!session.simulator_name && !session.simulator_slot) return false;
    const parsed = parseSimPerkDisplay(session.simulator_name || undefined, session.simulator_slot || undefined);
    const participantCount = new Set(parsed.map((p) => p.participantNum || p.sessionNum)).size;
    return participantCount > 1 || parsed.length > 1;
  };

  // Handler: Drop 1 participant from a ticket
  // If multiple VIP participants have different simulator slots selected, opens the participant selection modal
  const handleReduceParticipant = async (sessionId: number) => {
    const list = currentStep === 2 ? verifiedSessions : foundSessions;
    const session = list.find((s) => s.id === sessionId);
    if (!session) return;

    // If VIP ticket with multiple participants and simulator selections, open dedicated participant selector
    if (hasMultipleSimParticipants(session)) {
      setParticipantEliminationModal({
        isOpen: true,
        session,
      });
      return;
    }

    const currentQty = session.quantity;
    if (currentQty <= 1) {
      // If only 1, standard walkout / cancellation
      return handleCancelWalkout([sessionId], "Player Backed Out at Desk");
    }

    const confirmMsg = `Remove 1 player from "${session.ticket_name}" (Current: ${currentQty} → New: ${currentQty - 1})?\nThis will adjust the amount due immediately.`;
    if (!confirm(confirmMsg)) return;

    await executeQuantityAdjustment(sessionId, currentQty - 1, `Removed 1 player from ${session.ticket_name}`);
  };

  // Handler: Eliminate a specific VIP participant (e.g. Participant 1 or Participant 2)
  const executeEliminateParticipant = async (sessionId: number, participantNum: number, simDescription?: string) => {
    const list = currentStep === 2 ? verifiedSessions : foundSessions;
    const session = list.find((s) => s.id === sessionId);
    if (!session) return;

    const actionText = `Eliminate Participant ${participantNum}${simDescription ? ` (${simDescription})` : ""} from ${session.ticket_name}`;
    const confirmMsg = `Are you sure you want to eliminate Participant ${participantNum}?\n${simDescription ? `Selected Simulator: ${simDescription}\n` : ""}The simulator slot will be freed up and the price adjusted immediately.`;
    if (!confirm(confirmMsg)) return;

    setIsCancelingWalkout(true);
    setWalkoutNotice(null);

    try {
      const res = await fetch("/api/admin/verify/cancel-walkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_ids: [sessionId],
          eliminate_participant_num: participantNum,
          reason: actionText,
          release_slots: true,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setWalkoutNotice({ type: "error", message: data.error || "Failed to eliminate participant." });
        return;
      }

      setWalkoutNotice({
        type: "success",
        message: `Eliminated Participant ${participantNum}. Remaining players: ${data.new_quantity}.`,
      });

      // Update state in both Step 1 or Step 2
      const updater = (prev: SessionBooking[]) =>
        prev.map((s) => {
          if (s.id !== sessionId) return s;
          if (data.canceled) {
            return { ...s, fulfillment_status: "Canceled", quantity: 0, total_amount: 0, simulator_name: null, simulator_slot: null };
          }

          // Strip eliminated participant from simulator_name and simulator_slot in state
          const currentSimName = s.simulator_name || "";
          const currentSimSlot = s.simulator_slot || "";
          const names = currentSimName.split("|").map((x) => x.trim()).filter((x) => !x.match(new RegExp(`\\(P${participantNum}\\)`, "i")));
          const slots = currentSimSlot.replace(/[()]/g, "").split("•").map((x) => x.trim()).filter((x) => !x.match(new RegExp(`\\(P${participantNum}`, "i")));

          return {
            ...s,
            quantity: data.new_quantity,
            total_amount: data.new_total,
            simulator_name: names.length > 0 ? names.join(" | ") : null,
            simulator_slot: slots.length > 0 ? (slots.length > 1 ? `(${slots.join(" • ")})` : slots[0]) : null,
            fulfillment_status: s.fulfillment_status === "Canceled" ? "Unfulfilled" : s.fulfillment_status,
          };
        });

      if (currentStep === 2) {
        setVerifiedSessions(updater);
      } else {
        setFoundSessions(updater);
      }

      setParticipantEliminationModal({ isOpen: false, session: null });
      onSuccess();
    } catch (err: any) {
      console.error("Execute eliminate participant error:", err);
      setWalkoutNotice({ type: "error", message: "Network error while eliminating participant." });
    } finally {
      setIsCancelingWalkout(false);
    }
  };

  // Handler: Add 1 player back to the ticket (e.g. player changed mind or arrived late)
  // Disabled for VIP/Simulator tickets to protect Sim Podium slot reservations
  const handleIncreaseParticipant = async (sessionId: number) => {
    const list = currentStep === 2 ? verifiedSessions : foundSessions;
    const session = list.find((s) => s.id === sessionId);
    if (!session) return;

    if (isVipOrSimSession(session)) {
      alert("Cannot add VIP participants at desk: VIP passes require selecting and reserving specific simulator slots in Havoc Sim Podium. Please create a new booking for new VIP participants.");
      return;
    }

    const currentQty = session.quantity;
    const newQty = currentQty + 1;
    await executeQuantityAdjustment(sessionId, newQty, `Added 1 player back to ${session.ticket_name}`);
  };

  // Handler: Set exact participant count (e.g. remove 2, 3, or set to specific number)
  // If VIP ticket, only reductions/removals are allowed, not additions
  const handleCustomParticipantCount = async (sessionId: number) => {
    const list = currentStep === 2 ? verifiedSessions : foundSessions;
    const session = list.find((s) => s.id === sessionId);
    if (!session) return;

    const isVip = isVipOrSimSession(session);
    const currentQty = session.quantity;
    const input = prompt(
      isVip
        ? `Reduce participant count for "${session.ticket_name}":\n(Current: ${currentQty})\nNote: Cannot add VIP players because simulator slots must be reserved in Sim Podium.\nEnter a lower number, or 0 to cancel:`
        : `Set number of playing participants for "${session.ticket_name}":\n(Current: ${currentQty})\nEnter 0 to cancel this session entirely.`,
      String(currentQty)
    );
    if (input === null) return; // User cancelled prompt

    const parsed = parseInt(input.trim(), 10);
    if (isNaN(parsed) || parsed < 0) {
      alert("Please enter a valid number of players (0 or greater).");
      return;
    }

    if (parsed === currentQty) return;

    if (isVip && parsed > currentQty) {
      alert("Cannot add VIP participants at desk: VIP passes require selecting and reserving specific simulator slots in Havoc Sim Podium. Please create a new booking for new VIP participants.");
      return;
    }

    if (parsed === 0) {
      return handleCancelWalkout([sessionId], "All Players Backed Out at Desk");
    }

    await executeQuantityAdjustment(sessionId, parsed, `Adjusted ${session.ticket_name} to ${parsed} players`);
  };

  // Helper executing API call and state sync
  const executeQuantityAdjustment = async (sessionId: number, targetQty: number, actionDescription: string) => {
    setIsCancelingWalkout(true);
    setWalkoutNotice(null);

    try {
      const res = await fetch("/api/admin/verify/cancel-walkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_ids: [sessionId],
          target_quantity: targetQty,
          reason: actionDescription,
          release_slots: true,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setWalkoutNotice({ type: "error", message: data.error || "Failed to adjust player count." });
        return;
      }

      setWalkoutNotice({
        type: "success",
        message: `${actionDescription}. Updated quantity: ${data.new_quantity}.`,
      });

      // Update state in both Step 1 or Step 2
      const updater = (prev: SessionBooking[]) =>
        prev.map((s) => {
          if (s.id !== sessionId) return s;
          if (data.canceled) {
            return { ...s, fulfillment_status: "Canceled", quantity: 0, total_amount: 0 };
          }
          return {
            ...s,
            quantity: data.new_quantity,
            total_amount: data.new_total,
            fulfillment_status: s.fulfillment_status === "Canceled" ? "Unfulfilled" : s.fulfillment_status,
          };
        });

      if (currentStep === 2) {
        setVerifiedSessions(updater);
      } else {
        setFoundSessions(updater);
      }

      // Ensure active session IDs includes this session if quantity > 0
      if (targetQty > 0) {
        setActiveSessionIds((prev) => (prev.includes(sessionId) ? prev : [...prev, sessionId]));
      } else {
        setActiveSessionIds((prev) => prev.filter((id) => id !== sessionId));
      }

      onSuccess();
    } catch (err: any) {
      console.error("Execute quantity adjustment error:", err);
      setWalkoutNotice({ type: "error", message: "Network error while updating participant count." });
    } finally {
      setIsCancelingWalkout(false);
    }
  };

  // Handler: Customer Walkout / Not Interested (Single or All)
  const handleCancelWalkout = async (targetSessionIds?: number[], reasonText = "Customer Not Interested / Walkout") => {
    const idsToCancel = targetSessionIds && targetSessionIds.length > 0 
      ? targetSessionIds 
      : (currentStep === 2 ? verifiedSessions.map((s) => s.id) : foundSessions.map((s) => s.id));

    if (idsToCancel.length === 0) return;

    const isFull = idsToCancel.length === (currentStep === 2 ? verifiedSessions.length : foundSessions.length);
    const confirmMsg = isFull
      ? `Release ALL ${idsToCancel.length} session(s) as 'Not Interested / Walkout'? This will free up the slot for walk-in players immediately.`
      : `Mark this player as 'Not Interested / Backed Out' and release their slot?`;

    if (!confirm(confirmMsg)) return;

    setIsCancelingWalkout(true);
    setWalkoutNotice(null);

    try {
      const res = await fetch("/api/admin/verify/cancel-walkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_ids: idsToCancel,
          reason: reasonText,
          release_slots: true,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setWalkoutNotice({ type: "error", message: data.error || "Failed to cancel sessions." });
        return;
      }

      setWalkoutNotice({
        type: "success",
        message: isFull
          ? "All sessions canceled and slots released successfully."
          : `Selected session canceled and slot released.`,
      });

      // Update local sessions
      if (currentStep === 2) {
        setVerifiedSessions((prev) =>
          prev.map((s) =>
            idsToCancel.includes(s.id) ? { ...s, fulfillment_status: "Canceled" } : s
          )
        );
      } else {
        setFoundSessions((prev) =>
          prev.map((s) =>
            idsToCancel.includes(s.id) ? { ...s, fulfillment_status: "Canceled" } : s
          )
        );
      }

      setActiveSessionIds((prev) => prev.filter((id) => !idsToCancel.includes(id)));

      // If all were canceled, trigger success reload and offer to close
      if (isFull) {
        setTimeout(() => {
          onSuccess();
          onClose();
        }, 1500);
      } else {
        onSuccess();
      }
    } catch (err: any) {
      console.error("Cancel walkout error:", err);
      setWalkoutNotice({ type: "error", message: "Network error while releasing slots." });
    } finally {
      setIsCancelingWalkout(false);
    }
  };

  // Format currency
  const formatInr = (amt: number) => `₹${amt.toLocaleString("en-IN")}`;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-200">
      <div className="relative w-full max-w-2xl bg-white text-gray-900 border border-gray-200 rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden my-auto">
        {/* Top Accent Orange/Gold Bar */}
        <div className="h-1.5 w-full bg-gradient-to-r from-amber-500 via-[#ff5a1f] to-emerald-500" />

        {/* Modal Header */}
        <div className="px-5 sm:px-7 pt-5 sm:pt-6 pb-4 border-b border-gray-100 flex items-center justify-between bg-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-amber-50 border border-amber-200/80 flex items-center justify-center shadow-sm text-amber-700">
              <ShieldCheck className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] sm:text-xs font-mono font-bold tracking-wider px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 uppercase">
                  Reception Desk
                </span>
                <span className="text-[11px] text-gray-500 font-medium">Havoc RC Fun Zone</span>
              </div>
              <h2 className="text-lg sm:text-xl font-bold font-heading text-gray-900 tracking-tight mt-0.5">
                Customer Desk Check-In & Verification
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="p-2 rounded-xl text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
            title="Close Modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Stepper Progress Bar */}
        <div className="px-5 sm:px-7 py-3 bg-gray-50/80 border-b border-gray-100 flex items-center justify-between text-xs font-semibold">
          <div
            className={`flex items-center gap-2 ${
              currentStep === 1
                ? "text-amber-800 font-bold"
                : "text-emerald-700 font-bold"
            }`}
          >
            <div
              className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                currentStep === 1
                  ? "bg-amber-500 text-white shadow-sm"
                  : "bg-emerald-600 text-white"
              }`}
            >
              {currentStep > 1 ? "✓" : "1"}
            </div>
            <span>1. Customer Lookup</span>
          </div>

          <div className="flex-1 max-w-[120px] sm:max-w-[180px] mx-3 h-0.5 bg-gray-200" />

          <div
            className={`flex items-center gap-2 ${
              currentStep === 2 ? "text-emerald-700 font-bold" : "text-gray-400"
            }`}
          >
            <div
              className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                currentStep === 2 ? "bg-emerald-600 text-white shadow-sm" : "bg-gray-200 text-gray-500"
              }`}
            >
              2
            </div>
            <span>2. Check-In & Payment</span>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-5 sm:p-7 max-h-[75vh] overflow-y-auto bg-white">
          {/* ========================================================================= */}
          {/* STEP 1: PHONE LOOKUP                                                      */}
          {/* ========================================================================= */}
          {currentStep === 1 && (
            <div className="space-y-5 animate-in fade-in duration-200">
              <div>
                <label className="block text-xs uppercase tracking-wider font-bold text-gray-700 mb-2">
                  Customer Mobile Number
                </label>
                <form onSubmit={handlePhoneLookup} className="flex flex-col sm:flex-row gap-2 sm:gap-3">
                  <div className="flex-1 flex rounded-xl border border-gray-300 bg-white focus-within:border-amber-500 focus-within:ring-2 focus-within:ring-amber-500/20 shadow-sm transition-all overflow-hidden">
                    <div className="relative flex items-center bg-gray-50/90 border-r border-gray-200 px-3 hover:bg-gray-100 transition-colors shrink-0 cursor-pointer">
                      <div className="flex items-center gap-1.5 pointer-events-none select-none">
                        <span className="text-base leading-none">{selectedCountry.flag}</span>
                        <span className="px-1.5 py-0.5 rounded text-[11px] font-bold font-mono tracking-wider bg-gray-200/80 text-gray-700 uppercase">
                          {selectedCountry.code}
                        </span>
                        <span className="font-mono font-bold text-sm text-gray-900 tracking-tight">
                          {selectedCountry.dialCode}
                        </span>
                        <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
                      </div>
                      <select
                        value={countryCode}
                        onChange={(e) => {
                          const newCode = e.target.value;
                          setCountryCode(newCode);
                          setPhoneNumber(""); // Reset on country change to prevent invalid length
                          setFoundSessions([]);
                          setFoundCustomerName("");
                          setUnpaidCount(0);
                          setTotalDue(0);
                          setLookupError(null);
                          setCheckInError(null);
                        }}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer text-base"
                        title="Select Country Code"
                      >
                        {COUNTRY_CODES.map((c) => (
                          <option key={c.code} value={c.dialCode} className="text-gray-900 font-sans font-medium">
                            {c.flag} {c.code} ({c.dialCode}) — {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex-1 flex flex-col justify-center px-3.5 py-1.5">
                      <input
                        ref={phoneInputRef}
                        type="tel"
                        inputMode="numeric"
                        value={phoneNumber}
                        onChange={(e) => cleanPhoneInput(e.target.value)}
                        placeholder={`e.g. ${expectedPlaceholder}`}
                        maxLength={expectedMax}
                        className="w-full bg-white text-gray-900 font-mono font-bold text-base sm:text-lg focus:outline-none placeholder:text-gray-400"
                      />
                      <div className="flex items-center justify-between text-[10px] text-gray-400 mt-0.5">
                        <span>
                          {expectedMin === expectedMax
                            ? `Requires ${expectedMin} digits`
                            : `${expectedMin}–${expectedMax} digits`}
                        </span>
                        <span className={phoneNumber.length === expectedMax ? "text-emerald-600 font-bold" : ""}>
                          {phoneNumber.length} / {expectedMax}
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isLookingUp || phoneNumber.length < expectedMin}
                    className="px-4 sm:px-6 py-3 rounded-xl font-bold text-xs sm:text-sm bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white active:scale-[0.98] transition-all shadow-md shadow-amber-500/20 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2 whitespace-nowrap self-stretch sm:self-auto"
                  >
                    {isLookingUp ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-white" />
                        <span>Searching...</span>
                      </>
                    ) : (
                      <>
                        <Phone className="w-4 h-4 text-white" />
                        <span>Verify Customer Number</span>
                      </>
                    )}
                  </button>
                </form>
                <p className="text-[11px] text-gray-500 mt-2 flex items-center gap-1">
                  <Info className="w-3.5 h-3.5 text-amber-600" />
                  <span>Strict filter: Only displays sessions scheduled for <strong>TODAY</strong>.</span>
                </p>
              </div>

              {/* Error Message Alert */}
              {lookupError && (
                <div className="p-3.5 sm:p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs sm:text-sm flex items-start gap-2.5 animate-in fade-in duration-150">
                  <AlertCircle className="w-4 h-4 sm:w-5 sm:h-5 text-red-500 shrink-0 mt-0.5" />
                  <div>
                    <strong className="block font-semibold text-red-900">No Eligible Bookings Found</strong>
                    <span className="text-red-800/90 leading-relaxed">{lookupError}</span>
                  </div>
                </div>
              )}

              {/* Result Preview (Customer Found) */}
              {foundSessions.length > 0 && (
                <div className="space-y-4 pt-2 border-t border-gray-100 animate-in fade-in slide-in-from-bottom-2 duration-200">
                  {/* Customer Meta Banner */}
                  <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                        <span className="text-xs uppercase font-mono font-bold tracking-wider text-emerald-700">
                          Active Customer Found
                        </span>
                      </div>
                      <h3 className="text-base sm:text-lg font-bold text-gray-900 mt-1">
                        {foundCustomerName}
                      </h3>
                      <p className="text-xs text-gray-500 font-mono mt-0.5">
                        {countryCode} {phoneNumber} • {foundSessions.length} Session(s) Scheduled Today
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {unpaidCount > 0 ? (
                        <div className="px-3 py-1.5 rounded-xl bg-amber-100/80 border border-amber-300 text-amber-900 text-xs font-semibold">
                          Desk Pay Due: <strong className="font-mono text-amber-950 ml-1">{formatInr(totalDue)}</strong>
                        </div>
                      ) : (
                        <div className="px-3 py-1.5 rounded-xl bg-emerald-100/80 border border-emerald-300 text-emerald-900 text-xs font-semibold">
                          All Sessions Paid Online
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Walkout Notification Banner */}
                  {walkoutNotice && (
                    <div
                      className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-2 animate-in fade-in ${
                        walkoutNotice.type === "success"
                          ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                          : "bg-red-50 text-red-800 border-red-200"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        {walkoutNotice.type === "success" ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                        )}
                        <span>{walkoutNotice.message}</span>
                      </div>
                      <button onClick={() => setWalkoutNotice(null)} className="text-gray-400 hover:text-gray-700">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {/* Sessions List with Check-In Toggles & Single Walkout */}
                  {(() => {
                    // Include sessions that are NOT yet checked in OR still have an unpaid/partially paid balance
                    const pendingSessions = foundSessions.filter((s) => {
                      const isCanceled = (s.fulfillment_status || "").toLowerCase() === "canceled";
                      const isAlreadyAttended =
                        (s.fulfillment_status || "").toUpperCase() === "ATTENDED" ||
                        (s.fulfillment_status || "").toLowerCase() === "fulfilled";
                      const isUnpaidOrPartial = (s.payment_status || "").toLowerCase() !== "paid";
                      return !isCanceled && (!isAlreadyAttended || isUnpaidOrPartial);
                    });

                    if (pendingSessions.length === 0) {
                      return (
                        <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 text-blue-900 text-xs sm:text-sm flex items-start gap-3">
                          <CheckCircle2 className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                          <div>
                            <strong className="block font-bold text-blue-950">All Sessions Already Checked In</strong>
                            <p className="mt-0.5 text-blue-800">
                              All slots scheduled for this customer today have already been verified and checked in (ATTENDED). No pending check-in sessions remaining.
                            </p>
                          </div>
                        </div>
                      );
                    }

                    const distinctOrderNumbers = Array.from(new Set(pendingSessions.map((s) => s.order_number || s.id)));

                    return (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <div className="text-xs uppercase font-bold tracking-wider text-gray-600 flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5 text-amber-600" />
                            <span>Today&apos;s Booked Vehicles &amp; Slots</span>
                          </div>
                          <div className="flex items-center gap-2.5">
                            <button
                              type="button"
                              onClick={() => {
                                if (activeSessionIds.length === pendingSessions.length) {
                                  setActiveSessionIds([]);
                                } else {
                                  setActiveSessionIds(pendingSessions.map((s) => s.id));
                                }
                              }}
                              className="text-[11px] font-bold text-amber-700 hover:text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-md transition-colors cursor-pointer"
                            >
                              {activeSessionIds.length === pendingSessions.length ? "Deselect All" : "Select All"}
                            </button>
                            <span className="text-[11px] text-gray-400 font-mono">
                              {activeSessionIds.length} of {pendingSessions.length} selected
                            </span>
                          </div>
                        </div>

                        <div className="space-y-4">
                          {/* Group sessions by Order Number (#FZ_X) so each order is cleanly separated */}
                          {distinctOrderNumbers.map((orderNum) => {
                            const orderSessions = pendingSessions.filter((s) => (s.order_number || s.id) === orderNum);
                            const totalOrderPlayers = orderSessions.reduce(
                              (sum, s) => sum + s.quantity,
                              0
                            );
                            const orderTotalAmount = orderSessions.reduce((sum, s) => sum + s.total_amount, 0);
                            const allOrderPaid = orderSessions.every((s) => (s.payment_status || "").toLowerCase() === "paid");
                            const timeSlotsInOrder = Array.from(new Set(orderSessions.map((s) => s.time_slot)));
                            const allInOrderSelected = orderSessions.length > 0 && orderSessions.every((s) => activeSessionIds.includes(s.id));

                            return (
                              <div key={orderNum} className="rounded-2xl border border-gray-200/90 bg-gray-50/60 p-3 sm:p-4 space-y-3 shadow-xs">
                                {/* Order Header with Order-Level Select Checkbox */}
                                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-2 border-b border-gray-200/80 gap-2">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <label className="flex items-center gap-1.5 cursor-pointer select-none" title="Select/Deselect all sessions in this order">
                                      <input
                                        type="checkbox"
                                        checked={allInOrderSelected}
                                        onChange={() => {
                                          const orderIds = orderSessions.map((s) => s.id);
                                          if (allInOrderSelected) {
                                            setActiveSessionIds((prev) => prev.filter((id) => !orderIds.includes(id)));
                                          } else {
                                            setActiveSessionIds((prev) => Array.from(new Set([...prev, ...orderIds])));
                                          }
                                        }}
                                        className="w-4 h-4 rounded border-gray-300 text-amber-600 focus:ring-amber-500 cursor-pointer"
                                      />
                                      <span className="font-mono font-black text-sm text-gray-900 bg-amber-100/90 text-amber-950 px-2.5 py-0.5 rounded-lg border border-amber-300">
                                        Order #FZ_{orderNum}
                                      </span>
                                    </label>

                                    {(() => {
                                      const couponCode = orderSessions.find(s => s.applied_coupon)?.applied_coupon || "";
                                      if (!couponCode || couponCode.toUpperCase() === "DISTRICT") return null;
                                      return (
                                        <span className="font-mono font-extrabold text-xs text-amber-950 bg-amber-200/90 border border-amber-400 px-2.5 py-0.5 rounded-md inline-flex items-center gap-1 shadow-2xs">
                                          ⭐ VIP BAND COUPON: {couponCode}
                                        </span>
                                      );
                                    })()}

                                    {(() => {
                                      const districtRef = orderSessions.find((s) => (s.payment_ref || "").toUpperCase().includes("DISTRICT"))?.payment_ref || "";
                                      const districtMatch = districtRef.match(/DISTRICT(?:\s+ZOMATO)?:\s*([A-Z0-9_-]+)/i);
                                      if (!districtMatch) return null;
                                      return (
                                        <span className="font-mono font-black text-xs sm:text-sm text-purple-950 bg-purple-200 border-2 border-purple-500 px-2.5 py-0.5 rounded-lg inline-flex items-center gap-1.5 shadow-sm animate-pulse">
                                          <span>DISTRICT ZOMATO CODE:</span>
                                          <span className="tracking-wider">{districtMatch[1].toUpperCase()}</span>
                                        </span>
                                      );
                                    })()}

                                    {(() => {
                                      const tagsJoined = orderSessions.map((s) => s.tags || "").join(" ");
                                      const remarkMatch = tagsJoined.match(/\[Remark:\s*([^\]]+)\]/i);
                                      if (!remarkMatch) return null;
                                      return (
                                        <span className="font-extrabold text-xs text-red-950 bg-amber-200 border-2 border-red-500 px-2.5 py-0.5 rounded-lg inline-flex items-center gap-1.5 shadow-sm animate-pulse">
                                          <span>⚠️ REMARK:</span>
                                          <span>{remarkMatch[1].trim()}</span>
                                        </span>
                                      );
                                    })()}

                                    {/* Slots in this order */}
                                    {timeSlotsInOrder.map((slotTime) => {
                                      const matchingSession = orderSessions.find((s) => s.time_slot === slotTime);
                                      const slotWristband = getSlotWristbandColor(
                                        slotTime,
                                        matchingSession?.slot_color,
                                        matchingSession?.slot_color_name
                                      );
                                      const slotBadgeStyle = getWristbandBadgeStyle(slotWristband.hex);
                                      return (
                                        <div key={slotTime} className="flex items-center gap-1.5 text-xs font-semibold">
                                          <span className="font-mono text-gray-700 flex items-center gap-1">
                                            <Clock className="w-3 h-3 text-amber-600" />
                                            <span>{slotTime}</span>
                                          </span>
                                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md border shadow-2xs" style={slotBadgeStyle}>
                                            {slotWristband.name} Wristband
                                          </span>
                                        </div>
                                      );
                                    })}
                                  </div>

                              <div className="flex items-center gap-2 text-xs font-mono">
                                <span className="font-bold text-gray-700">
                                  {totalOrderPlayers} Player(s)
                                </span>
                                <span className="text-gray-300">•</span>
                                <span className="font-bold text-gray-900">
                                  {formatInr(orderTotalAmount)}
                                </span>
                                <span
                                  className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wider ${
                                    allOrderPaid
                                      ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                      : orderSessions.some((s) => (s.payment_status || "").toLowerCase() === "partially paid")
                                      ? "bg-orange-50 text-orange-700 border border-orange-200"
                                      : "bg-amber-50 text-amber-700 border border-amber-200"
                                  }`}
                                >
                                  {allOrderPaid
                                    ? "PAID"
                                    : orderSessions.some((s) => (s.payment_status || "").toLowerCase() === "partially paid")
                                    ? "PARTIALLY PAID"
                                    : "UNPAID"}
                                </span>
                              </div>
                            </div>

                            {/* Sessions for this order */}
                            <div className="space-y-2">
                              {orderSessions.map((session) => {
                                const isPaid = (session.payment_status || "").toLowerCase() === "paid";
                                const isCanceled = (session.fulfillment_status || "").toLowerCase() === "canceled";
                                const isFulfilled =
                                  (session.fulfillment_status || "").toUpperCase() === "ATTENDED" ||
                                  (session.fulfillment_status || "").toLowerCase() === "fulfilled";
                                const isSelected = activeSessionIds.includes(session.id) && !isCanceled;
                            const isAddonActivity = Boolean(
                              session.is_addon === 1 || 
                              (session.ticket_name && (
                                session.ticket_name.toUpperCase().includes("EXCAVATOR") || 
                                session.ticket_name.toUpperCase().includes("DUMP") ||
                                session.ticket_name.toUpperCase().includes("ADDON") ||
                                session.ticket_name.toUpperCase().includes("ADD-ON")
                              ))
                            );

                                return (
                                  <div
                                    key={session.id}
                                    className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 transition-all ${
                                      isCanceled
                                        ? "bg-red-50/40 border-red-200 opacity-60"
                                        : isSelected
                                        ? "bg-white border-gray-200 shadow-sm"
                                        : "bg-gray-100/60 border-gray-200/80 opacity-75"
                                    }`}
                                  >
                                    <div className="flex items-start sm:items-center gap-2.5">
                                      {/* Checkbox for partial participation */}
                                      {!isCanceled && (
                                        <input
                                          type="checkbox"
                                          checked={isSelected}
                                          onChange={() => toggleSessionActive(session.id)}
                                          className="w-4 h-4 mt-1 sm:mt-0 rounded border-gray-300 text-amber-600 focus:ring-amber-500 cursor-pointer shrink-0"
                                          title="Check if this player is attending"
                                        />
                                      )}

                                      <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200/80 flex items-center justify-center shrink-0">
                                        <Car className="w-3.5 h-3.5 text-amber-700" />
                                      </div>

                                      <div>
                                        <div className="flex items-center gap-2 flex-wrap">
                                          <span className={`font-bold text-sm ${isCanceled ? "line-through text-gray-500" : "text-gray-900"}`}>
                                            {session.ticket_name}
                                          </span>
                                          <span className="text-xs font-mono font-bold px-1.5 py-0.5 rounded bg-gray-100 text-gray-700 border border-gray-200">
                                            × {session.quantity}
                                          </span>
                                          {session.order_number && (
                                            <span className="text-[10px] text-gray-400 font-mono">
                                              #FZ_{session.order_number}
                                            </span>
                                          )}
                                        </div>
                                        {session.simulator_name && (
                                          <div className="text-[11px] text-amber-700 font-medium mt-0.5">
                                            {session.simulator_name} ({session.simulator_slot || "Auto"})
                                          </div>
                                        )}
                                      </div>
                                    </div>

                                    <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                                      {(() => {
                                        const isPartial = (session.payment_status || "").toLowerCase() === "partially paid";
                                        const depositAmt = Number(session.deposit_amount || 0);
                                        const dueAmt = isPartial ? Math.max(0, session.total_amount - depositAmt) : session.total_amount;
                                        return (
                                          <>
                                            <div className="text-right leading-tight">
                                              <span className={`font-mono font-bold text-sm ${isCanceled ? "text-gray-400 line-through" : "text-gray-900"}`}>
                                                {formatInr(dueAmt)}
                                              </span>
                                              {isPartial && depositAmt > 0 && (
                                                <div className="text-[10px] text-emerald-700 font-semibold">
                                                  Paid {formatInr(depositAmt)} / {formatInr(session.total_amount)}
                                                </div>
                                              )}
                                            </div>

                                            {/* Payment Badge */}
                                            <span
                                              className={`text-[10px] font-bold px-2 py-0.5 rounded-md uppercase tracking-wider ${
                                                isPaid
                                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                                  : isPartial
                                                  ? "bg-orange-50 text-orange-700 border border-orange-200"
                                                  : "bg-amber-50 text-amber-700 border border-amber-200"
                                              }`}
                                            >
                                              {isPaid ? "PAID" : isPartial ? "PARTIALLY PAID" : "UNPAID"}
                                            </span>
                                          </>
                                        );
                                      })()}

                                      {/* Status Badge */}
                                      <span
                                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md uppercase tracking-wider ${
                                          isCanceled
                                            ? "bg-red-50 text-red-700 border border-red-200"
                                            : isFulfilled
                                            ? "bg-blue-50 text-blue-700 border border-blue-200"
                                            : "bg-gray-100 text-gray-600 border border-gray-200"
                                        }`}
                                      >
                                        {isCanceled ? "CANCELED" : isFulfilled ? "ATTENDED" : "UNFULFILLED"}
                                      </span>

                                      {/* Per-ticket Actions: Stepper (- / +), Custom Count & Release Slot */}
                                      {!isCanceled && (
                                        <div className="flex items-center gap-1.5 ml-1">
                                          {/* If VIP session with multiple participants, show dedicated eliminate button */}
                                          {hasMultipleSimParticipants(session) && (
                                            <button
                                              type="button"
                                              onClick={() => setParticipantEliminationModal({ isOpen: true, session })}
                                              disabled={isCancelingWalkout}
                                              className="px-2 py-1 text-[11px] font-bold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200/80 rounded-lg transition-colors flex items-center gap-1 shadow-2xs"
                                              title="Choose which VIP participant to eliminate"
                                            >
                                              <UserX className="w-3 h-3 text-red-500" />
                                              <span>Select Player to Drop</span>
                                            </button>
                                          )}

                                          {/* Stepper Pill */}
                                          <div className="flex items-center bg-gray-50 border border-gray-200 rounded-lg overflow-hidden shadow-2xs">
                                            <button
                                              type="button"
                                              onClick={() => handleReduceParticipant(session.id)}
                                              disabled={isCancelingWalkout}
                                              className="px-2 py-1 text-gray-600 hover:text-amber-700 hover:bg-amber-100 transition-colors flex items-center justify-center disabled:opacity-40"
                                              title={session.quantity > 1 ? `Remove 1 player (-1)` : `Cancel this session`}
                                            >
                                              <Minus className="w-3 h-3" />
                                            </button>

                                            <button
                                              type="button"
                                              onClick={() => handleCustomParticipantCount(session.id)}
                                              disabled={isCancelingWalkout}
                                              className="px-2 py-1 text-[11px] font-mono font-bold text-gray-800 hover:bg-gray-200 transition-colors border-x border-gray-200 flex items-center gap-1"
                                              title="Click to enter exact player count or remove multiple"
                                            >
                                              <span>{session.quantity}</span>
                                              <Edit3 className="w-2.5 h-2.5 text-gray-400" />
                                            </button>

                                            {!isVipOrSimSession(session) && (
                                              <button
                                                type="button"
                                                onClick={() => handleIncreaseParticipant(session.id)}
                                                disabled={isCancelingWalkout}
                                                className="px-2 py-1 text-gray-600 hover:text-emerald-700 hover:bg-emerald-100 transition-colors flex items-center justify-center disabled:opacity-40"
                                                title="Add 1 player back (+1)"
                                              >
                                                <Plus className="w-3 h-3" />
                                              </button>
                                            )}
                                          </div>

                                          <button
                                            type="button"
                                            onClick={() => handleCancelWalkout([session.id], "Player Backed Out at Desk")}
                                            disabled={isCancelingWalkout}
                                            className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                                            title="Release entire slot / backed out"
                                          >
                                            <UserMinus className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

                  {/* Step 1 Quick Action: Send Payment Link to customer via WhatsApp if any unpaid session */}
                  {isPaymentLinkEnabled && (() => {
                    const step1Unpaid = foundSessions.filter(
                      (s) => activeSessionIds.includes(s.id) && (s.payment_status || "").toLowerCase() !== "paid"
                    );
                    const step1UnpaidTotal = step1Unpaid.reduce((sum, s) => {
                      const isPartial = (s.payment_status || "").toLowerCase() === "partially paid";
                      const due = isPartial ? Math.max(0, s.total_amount - Number(s.deposit_amount || 0)) : s.total_amount;
                      return sum + due;
                    }, 0);

                    if (step1UnpaidTotal > 0) {
                      return (
                        <div className="p-3 sm:p-3.5 rounded-xl bg-gradient-to-r from-emerald-500/10 via-teal-500/10 to-green-500/10 border border-emerald-300 flex flex-col sm:flex-row items-center justify-between gap-2.5">
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                              <Send className="w-3.5 h-3.5" />
                            </div>
                            <span className="text-xs font-semibold text-gray-800">
                              Send payment link for {formatInr(step1UnpaidTotal)} ({step1Unpaid.length} pass) to customer
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={handleSendPaymentLinkWhatsApp}
                            disabled={isSendingPaymentLink}
                            className="w-full sm:w-auto px-3.5 py-1.5 rounded-lg text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 active:scale-95 transition-all shadow-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {isSendingPaymentLink ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin" />
                                <span>Generating...</span>
                              </>
                            ) : (
                              <>
                                <Share2 className="w-3 h-3" />
                                <span>Send Payment Link</span>
                              </>
                            )}
                          </button>
                        </div>
                      );
                    }
                    return null;
                  })()}

                  {/* Payment Link Notice & Quick Actions in Step 1 */}
                  {paymentLinkNotice && (
                    <div className={`p-3 rounded-xl border text-xs space-y-2 animate-in fade-in ${
                      paymentLinkNotice.type === "success" 
                        ? "bg-emerald-50 border-emerald-300 text-emerald-900" 
                        : "bg-red-50 border-red-300 text-red-900"
                    }`}>
                      <div className="flex items-start gap-2">
                        {paymentLinkNotice.type === "success" ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                        )}
                        <div className="flex-1 font-medium">
                          <span>{paymentLinkNotice.message}</span>
                        </div>
                      </div>

                      {paymentLinkNotice.type === "success" && (
                        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-emerald-200/60">
                          {paymentLinkNotice.waMeUrl && (
                            <a
                              href={paymentLinkNotice.waMeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] transition-colors"
                            >
                              <span>Open WhatsApp Chat</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          {paymentLinkNotice.paymentUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                if (typeof navigator !== "undefined" && navigator.clipboard) {
                                  navigator.clipboard.writeText(paymentLinkNotice.paymentUrl!);
                                  setCopiedLink(true);
                                  setTimeout(() => setCopiedLink(false), 2000);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-emerald-300 hover:bg-emerald-50 text-emerald-800 font-bold text-[11px] transition-colors"
                            >
                              <Copy className="w-3 h-3 text-emerald-700" />
                              <span>{copiedLink ? "✓ Copied Link!" : "Copy Payment Link"}</span>
                            </button>
                          )}
                          {activePaymentToken && (
                            <button
                              type="button"
                              onClick={() => handleCheckPaymentStatus(activePaymentToken)}
                              disabled={isCheckingPaymentStatus}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold text-[11px] transition-colors disabled:opacity-50"
                              title="Check if customer completed online payment"
                            >
                              <RefreshCw className={`w-3 h-3 text-emerald-800 ${isCheckingPaymentStatus ? "animate-spin" : ""}`} />
                              <span>{isCheckingPaymentStatus ? "Checking..." : "Check Payment Status"}</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Actions Bar: Direct Check-In vs Full Walkout Cancellation */}
                  <div className="pt-2 space-y-2.5">
                    {checkInError && (
                      <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs sm:text-sm flex items-start gap-2.5 animate-in fade-in">
                        <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
                        <div className="flex-1">
                          <strong className="block font-bold text-red-900">Check-In Failed:</strong>
                          <span className="text-red-700 break-words">{checkInError}</span>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row items-center gap-2">
                      <button
                        type="button"
                        disabled={isCheckingInDirect || activeSessionIds.length === 0}
                        onClick={handleDirectCheckIn}
                        className="w-full sm:flex-1 py-3.5 rounded-xl font-bold text-xs sm:text-sm bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 active:scale-[0.99] transition-all disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                      >
                        {isCheckingInDirect ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin text-white" />
                            <span>Confirming Check-In...</span>
                          </>
                        ) : activeSessionIds.length === 0 ? (
                          <>
                            <CheckCircle2 className="w-4 h-4 text-white/60" />
                            <span>Select Order(s) or Session(s) to Check In</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-4 h-4 text-white" />
                            <span>Proceed to Check-In for {activeSessionIds.length} Selected Session(s) →</span>
                          </>
                        )}
                      </button>

                      {/* Full Walkout Cancellation Button */}
                      <button
                        type="button"
                        disabled={isCancelingWalkout || foundSessions.every((s) => s.fulfillment_status === "Canceled")}
                        onClick={() => handleCancelWalkout(undefined, "Customer Not Interested / Entire Group Walkout")}
                        className="w-full sm:w-auto px-4 py-3.5 rounded-xl font-bold text-xs text-red-600 hover:text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 flex items-center justify-center gap-1.5 transition-all disabled:opacity-50"
                        title="Customer changed mind / not playing: release slot and cancel booking"
                      >
                        <UserMinus className="w-4 h-4" />
                        <span>Customer Not Interested (Release Slot)</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ========================================================================= */}
          {/* STEP 2: CHECK-IN RESULT & PAYMENT COLLECTION                              */}
          {/* ========================================================================= */}
          {currentStep === 2 && (
            <div className="space-y-6 animate-in fade-in duration-200">
              {/* Success Header */}
              <div className="p-4 sm:p-5 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 border border-emerald-300 flex items-center justify-center shrink-0 mt-0.5 text-emerald-700">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-mono uppercase tracking-wider font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                      Checked In
                    </span>
                    <span className="text-xs text-emerald-800 font-mono">
                      {new Date().toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </div>
                  <h3 className="text-lg font-bold text-gray-900 mt-1">
                    Customer Checked In ✅
                  </h3>
                  <p className="text-xs text-gray-600 mt-0.5 font-medium">
                    {foundCustomerName} • {countryCode} {phoneNumber}
                  </p>
                  <p className="text-xs text-emerald-700 mt-1 font-semibold">
                    ✓ Online-paid sessions automatically marked as ATTENDED.
                  </p>
                </div>
              </div>

              {/* Walkout Notification Banner in Step 3 */}
              {walkoutNotice && (
                <div
                  className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-2 animate-in fade-in ${
                    walkoutNotice.type === "success"
                      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                      : "bg-red-50 text-red-800 border-red-200"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {walkoutNotice.type === "success" ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                    )}
                    <span>{walkoutNotice.message}</span>
                  </div>
                  <button onClick={() => setWalkoutNotice(null)} className="text-gray-400 hover:text-gray-700">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Verified Sessions Preview */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-xs uppercase font-bold tracking-wider text-gray-600 flex items-center gap-1.5">
                    <Receipt className="w-3.5 h-3.5 text-amber-600" />
                    <span>Verified Sessions Status</span>
                  </div>
                  <span className="text-[11px] text-gray-500 font-mono">
                    {verifiedSessions.filter((s) => activeSessionIds.includes(s.id) && s.fulfillment_status !== "Canceled").length} of {verifiedSessions.length} playing
                  </span>
                </div>

                <div className="space-y-4">
                  {/* Group verified sessions by Order Number (#FZ_X) */}
                  {Array.from(new Set(verifiedSessions.map((s) => s.order_number || s.id))).map((orderNum) => {
                    const orderSessions = verifiedSessions.filter((s) => (s.order_number || s.id) === orderNum);
                    const firstSession = orderSessions[0];
                    const totalOrderPlayers = orderSessions.reduce(
                      (sum, s) => sum + (s.fulfillment_status === "Canceled" ? 0 : s.quantity),
                      0
                    );
                    const orderTotalAmount = orderSessions.reduce((sum, s) => sum + s.total_amount, 0);
                    const allOrderPaid = orderSessions.every((s) => (s.payment_status || "").toLowerCase() === "paid");
                    const timeSlotsInOrder = Array.from(new Set(orderSessions.map((s) => s.time_slot)));

                    return (
                      <div key={orderNum} className="rounded-2xl border border-gray-200/90 bg-gray-50/60 p-3 sm:p-4 space-y-3 shadow-xs">
                        {/* Order Header */}
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-2 border-b border-gray-200/80 gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-black text-sm text-gray-900 bg-amber-100/90 text-amber-950 px-2.5 py-0.5 rounded-lg border border-amber-300">
                              Order #FZ_{orderNum}
                            </span>

                            {(() => {
                              const districtRef = orderSessions.find((s) => (s.payment_ref || "").toUpperCase().includes("DISTRICT"))?.payment_ref || "";
                              const districtMatch = districtRef.match(/DISTRICT(?:\s+ZOMATO)?:\s*([A-Z0-9_-]+)/i);
                              if (!districtMatch) return null;
                              return (
                                <span className="font-mono font-black text-xs sm:text-sm text-purple-950 bg-purple-200 border-2 border-purple-500 px-2.5 py-0.5 rounded-lg inline-flex items-center gap-1.5 shadow-sm animate-pulse">
                                  <span>DISTRICT ZOMATO CODE:</span>
                                  <span className="tracking-wider">{districtMatch[1].toUpperCase()}</span>
                                </span>
                              );
                            })()}

                            {(() => {
                              const tagsJoined = orderSessions.map((s) => s.tags || "").join(" ");
                              const remarkMatch = tagsJoined.match(/\[Remark:\s*([^\]]+)\]/i);
                              if (!remarkMatch) return null;
                              return (
                                <span className="font-extrabold text-xs text-red-950 bg-amber-200 border-2 border-red-500 px-2.5 py-0.5 rounded-lg inline-flex items-center gap-1.5 shadow-sm animate-pulse">
                                  <span>⚠️ REMARK:</span>
                                  <span>{remarkMatch[1].trim()}</span>
                                </span>
                              );
                            })()}

                            {/* Slots in this order */}
                            {timeSlotsInOrder.map((slotTime) => {
                              const matchingSession = orderSessions.find((s) => s.time_slot === slotTime);
                              const slotWristband = getSlotWristbandColor(
                                slotTime,
                                matchingSession?.slot_color,
                                matchingSession?.slot_color_name
                              );
                              const slotBadgeStyle = getWristbandBadgeStyle(slotWristband.hex);
                              return (
                                <div key={slotTime} className="flex items-center gap-1.5 text-xs font-semibold">
                                  <span className="font-mono text-gray-700 flex items-center gap-1">
                                    <Clock className="w-3 h-3 text-amber-600" />
                                    <span>{slotTime}</span>
                                  </span>
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md border shadow-2xs" style={slotBadgeStyle}>
                                    {slotWristband.name} Wristband
                                  </span>
                                </div>
                              );
                            })}
                          </div>

                          <div className="flex items-center gap-2 text-xs font-mono">
                            <span className="font-bold text-gray-700">
                              {totalOrderPlayers} Player(s)
                            </span>
                            <span className="text-gray-300">•</span>
                            <span className="font-bold text-gray-900">
                              {formatInr(orderTotalAmount)}
                            </span>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wider ${
                                allOrderPaid
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : orderSessions.some((s) => (s.payment_status || "").toLowerCase() === "partially paid")
                                  ? "bg-orange-50 text-orange-700 border border-orange-200"
                                  : "bg-amber-50 text-amber-700 border border-amber-200"
                              }`}
                            >
                              {allOrderPaid
                                ? "PAID"
                                : orderSessions.some((s) => (s.payment_status || "").toLowerCase() === "partially paid")
                                ? "PARTIALLY PAID"
                                : "UNPAID"}
                            </span>
                          </div>
                        </div>

                        {/* Sessions for this order */}
                        <div className="space-y-2">
                          {orderSessions.map((session) => {
                            const isPaid = (session.payment_status || "").toLowerCase() === "paid";
                            const isCanceled = (session.fulfillment_status || "").toLowerCase() === "canceled";
                            const isFulfilled =
                              (session.fulfillment_status || "").toUpperCase() === "ATTENDED" ||
                              (session.fulfillment_status || "").toLowerCase() === "fulfilled";
                            const isNoShow = (session.fulfillment_status || "").toLowerCase() === "no show";
                            const isSelected = activeSessionIds.includes(session.id) && !isCanceled;
                            const isAddonActivity = Boolean(
                              session.is_addon === 1 || 
                              (session.ticket_name && (
                                session.ticket_name.toUpperCase().includes("EXCAVATOR") || 
                                session.ticket_name.toUpperCase().includes("DUMP") ||
                                session.ticket_name.toUpperCase().includes("ADDON") ||
                                session.ticket_name.toUpperCase().includes("ADD-ON")
                              ))
                            );

                            return (
                              <div
                                key={session.id}
                                className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs transition-all ${
                                  isCanceled
                                    ? "bg-red-50/40 border-red-200 opacity-60"
                                    : isSelected
                                    ? "bg-white border-gray-200 shadow-sm"
                                    : "bg-gray-100/60 border-gray-200/80 opacity-75"
                                }`}
                              >
                                <div className="flex items-start sm:items-center gap-2.5">
                                  {/* Attending Checkbox */}
                                  {!isCanceled && !isPaid && (
                                    <input
                                      type="checkbox"
                                      checked={isSelected}
                                      onChange={() => toggleSessionActive(session.id)}
                                      className="w-4 h-4 mt-0.5 sm:mt-0 rounded border-gray-300 text-amber-600 focus:ring-amber-500 cursor-pointer shrink-0"
                                      title="Check if this player is playing and paying"
                                    />
                                  )}

                                  <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200/80 flex items-center justify-center shrink-0">
                                    <Car className="w-3.5 h-3.5 text-amber-700" />
                                  </div>

                                  <div>
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className={`font-bold ${isCanceled ? "line-through text-gray-400" : "text-gray-900"}`}>
                                        {session.ticket_name}
                                      </span>
                                      <span className="text-xs font-mono font-bold px-1.5 py-0.5 rounded bg-gray-100 text-gray-700 border border-gray-200">
                                        × {session.quantity}
                                      </span>
                                      {session.order_number && (
                                        <span className="text-[10px] text-gray-400 font-mono">
                                          #FZ_{session.order_number}
                                        </span>
                                      )}

                                      {/* Sub-Category Band Badge (if configured and not standard Participant) */}
                                      {(() => {
                                        const cleanName = (session.ticket_name || "").toUpperCase().replace(/[_\s-]+/g, "");
                                        if (cleanName === "PARTICIPANT") return null;

                                        const catBand = matchSubcategoryBand(session.ticket_name);
                                        if (catBand) {
                                          const badgeStyle = getWristbandBadgeStyle(catBand.color_hex);
                                          return (
                                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md border shadow-2xs" style={badgeStyle}>
                                              {catBand.color_name} Band
                                            </span>
                                          );
                                        }
                                        return null;
                                      })()}

                                      {/* Ticket Type Wristband Assignment in Check-In session (Participant has no band) */}
                                      {!isCanceled && !(() => {
                                        const cleanName = (session.ticket_name || "").toUpperCase().replace(/[_\s-]+/g, "");
                                        return cleanName === "PARTICIPANT";
                                      })() && (
                                        editingCategoryBandId === session.id ? (
                                          <div className="inline-flex flex-col gap-1 bg-white border border-indigo-400 rounded-lg p-2 shadow-sm min-w-[220px]">
                                            <div className="flex items-center justify-between text-[9px] font-bold text-gray-700 uppercase tracking-wide border-b border-gray-100 pb-1">
                                              <div className="flex items-center gap-1.5">
                                                <span className="font-extrabold text-indigo-900">{session.ticket_name}</span>
                                                <span className="text-gray-400 font-mono">({categoryBandInputs.length})</span>
                                              </div>
                                              <div className="flex items-center gap-1">
                                                <button
                                                  type="button"
                                                  onClick={() => handleSaveCategoryBand(session)}
                                                  disabled={isSavingCategoryBand}
                                                  className="text-white bg-indigo-600 hover:bg-indigo-700 px-2 py-0.5 rounded text-[9px] font-bold flex items-center gap-0.5"
                                                  title="Save Ticket Band"
                                                >
                                                  <CheckCircle2 className="w-3 h-3" />
                                                  <span>Save</span>
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() => setEditingCategoryBandId(null)}
                                                  disabled={isSavingCategoryBand}
                                                  className="text-gray-400 hover:text-gray-600 p-0.5"
                                                  title="Cancel"
                                                >
                                                  <X className="w-3 h-3" />
                                                </button>
                                              </div>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                              {categoryBandInputs.map((val, idx) => (
                                                <div key={idx} className="flex items-center gap-1">
                                                  {categoryBandInputs.length > 1 && (
                                                    <span className="text-[9px] font-black text-gray-400 font-mono">
                                                      #{idx + 1}:
                                                    </span>
                                                  )}
                                                  <input
                                                    type="text"
                                                    value={val}
                                                    onChange={(e) => {
                                                      const next = [...categoryBandInputs];
                                                      next[idx] = e.target.value;
                                                      setCategoryBandInputs(next);
                                                    }}
                                                    placeholder={`Band ${idx + 1}`}
                                                    className="w-16 text-[11px] font-semibold text-gray-900 bg-white border border-gray-300 rounded px-1 py-0.5 focus:outline-none font-mono"
                                                    autoFocus={idx === 0}
                                                    onKeyDown={(e) => {
                                                      if (e.key === "Enter") handleSaveCategoryBand(session);
                                                      if (e.key === "Escape") setEditingCategoryBandId(null);
                                                    }}
                                                  />
                                                </div>
                                              ))}
                                            </div>
                                            {categoryBandAssignError && (
                                              <div className="text-[9px] font-bold text-red-600 bg-red-50 border border-red-200 rounded px-1.5 py-0.5 mt-0.5 leading-tight flex items-start gap-1">
                                                <span className="font-black text-red-500">⚠️</span>
                                                <span>{categoryBandAssignError}</span>
                                              </div>
                                            )}
                                          </div>
                                        ) : session.category_wristband_number ? (
                                          <div className="inline-flex items-center gap-1 flex-wrap">
                                            <span className="text-[9px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-1 py-0.2 rounded">
                                              Ticket:
                                            </span>
                                            {session.category_wristband_number.split(/[\s,]+/).filter(Boolean).map((bCode: string, bIdx: number) => (
                                              <span key={bIdx} className="inline-flex items-center gap-0.5 bg-indigo-50 border border-indigo-300 text-indigo-900 px-1.5 py-0.5 rounded-full text-[10px] font-bold">
                                                <span>🏷️ <strong className="font-mono">{bCode}</strong></span>
                                              </span>
                                            ))}
                                            <button
                                              type="button"
                                              onClick={() => handleStartEditCategoryBand(session)}
                                              className="text-indigo-700 hover:text-indigo-950 p-0.5 hover:bg-indigo-100 rounded-full"
                                              title="Change Ticket Band #"
                                            >
                                              <Edit3 className="w-2.5 h-2.5" />
                                            </button>
                                          </div>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() => handleStartEditCategoryBand(session)}
                                            className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 hover:text-indigo-800 bg-indigo-50 border border-indigo-200 border-dashed px-1.5 py-0.5 rounded-full"
                                            title={`Assign ${session.ticket_name} wristband numbers`}
                                          >
                                            <span>+ Ticket Band # ({Math.max(1, session.quantity || 1)})</span>
                                          </button>
                                        )
                                      )}
                                    </div>
                                    <div className="text-[11px] text-gray-500 font-mono mt-0.5 flex flex-wrap items-center gap-1.5">
                                      {session.payment_ref ? <span>Ref: {session.payment_ref}</span> : null}
                                      {session.simulator_name ? <span>• {session.simulator_name} ({session.simulator_slot || "Auto"})</span> : null}

                                      {/* Wristband Number in Check-In session */}
                                      {!isCanceled && !isAddonActivity && (
                                        editingBandId === session.id ? (
                                          <div className="inline-flex flex-col gap-1 bg-white border border-blue-400 rounded-lg p-2 shadow-sm min-w-[220px]">
                                            <div className="flex items-center justify-between text-[9px] font-bold text-gray-700 uppercase tracking-wide border-b border-gray-100 pb-1">
                                              <div className="flex items-center gap-1.5">
                                                <span
                                                  className="w-2.5 h-2.5 rounded-full border border-gray-300 shrink-0"
                                                  style={{ backgroundColor: getSlotWristbandColor(session.time_slot, session.slot_color, session.slot_color_name).hex }}
                                                />
                                                <span className="font-extrabold text-gray-900">{session.ticket_name}</span>
                                                <span className="text-gray-400 font-mono">({bandInputs.length})</span>
                                              </div>
                                              <div className="flex items-center gap-1">
                                                <button
                                                  type="button"
                                                  onClick={() => handleSaveWristband(session)}
                                                  disabled={isSavingBand}
                                                  className="text-white bg-green-600 hover:bg-green-700 px-2 py-0.5 rounded text-[9px] font-bold flex items-center gap-0.5"
                                                  title="Save"
                                                >
                                                  <CheckCircle2 className="w-3 h-3" />
                                                  <span>Save</span>
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() => setEditingBandId(null)}
                                                  disabled={isSavingBand}
                                                  className="text-gray-400 hover:text-gray-600 p-0.5"
                                                  title="Cancel"
                                                >
                                                  <X className="w-3 h-3" />
                                                </button>
                                              </div>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                              {bandInputs.map((val, idx) => (
                                                <div key={idx} className="flex items-center gap-1">
                                                  {bandInputs.length > 1 && (
                                                    <span className="text-[9px] font-black text-gray-400 font-mono">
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
                                                    className="w-16 text-[11px] font-semibold text-gray-900 bg-white border border-gray-300 rounded px-1 py-0.5 focus:outline-none font-mono"
                                                    autoFocus={idx === 0}
                                                    onKeyDown={(e) => {
                                                      if (e.key === "Enter") handleSaveWristband(session);
                                                      if (e.key === "Escape") setEditingBandId(null);
                                                    }}
                                                  />
                                                </div>
                                              ))}
                                            </div>
                                            {bandAssignError && (
                                              <div className="text-[9px] font-bold text-red-600 bg-red-50 border border-red-200 rounded px-1.5 py-0.5 mt-0.5 leading-tight flex items-start gap-1">
                                                <span className="font-black text-red-500">⚠️</span>
                                                <span>{bandAssignError}</span>
                                              </div>
                                            )}
                                          </div>
                                        ) : session.wristband_number ? (
                                          <div className="inline-flex items-center gap-1 flex-wrap">
                                            {session.wristband_number.split(/[\s,]+/).filter(Boolean).map((bCode: string, bIdx: number) => (
                                              <span key={bIdx} className="inline-flex items-center gap-0.5 bg-amber-50 border border-amber-300 text-amber-900 px-1.5 py-0.5 rounded-full text-[10px] font-bold">
                                                <span>🏷️ <strong className="font-mono">{bCode}</strong></span>
                                              </span>
                                            ))}
                                            <button
                                              type="button"
                                              onClick={() => handleStartEditBand(session)}
                                              className="text-amber-700 hover:text-amber-950 p-0.5 hover:bg-amber-100 rounded-full"
                                              title="Change Band #"
                                            >
                                              <Edit3 className="w-2.5 h-2.5" />
                                            </button>
                                          </div>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() => handleStartEditBand(session)}
                                            className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-600 hover:text-blue-800 bg-blue-50 border border-blue-200 border-dashed px-1.5 py-0.5 rounded-full"
                                            title="Assign wristband numbers"
                                          >
                                            <span>+ Band # ({Math.max(1, session.quantity || 1)})</span>
                                          </button>
                                        )
                                      )}
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center justify-between sm:justify-end gap-2">
                                  {(() => {
                                    const isPartial = (session.payment_status || "").toLowerCase() === "partially paid";
                                    const depositAmt = Number(session.deposit_amount || 0);
                                    const dueAmt = isPartial ? Math.max(0, session.total_amount - depositAmt) : session.total_amount;
                                    return (
                                      <>
                                        <div className="text-right leading-tight">
                                          <span className={`font-mono font-bold ${isCanceled ? "text-gray-400 line-through" : "text-gray-900"}`}>
                                            {formatInr(dueAmt)}
                                          </span>
                                          {isPartial && depositAmt > 0 && (
                                            <div className="text-[10px] text-emerald-700 font-semibold">
                                              Paid {formatInr(depositAmt)} / {formatInr(session.total_amount)}
                                            </div>
                                          )}
                                        </div>
                                        <span
                                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                            isPaid
                                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                              : isPartial
                                              ? "bg-orange-50 text-orange-700 border border-orange-200"
                                              : "bg-amber-50 text-amber-700 border border-amber-200"
                                          }`}
                                        >
                                          {isPaid ? "PAID" : isPartial ? "PARTIALLY PAID" : "UNPAID"}
                                        </span>
                                      </>
                                    );
                                  })()}
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                      isCanceled
                                        ? "bg-red-50 text-red-700 border border-red-200"
                                        : isFulfilled
                                        ? "bg-blue-50 text-blue-700 border border-blue-200"
                                        : isNoShow
                                        ? "bg-amber-100 text-amber-900 border border-amber-300"
                                        : "bg-gray-100 text-gray-600 border border-gray-200"
                                    }`}
                                  >
                                    {isCanceled ? "CANCELED" : isFulfilled ? "ATTENDED" : isNoShow ? "NO SHOW" : "UNFULFILLED"}
                                  </span>

                                  {/* Individual Walkout / Participant Reduction button */}
                                  {!isCanceled && (
                                    <div className="flex items-center gap-1.5 ml-1">
                                      {/* If VIP session with multiple participants, show dedicated eliminate button */}
                                      {hasMultipleSimParticipants(session) && (
                                        <button
                                          type="button"
                                          onClick={() => setParticipantEliminationModal({ isOpen: true, session })}
                                          disabled={isCancelingWalkout}
                                          className="px-2 py-1 text-[11px] font-bold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200/80 rounded-lg transition-colors flex items-center gap-1 shadow-2xs"
                                          title="Choose which VIP participant to eliminate"
                                        >
                                          <UserX className="w-3 h-3 text-red-500" />
                                          <span>Select Player to Drop</span>
                                        </button>
                                      )}

                                      {/* Stepper Pill */}
                                      <div className="flex items-center bg-gray-50 border border-gray-200 rounded-lg overflow-hidden shadow-2xs">
                                        <button
                                          type="button"
                                          onClick={() => handleReduceParticipant(session.id)}
                                          disabled={isCancelingWalkout}
                                          className="px-2 py-1 text-gray-600 hover:text-amber-700 hover:bg-amber-100 transition-colors flex items-center justify-center disabled:opacity-40"
                                          title={session.quantity > 1 ? `Remove 1 player (-1)` : `Cancel this session`}
                                        >
                                          <Minus className="w-3 h-3" />
                                        </button>

                                        <button
                                          type="button"
                                          onClick={() => handleCustomParticipantCount(session.id)}
                                          disabled={isCancelingWalkout}
                                          className="px-2 py-1 text-[11px] font-mono font-bold text-gray-800 hover:bg-gray-200 transition-colors border-x border-gray-200 flex items-center gap-1"
                                          title="Click to enter exact player count or remove multiple"
                                        >
                                          <span>{session.quantity}</span>
                                          <Edit3 className="w-2.5 h-2.5 text-gray-400" />
                                        </button>

                                        {!isVipOrSimSession(session) && (
                                          <button
                                            type="button"
                                            onClick={() => handleIncreaseParticipant(session.id)}
                                            disabled={isCancelingWalkout}
                                            className="px-2 py-1 text-gray-600 hover:text-emerald-700 hover:bg-emerald-100 transition-colors flex items-center justify-center disabled:opacity-40"
                                            title="Add 1 player back (+1)"
                                          >
                                            <Plus className="w-3 h-3" />
                                          </button>
                                        )}
                                      </div>

                                      <button
                                        type="button"
                                        onClick={() => handleCancelWalkout([session.id], "Player Backed Out at Desk")}
                                        disabled={isCancelingWalkout}
                                        className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                                        title="Player not interested / backed out (Release slot)"
                                      >
                                        <UserMinus className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Dynamic Due calculation */}
              {(() => {
                const effectiveDue = getComputedTotalDue(verifiedSessions);
                const hasPendingDue = effectiveDue > 0;

                if (!hasPendingDue && !paymentSuccess) {
                  return (
                    <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2.5 text-emerald-900 font-medium">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>All selected active sessions are paid &amp; cleared for track entry!</span>
                      </div>
                    </div>
                  );
                }

                if (hasPendingDue && !paymentSuccess) {
                  return (
                    <div className="p-4 sm:p-5 rounded-2xl bg-amber-50/70 border-2 border-amber-300 shadow-sm space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-amber-200">
                        <div className="flex items-center gap-2">
                          <CreditCard className="w-5 h-5 text-amber-700" />
                          <div>
                            <h4 className="text-sm sm:text-base font-bold text-gray-900">
                              Desk Payment Collection Required
                            </h4>
                            <p className="text-xs text-amber-800">
                              Customer has unpaid / pay-at-desk sessions today.
                            </p>
                          </div>
                        </div>

                        <div className="text-left sm:text-right">
                          <span className="text-[11px] uppercase tracking-wider font-mono text-amber-800 font-bold block">
                            Total Due ({verifiedSessions.filter((s) => activeSessionIds.includes(s.id) && (s.payment_status || "").toLowerCase() !== "paid").length} Player(s))
                          </span>
                          <span className="text-xl sm:text-2xl font-mono font-black text-amber-900">
                            {formatInr(effectiveDue)}
                          </span>
                        </div>
                      </div>

                      {/* WhatsApp Payment Link Action Banner */}
                      {isPaymentLinkEnabled && (
                        <div className="p-3.5 sm:p-4 rounded-xl bg-gradient-to-r from-emerald-500/10 via-teal-500/10 to-green-500/10 border border-emerald-300 flex flex-col sm:flex-row items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5">
                            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                              <Send className="w-4 h-4" />
                            </div>
                            <div>
                              <span className="text-xs font-bold text-gray-900 block">
                                Send Payment Link to Customer
                              </span>
                              <span className="text-[11px] text-gray-600 block">
                                Dispatches secure online payment link directly to {countryCode} {phoneNumber} via WhatsApp.
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                            <button
                              type="button"
                              onClick={handleSendPaymentLinkWhatsApp}
                              disabled={isSendingPaymentLink}
                              className="w-full sm:w-auto px-4 py-2 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 active:scale-95 transition-all shadow-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              {isSendingPaymentLink ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  <span>Generating Link...</span>
                                </>
                              ) : (
                                <>
                                  <Share2 className="w-3.5 h-3.5" />
                                  <span>Send Link via WhatsApp</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Payment Link Notice & Quick Actions */}
                      {paymentLinkNotice && (
                        <div className={`p-3.5 rounded-xl border text-xs space-y-2 animate-in fade-in ${
                          paymentLinkNotice.type === "success" 
                            ? "bg-emerald-50 border-emerald-300 text-emerald-900" 
                            : "bg-red-50 border-red-300 text-red-900"
                        }`}>
                          <div className="flex items-start gap-2">
                            {paymentLinkNotice.type === "success" ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                            ) : (
                              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                            )}
                            <div className="flex-1 font-medium">
                              <span>{paymentLinkNotice.message}</span>
                            </div>
                          </div>

                          {paymentLinkNotice.type === "success" && (
                            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-emerald-200/60">
                              {paymentLinkNotice.waMeUrl && (
                                <a
                                  href={paymentLinkNotice.waMeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] transition-colors"
                                >
                                  <span>Open WhatsApp Chat</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                              {paymentLinkNotice.paymentUrl && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (typeof navigator !== "undefined" && navigator.clipboard) {
                                      navigator.clipboard.writeText(paymentLinkNotice.paymentUrl!);
                                      setCopiedLink(true);
                                      setTimeout(() => setCopiedLink(false), 2000);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-emerald-300 hover:bg-emerald-50 text-emerald-800 font-bold text-[11px] transition-colors"
                                >
                                  <Copy className="w-3 h-3 text-emerald-700" />
                                  <span>{copiedLink ? "✓ Copied Link!" : "Copy Payment Link"}</span>
                                </button>
                              )}
                              {activePaymentToken && (
                                <button
                                  type="button"
                                  onClick={() => handleCheckPaymentStatus(activePaymentToken)}
                                  disabled={isCheckingPaymentStatus}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold text-[11px] transition-colors disabled:opacity-50"
                                  title="Check if customer completed online payment"
                                >
                                  <RefreshCw className={`w-3 h-3 text-emerald-800 ${isCheckingPaymentStatus ? "animate-spin" : ""}`} />
                                  <span>{isCheckingPaymentStatus ? "Checking..." : "Check Payment Status"}</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      <form onSubmit={handleCollectAndFulfill} className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                          {/* Input 1: Transaction Ref / Note */}
                          <div>
                            <label className="block text-xs uppercase tracking-wider font-bold text-gray-700 mb-1.5">
                              Transaction Ref / Note <span className="text-red-500">*</span>
                            </label>
                            <input
                              type="text"
                              required
                              value={deskTransactionRef}
                              onChange={(e) => setDeskTransactionRef(e.target.value)}
                              placeholder="e.g. UPI Ref / Cash / POS Slip #"
                              className="w-full bg-white text-gray-900 font-medium text-xs sm:text-sm px-3.5 py-2.5 rounded-xl border border-gray-300 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20 transition-all placeholder:text-gray-400 shadow-sm"
                            />
                            <span className="text-[10px] text-gray-500 mt-1 block">
                              Required for audit reconciliation.
                            </span>
                          </div>

                          {/* Input 2: Amount Collected */}
                          <div>
                            <label className="block text-xs uppercase tracking-wider font-bold text-gray-700 mb-1.5">
                              Amount Collected (₹) <span className="text-red-500">*</span>
                            </label>
                            <input
                              type="number"
                              required
                              value={deskAmountCollected}
                              onChange={(e) => setDeskAmountCollected(e.target.value)}
                              placeholder={String(effectiveDue)}
                              className="w-full bg-white text-gray-900 font-mono font-bold text-xs sm:text-sm px-3.5 py-2.5 rounded-xl border border-gray-300 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/20 transition-all placeholder:text-gray-400 shadow-sm"
                            />
                            <div className="text-[10px] mt-1">
                              {deskAmountCollected === "" ? (
                                <span className="text-gray-500">
                                  Must exactly match {formatInr(effectiveDue)}.
                                </span>
                              ) : Number(deskAmountCollected) === effectiveDue ? (
                                <span className="text-emerald-700 font-semibold">
                                  ✓ Exact match! Ready to confirm.
                                </span>
                              ) : (
                                <span className="text-red-600 font-semibold">
                                  ⚠️ Amount must equal {formatInr(effectiveDue)} (Diff: {formatInr(Math.abs(Number(deskAmountCollected) - effectiveDue))})
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {paymentError && (
                          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                            <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                            <span>{paymentError}</span>
                          </div>
                        )}

                        <div className="flex flex-col sm:flex-row items-center gap-2">
                          <button
                            type="submit"
                            disabled={
                              isCollectingPayment ||
                              !deskTransactionRef.trim() ||
                              Number(deskAmountCollected) !== effectiveDue
                            }
                            className="w-full sm:flex-1 py-3 sm:py-3.5 rounded-xl font-bold text-xs sm:text-sm bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white active:scale-[0.99] transition-all shadow-md shadow-amber-500/20 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                          >
                            {isCollectingPayment ? (
                              <>
                                <Loader2 className="w-4 h-4 animate-spin text-white" />
                                <span>Fulfilling &amp; Recording Payment...</span>
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="w-4 h-4 text-white" />
                                <span>Confirm &amp; Mark as Paid &amp; Fulfilled ({formatInr(effectiveDue)})</span>
                              </>
                            )}
                          </button>

                          {/* Step 3 Full Walkout Option */}
                          <button
                            type="button"
                            disabled={isCancelingWalkout}
                            onClick={() => handleCancelWalkout(undefined, "Customer Decided Not to Play After Verification")}
                            className="w-full sm:w-auto px-4 py-3 sm:py-3.5 rounded-xl font-bold text-xs text-red-600 hover:text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 flex items-center justify-center gap-1.5 transition-all disabled:opacity-50"
                            title="Release remaining slots and cancel booking"
                          >
                            <UserMinus className="w-4 h-4" />
                            <span>Release Slots (Walkout)</span>
                          </button>
                        </div>
                      </form>
                    </div>
                  );
                }

                return (
                  /* All Paid / Attended Banner */
                  <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 text-center space-y-2">
                    <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 mx-auto flex items-center justify-center border border-emerald-300">
                      <CheckCircle2 className="w-6 h-6" />
                    </div>
                    <h4 className="text-base font-bold text-gray-900">
                      Track Entry Authorized! 🎉
                    </h4>
                    <p className="text-xs text-gray-600 max-w-md mx-auto">
                      All selected sessions for this customer are verified, fully paid, and marked ATTENDED in the system. Customer is cleared to receive wristbands and enter the track.
                    </p>

                    <div className="pt-2 flex items-center justify-center">
                      <button
                        type="button"
                        onClick={handleClose}
                        className="w-full sm:w-auto px-8 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-[#ff5a1f] text-white hover:bg-[#e04812] transition-colors shadow-sm"
                      >
                        Done / Close Modal
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        {/* Dedicated VIP Participant Elimination Dialog */}
        {participantEliminationModal.isOpen && participantEliminationModal.session && (() => {
          const sess = participantEliminationModal.session;
          const parsedSlots = parseSimPerkDisplay(sess.simulator_name || undefined, sess.simulator_slot || undefined);

          // Group by participant
          const pMap = new Map<number, ParsedSimSlot[]>();
          if (parsedSlots.some(s => s.participantNum !== undefined)) {
            for (const item of parsedSlots) {
              const pNum = item.participantNum || 1;
              if (!pMap.has(pNum)) pMap.set(pNum, []);
              pMap.get(pNum)!.push(item);
            }
          } else {
            // If no explicit P1/P2 tag, map by 1..quantity
            for (let i = 0; i < sess.quantity; i++) {
              const pNum = i + 1;
              const slot = parsedSlots[i] || { sessionNum: pNum, simulatorName: sess.simulator_name || "Simulator", slotLabel: sess.simulator_slot || "Pending" };
              pMap.set(pNum, [slot]);
            }
          }

          const participantEntries = Array.from(pMap.entries()).sort((a, b) => a[0] - b[0]);

          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
              <div className="bg-white rounded-2xl max-w-lg w-full border border-gray-200 shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150">
                {/* Header */}
                <div className="px-5 py-4 border-b border-gray-100 bg-gradient-to-r from-red-50 to-orange-50/50 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-red-100 border border-red-200 flex items-center justify-center text-red-600">
                      <UserX className="w-5 h-5" />
                    </div>
                    <div>
                      <h4 className="font-bold text-gray-900 text-sm sm:text-base">
                        Select VIP Participant to Eliminate
                      </h4>
                      <p className="text-[11px] text-gray-500 font-mono">
                        {sess.ticket_name} • Order #FZ_{sess.order_number || sess.id}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setParticipantEliminationModal({ isOpen: false, session: null })}
                    className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-white/80 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Body Explanation */}
                <div className="p-5 space-y-4">
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200/80 text-amber-900 text-xs flex items-start gap-2">
                    <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      Each participant has a distinct simulator and slot. Select exactly which participant backed out or is not attending to release their specific simulator slot without affecting others.
                    </span>
                  </div>

                  {/* List of Participants */}
                  <div className="space-y-2.5">
                    {participantEntries.map(([pNum, items]: [number, ParsedSimSlot[]]) => {
                      const simSummary = items.map((it: ParsedSimSlot) => `${it.simulatorName} (${it.slotLabel})`).join(" & ");
                      return (
                        <div
                          key={pNum}
                          className="p-3.5 rounded-xl border border-gray-200 bg-gray-50/70 hover:bg-white hover:border-red-300 transition-all flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shadow-2xs"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="w-6 h-6 rounded-md bg-gray-900 text-white font-black text-xs flex items-center justify-center">
                                P{pNum}
                              </span>
                              <span className="font-bold text-gray-900 text-sm">
                                Participant {pNum}
                              </span>
                            </div>
                            <div className="pl-8 space-y-0.5">
                              {items.map((it: ParsedSimSlot, idx: number) => (
                                <div key={idx} className="text-xs text-gray-600 flex items-center gap-2">
                                  <span className="font-semibold text-gray-800">{it.simulatorName}</span>
                                  <span className="text-gray-400">•</span>
                                  <span className="px-2 py-0.5 rounded bg-orange-100/80 text-[#ff5a1f] font-mono font-bold text-[10px]">
                                    {it.slotLabel}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={isCancelingWalkout}
                            onClick={() => executeEliminateParticipant(sess.id, pNum, simSummary)}
                            className="self-end sm:self-center px-3 py-1.5 rounded-lg font-bold text-xs bg-red-600 hover:bg-red-700 active:scale-95 text-white shadow-sm flex items-center gap-1.5 transition-all disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Eliminate P{pNum}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Footer */}
                <div className="px-5 py-3 bg-gray-50 border-t border-gray-100 flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => setParticipantEliminationModal({ isOpen: false, session: null })}
                    className="px-4 py-2 rounded-xl text-xs font-bold text-gray-600 hover:text-gray-900 hover:bg-gray-100 transition-colors"
                  >
                    Cancel / Keep All
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Modal Footer */}
        <div className="px-5 sm:px-7 py-3.5 bg-gray-50 border-t border-gray-100 flex items-center justify-between text-xs text-gray-500">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-amber-600" />
            <span>Havoc RC Fun Zone Desk Verification Engine</span>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="text-gray-500 hover:text-gray-800 font-medium transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

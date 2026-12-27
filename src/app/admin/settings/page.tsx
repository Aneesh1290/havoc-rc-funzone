"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { 
  CreditCard, 
  KeyRound, 
  Check, 
  AlertCircle, 
  ShieldCheck, 
  Eye, 
  EyeOff, 
  Loader2, 
  ToggleLeft, 
  ToggleRight,
  Layers,
  Building2,
  Server,
  Star,
  MessageSquare,
  Sparkles,
  ExternalLink,
  Send,
  FileText,
  BellRing,
  Phone,
  Plus,
  Trash2,
  Smartphone,
  Clock,
  RefreshCw,
} from "lucide-react";
import { changePasswordAction } from "@/app/login/actions";
import { 
  getAdminPaymentSettingsAction, 
  updateAdminPaymentSettingsAction, 
  AdminPaymentSettings, 
  GatewayProvider, 
  GatewayEnvironment,
  DefaultPaymentMethod,
  getDeskPaymentLinkSettingsAction,
  updateDeskPaymentLinkSettingsAction,
  DeskPaymentLinkSettings,
  getAdvanceNotificationSettingsAction,
  updateAdvanceNotificationSettingsAction,
  testAdvanceReminderWhatsAppAction,
  AdvanceNotificationSettings,
  getAdminBookingAlertSettingsAction,
  updateAdminBookingAlertSettingsAction,
  testAdminBookingAlertAction,
  triggerAdminUpcomingAlertsManualAction,
  AdminBookingAlertSettings
} from "@/app/actions/payment-settings";
import { getRecoveryContactsAction, saveRecoveryContactsAction } from "@/app/login/actions";
import { sendTestAdminEmailAction, sendTestWhatsAppTemplateAction, type TestWhatsAppTemplateKey } from "@/app/actions/tickets";

export default function SettingsPage() {
  // Password state
  const [passwordState, setPasswordState] = useState<{
    isLoading: boolean;
    error: string | null;
    success: string | null;
  }>({
    isLoading: false,
    error: null,
    success: null,
  });

  // Forgot Password OTP Recipients state
  const [recoveryPhone1, setRecoveryPhone1] = useState("");
  const [recoveryPhone2, setRecoveryPhone2] = useState("");
  const [recoveryEmail1, setRecoveryEmail1] = useState("");
  const [recoveryEmail2, setRecoveryEmail2] = useState("");
  const [isSavingRecovery, setIsSavingRecovery] = useState(false);
  const [recoveryFeedback, setRecoveryFeedback] = useState<{ success: boolean; message: string } | null>(null);

  // Test Admin Email state
  const [testEmailAddress, setTestEmailAddress] = useState("");
  const [isSendingTestEmail, setIsSendingTestEmail] = useState(false);
  const [testEmailFeedback, setTestEmailFeedback] = useState<{ success: boolean; message: string } | null>(null);

  // Test WhatsApp Templates state
  const [testWaPhone, setTestWaPhone] = useState("");
  const [sendingWaKey, setSendingWaKey] = useState<string | null>(null);
  const [testWaResults, setTestWaResults] = useState<Array<{ key: string; label: string; success: boolean; error?: string }>>([]);

  useEffect(() => {
    getRecoveryContactsAction().then((res) => {
      if (res?.success) {
        setRecoveryPhone1(res.phone1 || "");
        setRecoveryPhone2(res.phone2 || "");
        setRecoveryEmail1(res.email1 || "");
        setRecoveryEmail2(res.email2 || "");
      }
    }).catch(() => {});
  }, []);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // Payment Settings State
  const [isPaymentLoading, setIsPaymentLoading] = useState(true);
  const [isPaymentSaving, setIsPaymentSaving] = useState(false);
  const [paymentSuccessMsg, setPaymentSuccessMsg] = useState<string | null>(null);
  const [paymentErrorMsg, setPaymentErrorMsg] = useState<string | null>(null);

  const [paymentSettings, setPaymentSettings] = useState<AdminPaymentSettings>({
    enableOnline: true,
    enableDesk: true,
    defaultMethod: "online",
    activeGateway: "icici",
    gatewayEnv: "live",
    icici: {
      merchantId: "100000000531583",
      aggregatorId: "100000000531582",
      secretKey: "9927ca2f-17bd-401d-8ae4-c34f5ea641bc",
    },
    razorpay: {
      keyId: "",
      keySecret: "",
    },
    phonepe: {
      merchantId: "",
      saltKey: "",
      saltIndex: "1",
    },
    cashfree: {
      appId: "",
      secretKey: "",
    },
  });

  // WhatsApp Desk Payment Link Settings State
  const [deskPaySettings, setDeskPaySettings] = useState<DeskPaymentLinkSettings>({
    enabled: true,
    brandName: "Havoc RC Fun Zone",
    templateName: "havoc_payment_link",
  });
  const [isDeskPaySaving, setIsDeskPaySaving] = useState(false);
  const [deskPaySuccessMsg, setDeskPaySuccessMsg] = useState<string | null>(null);
  const [deskPayErrorMsg, setDeskPayErrorMsg] = useState<string | null>(null);

  // Advance Booking Notifications Settings State
  const [advanceNotifySettings, setAdvanceNotifySettings] = useState<AdvanceNotificationSettings>({
    enabled: true,
    hoursBefore: 24,
    brandName: "Havoc RC Fun Zone",
    templateName: "havoc_advance_booking_reminder",
  });
  const [isAdvanceSaving, setIsAdvanceSaving] = useState(false);
  const [advanceSuccessMsg, setAdvanceSuccessMsg] = useState<string | null>(null);
  const [advanceErrorMsg, setAdvanceErrorMsg] = useState<string | null>(null);
  const [testAdvancePhone, setTestAdvancePhone] = useState("");
  const [isTestingAdvance, setIsTestingAdvance] = useState(false);
  const [testAdvanceResult, setTestAdvanceResult] = useState<{ type: 'success' | 'error'; message: string; waMeUrl?: string } | null>(null);

  // Admin Booking WhatsApp Alert Settings State
  const [adminAlertSettings, setAdminAlertSettings] = useState<AdminBookingAlertSettings>({
    enabled: true,
    instantAlertsEnabled: true,
    upcomingAlertsEnabled: true,
    consolidateSlotAlerts: true,
    upcomingLeadMinutes: 30,
    brandName: "Havoc RC Fun Zone",
    upcomingTemplateName: "havoc_admin_booking_reminder",
    slotSummaryTemplateName: "havoc_admin_booking_reminder",
    phoneNumbers: [],
  });
  const [newPhoneNumber, setNewPhoneNumber] = useState("");
  const [isAlertSaving, setIsAlertSaving] = useState(false);
  const [alertSuccessMsg, setAlertSuccessMsg] = useState<string | null>(null);
  const [alertErrorMsg, setAlertErrorMsg] = useState<string | null>(null);
  const [testAlertPhone, setTestAlertPhone] = useState("");
  const [testAlertMode, setTestAlertMode] = useState<"slot_summary" | "upcoming" | "instant">("slot_summary");
  const [isTestAlertSending, setIsTestAlertSending] = useState(false);
  const [testAlertFeedback, setTestAlertFeedback] = useState<{ success: boolean; message: string } | null>(null);
  const [isManualChecking, setIsManualChecking] = useState(false);
  const [manualCheckFeedback, setManualCheckFeedback] = useState<{ success: boolean; message: string } | null>(null);

  useEffect(() => {
    async function loadAllSettings() {
      try {
        setIsPaymentLoading(true);
        const [paymentData, deskPayData, advanceData, alertData] = await Promise.all([
          getAdminPaymentSettingsAction(),
          getDeskPaymentLinkSettingsAction(),
          getAdvanceNotificationSettingsAction(),
          getAdminBookingAlertSettingsAction(),
        ]);
        setPaymentSettings(paymentData);
        setDeskPaySettings(deskPayData);
        setAdvanceNotifySettings(advanceData);
        setAdminAlertSettings(alertData);
      } catch (err: any) {
        console.error("Failed to load settings:", err);
      } finally {
        setIsPaymentLoading(false);
      }
    }
    loadAllSettings();
  }, []);

  const handleAddPhoneNumber = () => {
    const trimmed = newPhoneNumber.trim();
    if (!trimmed) return;
    if (adminAlertSettings.phoneNumbers.includes(trimmed)) {
      setAlertErrorMsg("This phone number is already added.");
      setTimeout(() => setAlertErrorMsg(null), 3000);
      return;
    }
    setAdminAlertSettings(prev => ({
      ...prev,
      phoneNumbers: [...prev.phoneNumbers, trimmed],
    }));
    setNewPhoneNumber("");
    setAlertErrorMsg(null);
  };

  const handleRemovePhoneNumber = (indexToRemove: number) => {
    setAdminAlertSettings(prev => ({
      ...prev,
      phoneNumbers: prev.phoneNumbers.filter((_, idx) => idx !== indexToRemove),
    }));
  };

  const handleSaveAdminAlertSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsAlertSaving(true);
    setAlertSuccessMsg(null);
    setAlertErrorMsg(null);

    try {
      const res = await updateAdminBookingAlertSettingsAction(adminAlertSettings);
      if (res.success) {
        setAlertSuccessMsg("Admin WhatsApp booking alert settings saved successfully!");
        setTimeout(() => setAlertSuccessMsg(null), 4000);
      } else {
        setAlertErrorMsg(res.error || "Failed to save settings.");
      }
    } catch (err: any) {
      setAlertErrorMsg(err?.message || "An unexpected error occurred.");
    } finally {
      setIsAlertSaving(false);
    }
  };

  const handleSendTestAlert = async () => {
    const targetPhone = testAlertPhone.trim() || adminAlertSettings.phoneNumbers[0];
    if (!targetPhone) {
      setTestAlertFeedback({ success: false, message: "Please enter or configure a phone number to test." });
      return;
    }
    setIsTestAlertSending(true);
    setTestAlertFeedback(null);
    try {
      const res = await testAdminBookingAlertAction(targetPhone, testAlertMode);
      if (res.success) {
        const modeLabel = testAlertMode === "slot_summary" 
          ? "Consolidated Slot Summary (Multi-booking digest)"
          : testAlertMode === "upcoming" 
            ? "30-min prior single booking" 
            : "instant booking";
        setTestAlertFeedback({ 
          success: true, 
          message: `Test ${modeLabel} WhatsApp alert sent successfully to ${targetPhone}!` 
        });
      } else {
        setTestAlertFeedback({ 
          success: false, 
          message: res.error || `Failed to dispatch test template "${testAlertMode === "upcoming" ? adminAlertSettings.upcomingTemplateName : "havoc_booking_confirmation"}". Check INTERAKT_API_KEY.` 
        });
      }
    } catch (err: any) {
      setTestAlertFeedback({ success: false, message: err?.message || "Test dispatch failed" });
    } finally {
      setIsTestAlertSending(false);
    }
  };

  const handleTriggerManualUpcomingCheck = async () => {
    setIsManualChecking(true);
    setManualCheckFeedback(null);
    try {
      const res = await triggerAdminUpcomingAlertsManualAction();
      setManualCheckFeedback({
        success: res.success,
        message: res.message || (res.error ? String(res.error) : "Upcoming check finished."),
      });
    } catch (err: any) {
      setManualCheckFeedback({ success: false, message: err?.message || "Check failed" });
    } finally {
      setIsManualChecking(false);
    }
  };

  const handleSaveAdvanceNotifySettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsAdvanceSaving(true);
    setAdvanceSuccessMsg(null);
    setAdvanceErrorMsg(null);

    try {
      const res = await updateAdvanceNotificationSettingsAction(advanceNotifySettings);
      if (res.success) {
        setAdvanceSuccessMsg("Advance booking notification settings saved successfully!");
        setTimeout(() => setAdvanceSuccessMsg(null), 4000);
      } else {
        setAdvanceErrorMsg(res.error || "Failed to save settings.");
      }
    } catch (err: any) {
      setAdvanceErrorMsg(err?.message || "An unexpected error occurred.");
    } finally {
      setIsAdvanceSaving(false);
    }
  };

  const handleTestAdvanceReminder = async () => {
    if (!testAdvancePhone.trim()) {
      setTestAdvanceResult({ type: 'error', message: 'Please enter a valid WhatsApp phone number with country code (e.g. +91 9876543210).' });
      return;
    }
    setIsTestingAdvance(true);
    setTestAdvanceResult(null);
    try {
      const res = await testAdvanceReminderWhatsAppAction(testAdvancePhone.trim());
      if (res.success) {
        setTestAdvanceResult({ type: 'success', message: res.message || 'Test reminder dispatched successfully!', waMeUrl: res.waMeUrl });
      } else {
        setTestAdvanceResult({ type: 'error', message: res.error || res.message || 'Failed to dispatch test reminder.' });
      }
    } catch (err: any) {
      setTestAdvanceResult({ type: 'error', message: err?.message || 'Error sending test reminder.' });
    } finally {
      setIsTestingAdvance(false);
    }
  };

  const handleSaveDeskPaySettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsDeskPaySaving(true);
    setDeskPaySuccessMsg(null);
    setDeskPayErrorMsg(null);

    try {
      const res = await updateDeskPaymentLinkSettingsAction(deskPaySettings);
      if (res.success) {
        setDeskPaySuccessMsg("WhatsApp payment link settings saved successfully!");
        setTimeout(() => setDeskPaySuccessMsg(null), 4000);
      } else {
        setDeskPayErrorMsg(res.error || "Failed to save settings.");
      }
    } catch (err: any) {
      setDeskPayErrorMsg(err?.message || "An unexpected error occurred.");
    } finally {
      setIsDeskPaySaving(false);
    }
  };

  const handleSavePaymentSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsPaymentSaving(true);
    setPaymentSuccessMsg(null);
    setPaymentErrorMsg(null);

    try {
      const res = await updateAdminPaymentSettingsAction(paymentSettings);
      if (res.success) {
        setPaymentSuccessMsg("Payment gateway settings saved successfully! Changes are live immediately.");
        setTimeout(() => setPaymentSuccessMsg(null), 5000);
      } else {
        setPaymentErrorMsg(res.error || "Failed to update payment settings");
      }
    } catch (err: any) {
      setPaymentErrorMsg(err.message || "Failed to update payment settings");
    } finally {
      setIsPaymentSaving(false);
    }
  };



  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordState({ isLoading: true, error: null, success: null });

    const formData = new FormData();
    formData.append("currentPassword", currentPassword);
    formData.append("newPassword", newPassword);
    formData.append("confirmPassword", confirmPassword);

    try {
      const res = await changePasswordAction(formData);
      if (res?.error) {
        setPasswordState({ isLoading: false, error: res.error, success: null });
      } else {
        setPasswordState({
          isLoading: false,
          error: null,
          success: "Password successfully updated and securely hashed!",
        });
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
      }
    } catch (err: any) {
      setPasswordState({
        isLoading: false,
        error: "Failed to update password. Please try again.",
        success: null,
      });
    }
  };

  return (
    <div className="max-w-4xl mx-auto pb-16">
      <div className="mb-8">
        <h1 className="text-3xl font-heading font-black text-gray-900 tracking-tight">Settings</h1>
        <p className="text-gray-500 mt-1">Configure your payment gateways, checkout methods, and security preferences.</p>
      </div>

      <div className="space-y-8">
        {/* ========================================================================= */}
        {/* 1. PAYMENT GATEWAY & CHECKOUT METHODS CONFIGURATION                        */}
        {/* ========================================================================= */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 sm:p-8">
          <div className="flex items-center justify-between border-b border-gray-100 pb-4 mb-6">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-orange-100 text-[#ff5a1f] flex items-center justify-center">
                <CreditCard className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-gray-900">Payment Gateway & Checkout Methods</h3>
                <p className="text-xs text-gray-500">Enable/disable payment options and choose your active payment processor.</p>
              </div>
            </div>
            <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-gray-100 text-gray-700">
              <Server className="w-3.5 h-3.5 text-gray-500" />
              <span>Realtime Dynamic</span>
            </span>
          </div>

          {isPaymentLoading ? (
            <div className="py-12 flex flex-col items-center justify-center text-gray-400 gap-3">
              <Loader2 className="w-6 h-6 animate-spin text-[#ff5a1f]" />
              <span className="text-sm">Loading gateway settings...</span>
            </div>
          ) : (
            <form onSubmit={handleSavePaymentSettings} className="space-y-6">
              {paymentSuccessMsg && (
                <div className="bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded-xl text-sm font-semibold flex items-center gap-2">
                  <Check className="w-4 h-4 shrink-0 text-green-600" />
                  <span>{paymentSuccessMsg}</span>
                </div>
              )}

              {paymentErrorMsg && (
                <div className="bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded-xl text-sm font-semibold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
                  <span>{paymentErrorMsg}</span>
                </div>
              )}

              {/* Checkout Payment Methods Toggle */}
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-500 mb-3">
                  Enable / Disable Checkout Payment Methods
                </label>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Toggle: Pay Online */}
                  <div 
                    onClick={() => {
                      if (paymentSettings.enableOnline && !paymentSettings.enableDesk) return; // Prevent disabling both
                      setPaymentSettings(prev => ({ ...prev, enableOnline: !prev.enableOnline }));
                    }}
                    className={`p-4 rounded-xl border-2 cursor-pointer transition-all flex items-start justify-between select-none ${
                      paymentSettings.enableOnline 
                        ? "border-[#ff5a1f] bg-orange-50/20" 
                        : "border-gray-200 bg-gray-50/50 opacity-70"
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-gray-900 text-sm">Pay Online</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                          Recommended
                        </span>
                      </div>
                      <p className="text-xs text-gray-500 mt-1">
                        Allows customers to pay via UPI, NetBanking, and Cards online with slot locking.
                      </p>
                    </div>
                    <div className="pt-0.5 text-[#ff5a1f]">
                      {paymentSettings.enableOnline ? (
                        <ToggleRight className="w-7 h-7 text-[#ff5a1f]" />
                      ) : (
                        <ToggleLeft className="w-7 h-7 text-gray-300" />
                      )}
                    </div>
                  </div>

                  {/* Toggle: Pay at Desk */}
                  <div 
                    onClick={() => {
                      if (paymentSettings.enableDesk && !paymentSettings.enableOnline) return; // Prevent disabling both
                      setPaymentSettings(prev => ({ ...prev, enableDesk: !prev.enableDesk }));
                    }}
                    className={`p-4 rounded-xl border-2 cursor-pointer transition-all flex items-start justify-between select-none ${
                      paymentSettings.enableDesk 
                        ? "border-[#ff5a1f] bg-orange-50/20" 
                        : "border-gray-200 bg-gray-50/50 opacity-70"
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-gray-900 text-sm">Pay at Desk</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                          Front Desk
                        </span>
                      </div>
                      <p className="text-xs text-gray-500 mt-1">
                        Allows customers to reserve slots and pay in cash/card at the front desk counter.
                      </p>
                    </div>
                    <div className="pt-0.5 text-[#ff5a1f]">
                      {paymentSettings.enableDesk ? (
                        <ToggleRight className="w-7 h-7 text-[#ff5a1f]" />
                      ) : (
                        <ToggleLeft className="w-7 h-7 text-gray-300" />
                      )}
                    </div>
                  </div>
                </div>

                {/* Default payment method selection */}
                <div className="mt-4 p-3.5 bg-gray-50 rounded-xl border border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <span className="font-semibold text-gray-700">Default Selected Method for Customers:</span>
                  <div className="flex items-center gap-4">
                    <label className="flex items-center gap-2 cursor-pointer font-medium text-gray-800">
                      <input 
                        type="radio" 
                        name="defaultMethod"
                        checked={paymentSettings.defaultMethod === "online"}
                        onChange={() => setPaymentSettings(prev => ({ ...prev, defaultMethod: "online" }))}
                        disabled={!paymentSettings.enableOnline}
                        className="text-[#ff5a1f] focus:ring-[#ff5a1f]"
                      />
                      <span>Pay Online First</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer font-medium text-gray-800">
                      <input 
                        type="radio" 
                        name="defaultMethod"
                        checked={paymentSettings.defaultMethod === "desk"}
                        onChange={() => setPaymentSettings(prev => ({ ...prev, defaultMethod: "desk" }))}
                        disabled={!paymentSettings.enableDesk}
                        className="text-[#ff5a1f] focus:ring-[#ff5a1f]"
                      />
                      <span>Pay at Desk First</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Online Payment Gateway Status Card */}
              <div className="pt-4 border-t border-gray-100">
                <div className="bg-gradient-to-r from-orange-50/70 to-amber-50/40 border border-orange-200/80 rounded-2xl p-4.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-white border border-orange-200 text-[#ff5a1f] flex items-center justify-center shrink-0 shadow-sm">
                      <ShieldCheck className="w-5 h-5 text-[#ff5a1f]" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-gray-900 text-sm">ICICI Bank Direct Payment Gateway</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                          Live Integration Active
                        </span>
                      </div>
                      <p className="text-xs text-gray-500 mt-0.5">
                        Merchant: <span className="font-semibold text-gray-700">HAVOC HOBBY CENTER PRIVATE LIMITED</span> (MID: <span className="font-mono text-gray-700">100000000553470</span>). Secured with HMAC-SHA256 signature.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Submit Save Button */}
              <div className="flex items-center justify-end pt-2">
                <button
                  type="submit"
                  disabled={isPaymentSaving}
                  className="bg-[#ff5a1f] text-white px-7 py-2.5 rounded-xl font-bold hover:bg-[#e04812] transition-all flex items-center gap-2 shadow-sm disabled:opacity-60"
                >
                  {isPaymentSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  <span>{isPaymentSaving ? "Saving Settings..." : "Save Payment Settings"}</span>
                </button>
              </div>
            </form>
          )}
        </div>

        {/* ========================================================================= */}
        {/* 2. WHATSAPP DESK PAYMENT LINK CONFIGURATION                              */}
        {/* ========================================================================= */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 sm:p-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4 mb-6">
            <div className="flex items-center gap-3">
              <span className="p-2.5 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200">
                <Send className="w-5 h-5" />
              </span>
              <div>
                <h3 className="text-lg font-bold text-gray-900">Desk WhatsApp Payment Link</h3>
                <p className="text-xs text-gray-500">
                  Allow check-in desk staff to generate and dispatch secure online payment links directly to customers via WhatsApp.
                </p>
              </div>
            </div>

            {/* Enable/Disable Toggle */}
            <button
              type="button"
              onClick={() => setDeskPaySettings(prev => ({ ...prev, enabled: !prev.enabled }))}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-bold transition-all border ${
                deskPaySettings.enabled 
                  ? "bg-emerald-50 text-emerald-700 border-emerald-300" 
                  : "bg-gray-100 text-gray-500 border-gray-300"
              }`}
            >
              {deskPaySettings.enabled ? <ToggleRight className="w-4 h-4 text-emerald-600" /> : <ToggleLeft className="w-4 h-4 text-gray-400" />}
              <span>{deskPaySettings.enabled ? "Feature Enabled" : "Feature Disabled"}</span>
            </button>
          </div>

          {deskPaySuccessMsg && (
            <div className="mb-4 bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{deskPaySuccessMsg}</span>
            </div>
          )}

          {deskPayErrorMsg && (
            <div className="mb-4 bg-red-50 border border-red-200 text-red-700 px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{deskPayErrorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSaveDeskPaySettings} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1">
                  Brand Name (Variable &#123;&#123;2&#125;&#125;)
                </label>
                <input
                  type="text"
                  value={deskPaySettings.brandName}
                  onChange={(e) => setDeskPaySettings(prev => ({ ...prev, brandName: e.target.value }))}
                  placeholder="Havoc RC Fun Zone"
                  className="w-full border border-gray-300 rounded-xl px-3.5 py-2 text-xs font-medium text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]"
                />
                <p className="text-[11px] text-gray-400 mt-1">
                  Sent as the brand name in the WhatsApp message (e.g. <code>Havoc RC Fun Zone</code> or <code>Havoc Sim Podium</code>).
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1">
                  Interakt Template Name
                </label>
                <input
                  type="text"
                  value={deskPaySettings.templateName}
                  onChange={(e) => setDeskPaySettings(prev => ({ ...prev, templateName: e.target.value }))}
                  placeholder="havoc_payment_link"
                  className="w-full border border-gray-300 rounded-xl px-3.5 py-2 text-xs font-mono text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]"
                />
                <p className="text-[11px] text-gray-400 mt-1">
                  The approved template name in Interakt (e.g. <code>havoc_payment_link</code>).
                </p>
              </div>
            </div>

            <div className="p-3 bg-gray-50 border border-gray-200 rounded-xl text-[11px] text-gray-600 space-y-1">
              <span className="font-bold text-gray-800 block">Template Variables Mapping:</span>
              <div>&#123;&#123;1&#125;&#125; &rarr; Customer Name</div>
              <div>&#123;&#123;2&#125;&#125; &rarr; Brand Name ({deskPaySettings.brandName || "Havoc RC Fun Zone"})</div>
              <div>&#123;&#123;3&#125;&#125; &rarr; Amount Due (e.g. 2,950.00)</div>
              <div>&#123;&#123;4&#125;&#125; &rarr; Secure Payment Link URL</div>
            </div>

            <div className="flex items-center justify-end pt-1">
              <button
                type="submit"
                disabled={isDeskPaySaving}
                className="bg-emerald-600 text-white px-6 py-2 rounded-xl text-xs font-bold hover:bg-emerald-700 transition-all flex items-center gap-1.5 shadow-sm disabled:opacity-60"
              >
                {isDeskPaySaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                <span>{isDeskPaySaving ? "Saving..." : "Save Payment Link Settings"}</span>
              </button>
            </div>
          </form>
        </div>

        {/* ========================================================================= */}
        {/* 3. ADVANCE BOOKING NOTIFICATIONS CONFIGURATION                           */}
        {/* ========================================================================= */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 sm:p-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4 mb-6">
            <div className="flex items-center gap-3">
              <span className="p-2.5 rounded-xl bg-blue-50 text-blue-600 border border-blue-200">
                <BellRing className="w-5 h-5" />
              </span>
              <div>
                <h3 className="text-lg font-bold text-gray-900">Advance Booking Notifications</h3>
                <p className="text-xs text-gray-500">
                  Send advance reminder notifications with secure payment links to customers with prior bookings before their arrival.
                </p>
              </div>
            </div>

            {/* Enable/Disable Toggle */}
            <button
              type="button"
              onClick={() => setAdvanceNotifySettings(prev => ({ ...prev, enabled: !prev.enabled }))}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-bold transition-all border ${
                advanceNotifySettings.enabled 
                  ? "bg-blue-50 text-blue-700 border-blue-300" 
                  : "bg-gray-100 text-gray-500 border-gray-300"
              }`}
            >
              {advanceNotifySettings.enabled ? <ToggleRight className="w-4 h-4 text-blue-600" /> : <ToggleLeft className="w-4 h-4 text-gray-400" />}
              <span>{advanceNotifySettings.enabled ? "Notifications Enabled" : "Notifications Disabled"}</span>
            </button>
          </div>

          {advanceSuccessMsg && (
            <div className="mb-4 bg-blue-50 border border-blue-200 text-blue-800 px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2">
              <Check className="w-4 h-4 text-blue-600 shrink-0" />
              <span>{advanceSuccessMsg}</span>
            </div>
          )}

          {advanceErrorMsg && (
            <div className="mb-4 bg-red-50 border border-red-200 text-red-700 px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{advanceErrorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSaveAdvanceNotifySettings} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1">
                  Send Before (Hours)
                </label>
                <select
                  value={advanceNotifySettings.hoursBefore}
                  onChange={(e) => setAdvanceNotifySettings(prev => ({ ...prev, hoursBefore: Number(e.target.value) }))}
                  className="w-full border border-gray-300 rounded-xl px-3.5 py-2 text-xs font-semibold text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]"
                >
                  <option value={2}>2 Hours Before Slot</option>
                  <option value={4}>4 Hours Before Slot</option>
                  <option value={12}>12 Hours Before Slot</option>
                  <option value={24}>24 Hours (1 Day) Before</option>
                  <option value={48}>48 Hours (2 Days) Before</option>
                </select>
                <p className="text-[11px] text-gray-400 mt-1">
                  When advance payment reminders are dispatched.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1">
                  Brand Name (Variable &#123;&#123;2&#125;&#125;)
                </label>
                <input
                  type="text"
                  value={advanceNotifySettings.brandName}
                  onChange={(e) => setAdvanceNotifySettings(prev => ({ ...prev, brandName: e.target.value }))}
                  placeholder="Havoc RC Fun Zone"
                  className="w-full border border-gray-300 rounded-xl px-3.5 py-2 text-xs font-medium text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]"
                />
                <p className="text-[11px] text-gray-400 mt-1">
                  Brand name in WhatsApp text (e.g. <code>Havoc RC Fun Zone</code>).
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1">
                  Interakt Template Name
                </label>
                <input
                  type="text"
                  value={advanceNotifySettings.templateName}
                  onChange={(e) => setAdvanceNotifySettings(prev => ({ ...prev, templateName: e.target.value }))}
                  placeholder="havoc_advance_booking_reminder"
                  className="w-full border border-gray-300 rounded-xl px-3.5 py-2 text-xs font-mono text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]"
                />
                <p className="text-[11px] text-gray-400 mt-1">
                  Template slug in Interakt (e.g. <code>havoc_advance_booking_reminder</code>).
                </p>
              </div>
            </div>

            {/* Template Variables Helper Guide */}
            <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200/80 text-xs text-amber-900 space-y-1.5">
              <div className="font-bold flex items-center gap-1.5 text-amber-950">
                <span>💡 Approved Template Mapping: <code>havoc_advance_booking_reminder</code></span>
              </div>
              <p className="text-[11px] text-amber-800 leading-relaxed">
                Matches your Interakt template layout with friendly reminder text and pre-filled payment link:
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px] font-mono bg-white/80 p-2.5 rounded-lg border border-amber-200 text-amber-900">
                <div><code>&#123;&#123;1&#125;&#125;</code>: Guest Name</div>
                <div><code>&#123;&#123;2&#125;&#125;</code>: Brand Name</div>
                <div><code>&#123;&#123;3&#125;&#125;</code>: Order ID (#)</div>
                <div><code>&#123;&#123;4&#125;&#125;</code>: Experience</div>
                <div><code>&#123;&#123;5&#125;&#125;</code>: Date &amp; Time</div>
                <div><code>&#123;&#123;6&#125;&#125;</code>: Amount Due (₹)</div>
                <div><code>&#123;&#123;7&#125;&#125;</code>: Payment URL</div>
              </div>
              <p className="text-[10px] text-amber-700 italic">
                * Note: If switched to legacy <code>havoc_payment_link</code>, the system automatically uses 4 variables (Name, Brand, Amount, URL).
              </p>
            </div>

            {/* Test Customer Advance Reminder Dispatch */}
            <div className="pt-2 border-t border-gray-100">
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1">
                Test Reminder Notification (Send to Phone)
              </label>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input
                  type="text"
                  value={testAdvancePhone}
                  onChange={(e) => setTestAdvancePhone(e.target.value)}
                  placeholder="+91 9876543210"
                  className="flex-1 border border-gray-300 rounded-xl px-3.5 py-2 text-xs font-medium text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]"
                />
                <button
                  type="button"
                  onClick={handleTestAdvanceReminder}
                  disabled={isTestingAdvance || !testAdvancePhone.trim()}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-50 shrink-0"
                >
                  {isTestingAdvance ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  <span>{isTestingAdvance ? "Sending..." : "Send Test Reminder"}</span>
                </button>
              </div>

              {testAdvanceResult && (
                <div className={`mt-2 p-3 rounded-xl text-xs flex items-center justify-between gap-2 ${
                  testAdvanceResult.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'
                }`}>
                  <div className="flex items-center gap-2">
                    {testAdvanceResult.type === 'success' ? <Check className="w-4 h-4 text-emerald-600" /> : <AlertCircle className="w-4 h-4 text-red-600" />}
                    <span>{testAdvanceResult.message}</span>
                  </div>
                  {testAdvanceResult.waMeUrl && (
                    <a
                      href={testAdvanceResult.waMeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline font-bold text-emerald-900 shrink-0 ml-2"
                    >
                      Open in WhatsApp Web
                    </a>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end pt-1">
              <button
                type="submit"
                disabled={isAdvanceSaving}
                className="bg-blue-600 text-white px-6 py-2 rounded-xl text-xs font-bold hover:bg-blue-700 transition-all flex items-center gap-1.5 shadow-sm disabled:opacity-60"
              >
                {isAdvanceSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                <span>{isAdvanceSaving ? "Saving..." : "Save Notification Settings"}</span>
              </button>
            </div>
          </form>
        </div>

        {/* ========================================================================= */}
        {/* 4. ADMIN BOOKING ALERTS (WHATSAPP)                                        */}
        {/* ========================================================================= */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 sm:p-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4 mb-6">
            <div className="flex items-center gap-3">
              <span className="p-2.5 rounded-xl bg-purple-50 text-purple-600 border border-purple-200">
                <Smartphone className="w-5 h-5" />
              </span>
              <div>
                <h3 className="text-lg font-bold text-gray-900">Admin Booking Alerts (WhatsApp)</h3>
                <p className="text-xs text-gray-500">
                  Notify managers and desk staff via WhatsApp when a customer books or 30 minutes before their scheduled arrival.
                </p>
              </div>
            </div>

            {/* Master Enable/Disable Toggle */}
            <button
              type="button"
              onClick={() => setAdminAlertSettings(prev => ({ ...prev, enabled: !prev.enabled }))}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-bold transition-all border ${
                adminAlertSettings.enabled 
                  ? "bg-purple-50 text-purple-700 border-purple-300" 
                  : "bg-gray-100 text-gray-500 border-gray-300"
              }`}
            >
              {adminAlertSettings.enabled ? <ToggleRight className="w-4 h-4 text-purple-600" /> : <ToggleLeft className="w-4 h-4 text-gray-400" />}
              <span>{adminAlertSettings.enabled ? "Alerts Enabled" : "Alerts Disabled"}</span>
            </button>
          </div>

          {alertSuccessMsg && (
            <div className="mb-4 bg-purple-50 border border-purple-200 text-purple-800 px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2">
              <Check className="w-4 h-4 text-purple-600 shrink-0" />
              <span>{alertSuccessMsg}</span>
            </div>
          )}

          {alertErrorMsg && (
            <div className="mb-4 bg-red-50 border border-red-200 text-red-700 px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{alertErrorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSaveAdminAlertSettings} className="space-y-6">
            {/* Notification Triggers */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 bg-gray-50/80 border border-gray-200 rounded-xl">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={adminAlertSettings.upcomingAlertsEnabled}
                  onChange={(e) => setAdminAlertSettings(prev => ({ ...prev, upcomingAlertsEnabled: e.target.checked }))}
                  className="mt-1 h-4 w-4 rounded border-gray-300 text-purple-600 focus:ring-purple-500"
                />
                <div>
                  <span className="block text-xs font-bold text-gray-900">30-Min Prior Upcoming Reminders</span>
                  <span className="block text-[11px] text-gray-500">Alert admins before the customer&apos;s scheduled arrival time slot.</span>
                </div>
              </label>

              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={adminAlertSettings.instantAlertsEnabled}
                  onChange={(e) => setAdminAlertSettings(prev => ({ ...prev, instantAlertsEnabled: e.target.checked }))}
                  className="mt-1 h-4 w-4 rounded border-gray-300 text-purple-600 focus:ring-purple-500"
                />
                <div>
                  <span className="block text-xs font-bold text-gray-900">Instant Booking Alerts</span>
                  <span className="block text-[11px] text-gray-500">Alert admins immediately when an order is created or paid online.</span>
                </div>
              </label>

              <label className="flex items-start gap-3 cursor-pointer sm:col-span-2 pt-2 border-t border-gray-200">
                <input
                  type="checkbox"
                  checked={adminAlertSettings.consolidateSlotAlerts}
                  onChange={(e) => setAdminAlertSettings(prev => ({ ...prev, consolidateSlotAlerts: e.target.checked }))}
                  className="mt-1 h-4 w-4 rounded border-gray-300 text-purple-600 focus:ring-purple-500"
                />
                <div>
                  <span className="block text-xs font-bold text-purple-950 flex items-center gap-1.5">
                    <span>Consolidated Slot Summary (Recommended)</span>
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-purple-100 text-purple-800">Smart Digest</span>
                  </span>
                  <span className="block text-[11px] text-gray-600">
                    If multiple customers book the same upcoming time slot (e.g. 10 bookings for 5PM–6PM), send admins <strong>1 combined summary message</strong> with the full roster instead of 10 separate chimes.
                  </span>
                </div>
              </label>
            </div>

            {/* Timing, Brand & Template Settings */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1">
                  Reminder Lead Time
                </label>
                <div className="relative">
                  <select
                    value={adminAlertSettings.upcomingLeadMinutes}
                    onChange={(e) => setAdminAlertSettings(prev => ({ ...prev, upcomingLeadMinutes: Number(e.target.value) }))}
                    className="w-full border border-gray-300 rounded-xl px-3.5 py-2 text-xs font-semibold text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                  >
                    <option value={15}>15 Minutes Before Slot</option>
                    <option value={30}>30 Minutes Before Slot (Recommended)</option>
                    <option value={45}>45 Minutes Before Slot</option>
                    <option value={60}>60 Minutes (1 Hour) Before Slot</option>
                  </select>
                </div>
                <p className="text-[11px] text-gray-400 mt-1">
                  When the WhatsApp alert is triggered prior to the slot start.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1">
                  Brand Name (Variable &#123;&#123;1&#125;&#125;)
                </label>
                <input
                  type="text"
                  value={adminAlertSettings.brandName}
                  onChange={(e) => setAdminAlertSettings(prev => ({ ...prev, brandName: e.target.value }))}
                  placeholder="Havoc RC Fun Zone"
                  className="w-full border border-gray-300 rounded-xl px-3.5 py-2 text-xs font-medium text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
                <p className="text-[11px] text-gray-400 mt-1">
                  Sent as brand name in the universal template (e.g. <code>Havoc RC Fun Zone</code> or <code>Havoc Sim Podium</code>).
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1">
                  Single Booking Template (7 Vars)
                </label>
                <input
                  type="text"
                  value={adminAlertSettings.upcomingTemplateName}
                  onChange={(e) => setAdminAlertSettings(prev => ({ ...prev, upcomingTemplateName: e.target.value }))}
                  placeholder="havoc_admin_booking_reminder"
                  className="w-full border border-gray-300 rounded-xl px-3.5 py-2 text-xs font-mono text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
                <p className="text-[11px] text-gray-400 mt-1">
                  Used for single guest reminders (<code>havoc_admin_booking_reminder</code>).
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1">
                  Slot Summary Template (5 Vars)
                </label>
                <input
                  type="text"
                  value={adminAlertSettings.slotSummaryTemplateName}
                  onChange={(e) => setAdminAlertSettings(prev => ({ ...prev, slotSummaryTemplateName: e.target.value }))}
                  placeholder="havoc_admin_booking_reminder"
                  className="w-full border border-gray-300 rounded-xl px-3.5 py-2 text-xs font-mono text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
                <p className="text-[11px] text-gray-400 mt-1">
                  Clean 5-var template for upcoming alerts (<code>havoc_admin_booking_reminder</code>).
                </p>
              </div>
            </div>

            {/* Slot Summary Template Variables Helper Guide */}
            <div className="p-3.5 rounded-xl bg-purple-50/70 border border-purple-200/80 text-xs text-purple-900 space-y-1.5">
              <div className="font-bold flex items-center gap-1.5 text-purple-950">
                <span>💡 Clean 5-Variable Template Layout: <code>havoc_admin_booking_reminder</code></span>
              </div>
              <p className="text-[11px] text-purple-800 leading-relaxed">
                Matches the 5-variable slot summary message. Tap link opens real-time mobile roster for floor staff:
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[10px] font-mono bg-white/80 p-2.5 rounded-lg border border-purple-200 text-purple-900">
                <div><code>&#123;&#123;1&#125;&#125;</code>: Brand Name</div>
                <div><code>&#123;&#123;2&#125;&#125;</code>: Scheduled Slot</div>
                <div><code>&#123;&#123;3&#125;&#125;</code>: Total Bookings</div>
                <div><code>&#123;&#123;4&#125;&#125;</code>: Payment Status</div>
                <div><code>&#123;&#123;5&#125;&#125;</code>: View Bookings Link</div>
              </div>
            </div>

            {/* Admin Phone Numbers Section */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1.5">
                Admin Phone Numbers (To Receive WhatsApp Alerts)
              </label>

              {/* Add number input bar */}
              <div className="flex gap-2 mb-3">
                <div className="relative flex-1">
                  <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                    <Phone className="w-3.5 h-3.5" />
                  </span>
                  <input
                    type="text"
                    value={newPhoneNumber}
                    onChange={(e) => setNewPhoneNumber(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddPhoneNumber();
                      }
                    }}
                    placeholder="e.g. +91 9876543210"
                    className="w-full border border-gray-300 rounded-xl pl-9 pr-3.5 py-2 text-xs font-medium text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddPhoneNumber}
                  className="bg-purple-600 text-white px-4 py-2 rounded-xl text-xs font-bold hover:bg-purple-700 transition-all flex items-center gap-1.5 shadow-sm shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Number</span>
                </button>
              </div>

              {/* Configured numbers chips */}
              {adminAlertSettings.phoneNumbers.length > 0 ? (
                <div className="flex flex-wrap gap-2 p-3 bg-gray-50 border border-gray-200 rounded-xl">
                  {adminAlertSettings.phoneNumbers.map((phone, idx) => (
                    <div
                      key={idx}
                      className="inline-flex items-center gap-2 bg-white border border-purple-200 text-purple-900 px-3 py-1.5 rounded-lg text-xs font-semibold shadow-2xs"
                    >
                      <Phone className="w-3 h-3 text-purple-600" />
                      <span>{phone}</span>
                      <button
                        type="button"
                        onClick={() => handleRemovePhoneNumber(idx)}
                        className="text-gray-400 hover:text-red-500 p-0.5 rounded transition-colors"
                        title="Remove number"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-4 bg-gray-50 border border-dashed border-gray-200 rounded-xl text-center text-xs text-gray-500">
                  No admin phone numbers configured yet. Type a number above with country code (e.g. <code>+91 9876543210</code>) and tap <strong>Add Number</strong>.
                </div>
              )}

              <p className="text-[11px] text-gray-400 mt-2">
                Tip: Enter the complete phone number with country code (e.g. <code>+91</code> for India). Multiple numbers will all receive alerts simultaneously.
              </p>
            </div>

            {/* Test Alert Dispatch & Live Cron Runner */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Test Alert Box */}
              <div className="p-4 bg-purple-50/60 border border-purple-100 rounded-xl">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-purple-900">
                    <Smartphone className="w-4 h-4 text-purple-600" />
                    <span>Test WhatsApp Alert</span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        name="testMode"
                        value="slot_summary"
                        checked={testAlertMode === "slot_summary"}
                        onChange={() => setTestAlertMode("slot_summary")}
                        className="text-purple-600 focus:ring-purple-500 h-3 w-3"
                      />
                      <span className="font-semibold text-purple-900">Consolidated Slot</span>
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        name="testMode"
                        value="upcoming"
                        checked={testAlertMode === "upcoming"}
                        onChange={() => setTestAlertMode("upcoming")}
                        className="text-purple-600 focus:ring-purple-500 h-3 w-3"
                      />
                      <span className="font-semibold text-purple-900">Single Booking</span>
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        name="testMode"
                        value="instant"
                        checked={testAlertMode === "instant"}
                        onChange={() => setTestAlertMode("instant")}
                        className="text-purple-600 focus:ring-purple-500 h-3 w-3"
                      />
                      <span className="font-semibold text-purple-900">Instant</span>
                    </label>
                  </div>
                </div>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={testAlertPhone}
                    onChange={(e) => setTestAlertPhone(e.target.value)}
                    placeholder={adminAlertSettings.phoneNumbers[0] || "+91 9876543210"}
                    className="flex-1 border border-purple-200 rounded-xl px-3 py-1.5 text-xs text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                  <button
                    type="button"
                    onClick={handleSendTestAlert}
                    disabled={isTestAlertSending}
                    className="bg-white border border-purple-300 text-purple-800 hover:bg-purple-100/60 px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 disabled:opacity-60 shadow-2xs shrink-0"
                  >
                    {isTestAlertSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5 text-purple-600" />}
                    <span>{isTestAlertSending ? "Sending..." : "Send Test"}</span>
                  </button>
                </div>

                {testAlertFeedback && (
                  <div className={`mt-2.5 p-2 rounded-lg text-[11px] font-medium flex items-center gap-1.5 ${testAlertFeedback.success ? "bg-emerald-100/80 text-emerald-800" : "bg-red-100/80 text-red-800"}`}>
                    {testAlertFeedback.success ? <Check className="w-3.5 h-3.5 shrink-0 text-emerald-600" /> : <AlertCircle className="w-3.5 h-3.5 shrink-0 text-red-600" />}
                    <span>{testAlertFeedback.message}</span>
                  </div>
                )}
              </div>

              {/* Manual Check & Endpoint Box */}
              <div className="p-4 bg-purple-50/60 border border-purple-100 rounded-xl flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2 text-xs font-bold text-purple-900">
                      <Clock className="w-4 h-4 text-purple-600" />
                      <span>Upcoming Alerts Poller</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleTriggerManualUpcomingCheck}
                      disabled={isManualChecking}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-purple-200 text-purple-800 hover:bg-purple-100/60 text-[11px] font-bold shadow-2xs transition-all disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3 h-3 text-purple-600 ${isManualChecking ? "animate-spin" : ""}`} />
                      <span>{isManualChecking ? "Checking..." : "Run Check Now"}</span>
                    </button>
                  </div>
                  <p className="text-[11px] text-purple-800/80">
                    Cron Endpoint: <code className="bg-white/80 px-1 py-0.5 rounded text-[10px] text-purple-900 border border-purple-200">GET /api/cron/admin-upcoming-alerts</code>
                  </p>
                </div>

                {manualCheckFeedback && (
                  <div className={`mt-2 p-2 rounded-lg text-[11px] font-medium flex items-center gap-1.5 ${manualCheckFeedback.success ? "bg-emerald-100/80 text-emerald-800" : "bg-red-100/80 text-red-800"}`}>
                    {manualCheckFeedback.success ? <Check className="w-3.5 h-3.5 shrink-0 text-emerald-600" /> : <AlertCircle className="w-3.5 h-3.5 shrink-0 text-red-600" />}
                    <span>{manualCheckFeedback.message}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end pt-1">
              <button
                type="submit"
                disabled={isAlertSaving}
                className="bg-purple-600 text-white px-6 py-2 rounded-xl text-xs font-bold hover:bg-purple-700 transition-all flex items-center gap-1.5 shadow-sm disabled:opacity-60"
              >
                {isAlertSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                <span>{isAlertSaving ? "Saving..." : "Save Admin Alert Settings"}</span>
              </button>
            </div>
          </form>
        </div>

        {/* ========================================================================= */}
        {/* 3a. TEST ADMIN BOOKING ALERT EMAIL                                       */}
        {/* ========================================================================= */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 sm:p-8">
          <div className="flex items-center gap-3 border-b border-gray-100 pb-3 mb-4">
            <Send className="w-5 h-5 text-[#ff5a1f]" />
            <div>
              <h3 className="text-lg font-bold text-gray-900">Send Test Booking Email</h3>
              <p className="text-xs text-gray-500">
                Preview the formatted admin booking alert email (with sample VIP Participant, Sim Perks, and badges).
              </p>
            </div>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setIsSendingTestEmail(true);
              setTestEmailFeedback(null);
              try {
                const res = await sendTestAdminEmailAction(testEmailAddress.trim());
                if (res.success) {
                  setTestEmailFeedback({
                    success: true,
                    message: `Test booking email sent to ${testEmailAddress.trim() || "default admin email"}!`,
                  });
                } else {
                  setTestEmailFeedback({
                    success: false,
                    message: res.error || "Failed to send test email.",
                  });
                }
              } catch (err: any) {
                setTestEmailFeedback({
                  success: false,
                  message: err?.message || "Failed to send test email.",
                });
              } finally {
                setIsSendingTestEmail(false);
              }
            }}
            className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center"
          >
            <input
              type="email"
              value={testEmailAddress}
              onChange={(e) => setTestEmailAddress(e.target.value)}
              placeholder="Enter email address (leave blank for default admin email)"
              className="flex-1 px-4 py-2.5 text-sm border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]/30 focus:border-[#ff5a1f]"
            />
            <button
              type="submit"
              disabled={isSendingTestEmail}
              className="px-5 py-2.5 rounded-xl bg-[#ff5a1f] hover:bg-orange-600 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-all disabled:opacity-60 whitespace-nowrap cursor-pointer"
            >
              {isSendingTestEmail ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Sending...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>Send Test Email</span>
                </>
              )}
            </button>
          </form>

          {testEmailFeedback && (
            <div
              className={`mt-3 p-3 rounded-xl text-xs font-bold border ${
                testEmailFeedback.success
                  ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                  : "bg-red-50 text-red-700 border-red-200"
              }`}
            >
              {testEmailFeedback.message}
            </div>
          )}
        </div>

        {/* ========================================================================= */}
        {/* 3a-2. TEST WHATSAPP TEMPLATES                                             */}
        {/* ========================================================================= */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 sm:p-8">
          <div className="flex items-center gap-3 border-b border-gray-100 pb-3 mb-4">
            <MessageSquare className="w-5 h-5 text-emerald-600" />
            <div>
              <h3 className="text-lg font-bold text-gray-900">Send Test WhatsApp Messages</h3>
              <p className="text-xs text-gray-500">
                Enter a 10-digit WhatsApp number to test any active Interakt template individually or all at once.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center mb-4">
            <input
              type="tel"
              inputMode="numeric"
              value={testWaPhone}
              onChange={(e) => setTestWaPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
              placeholder="10-digit WhatsApp number (e.g. 9876543210)"
              className="flex-1 px-4 py-2.5 text-sm font-mono border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:border-emerald-500"
            />
            <button
              type="button"
              disabled={sendingWaKey !== null || testWaPhone.length < 10}
              onClick={async () => {
                const keys: TestWhatsAppTemplateKey[] = [
                  "booking_confirmation",
                  "payment_link",
                  "advance_reminder",
                  "admin_upcoming_reminder",
                  "otp",
                ];
                setSendingWaKey("all");
                setTestWaResults([]);
                const results: Array<{ key: string; label: string; success: boolean; error?: string }> = [];
                for (const key of keys) {
                  const res = await sendTestWhatsAppTemplateAction(testWaPhone, key);
                  results.push({ key, label: res.label, success: res.success, error: res.error });
                  setTestWaResults([...results]);
                }
                setSendingWaKey(null);
              }}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-all disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {sendingWaKey === "all" ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Sending All...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>Send All (5)</span>
                </>
              )}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {([
              { key: "booking_confirmation", label: "Booking Confirmation", desc: "havoc_booking_confirmation" },
              { key: "payment_link", label: "Payment Link", desc: "havoc_payment_link" },
              { key: "advance_reminder", label: "Advance Reminder", desc: "havoc_advance_booking_reminder" },
              { key: "admin_upcoming_reminder", label: "Admin 30m Alert", desc: "havoc_admin_booking_reminder" },
              { key: "otp", label: "OTP Message", desc: "desk_checkin_otp" },
            ] as { key: TestWhatsAppTemplateKey; label: string; desc: string }[]).map((tpl) => (
              <button
                key={tpl.key}
                type="button"
                disabled={sendingWaKey !== null || testWaPhone.length < 10}
                onClick={async () => {
                  setSendingWaKey(tpl.key);
                  const res = await sendTestWhatsAppTemplateAction(testWaPhone, tpl.key);
                  setTestWaResults((prev) => [
                    { key: tpl.key, label: res.label, success: res.success, error: res.error },
                    ...prev.filter((r) => r.key !== tpl.key),
                  ]);
                  setSendingWaKey(null);
                }}
                className="p-3 rounded-xl border border-gray-200 bg-gray-50/70 hover:bg-emerald-50 hover:border-emerald-300 text-left transition-all disabled:opacity-50 cursor-pointer flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-gray-900 truncate">{tpl.label}</div>
                  <div className="text-[10px] font-mono text-gray-500 truncate">{tpl.desc}</div>
                </div>
                {sendingWaKey === tpl.key ? (
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-600 shrink-0" />
                ) : (
                  <Send className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                )}
              </button>
            ))}
          </div>

          {testWaResults.length > 0 && (
            <div className="mt-4 space-y-1.5">
              {testWaResults.map((r) => (
                <div
                  key={r.key}
                  className={`px-3 py-2 rounded-xl text-xs font-bold border flex items-center justify-between gap-2 ${
                    r.success
                      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                      : "bg-red-50 text-red-700 border-red-200"
                  }`}
                >
                  <span>{r.label}</span>
                  <span className="font-mono text-[11px]">{r.success ? "Sent ✓" : (r.error || "Failed")}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ========================================================================= */}
        {/* 3b. FORGOT PASSWORD OTP RECIPIENTS (2 PHONES & 2 EMAILS)                  */}
        {/* ========================================================================= */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 sm:p-8">
          <div className="flex items-center gap-3 border-b border-gray-100 pb-3 mb-4">
            <KeyRound className="w-5 h-5 text-[#ff5a1f]" />
            <div>
              <h3 className="text-lg font-bold text-gray-900">Forgot Password OTP Recipients</h3>
              <p className="text-xs text-gray-500">
                When an admin clicks &ldquo;Forgot Password?&rdquo; on the login page, the 6-digit OTP is sent to these 2 WhatsApp numbers and 2 email IDs.
              </p>
            </div>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setIsSavingRecovery(true);
              setRecoveryFeedback(null);
              const res = await saveRecoveryContactsAction({
                phone1: recoveryPhone1,
                phone2: recoveryPhone2,
                email1: recoveryEmail1,
                email2: recoveryEmail2,
              });
              setIsSavingRecovery(false);
              if (res.success) {
                setRecoveryFeedback({ success: true, message: "Recovery phones and emails saved!" });
              } else {
                setRecoveryFeedback({ success: false, message: res.error || "Failed to save." });
              }
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1">
                  Phone Number 1 (WhatsApp)
                </label>
                <input
                  type="tel"
                  value={recoveryPhone1}
                  onChange={(e) => setRecoveryPhone1(e.target.value)}
                  placeholder="e.g. 9876543210"
                  className="w-full border border-gray-300 rounded-xl px-4 py-2.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1">
                  Phone Number 2 (WhatsApp)
                </label>
                <input
                  type="tel"
                  value={recoveryPhone2}
                  onChange={(e) => setRecoveryPhone2(e.target.value)}
                  placeholder="e.g. 9876543211"
                  className="w-full border border-gray-300 rounded-xl px-4 py-2.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1">
                  Email ID 1
                </label>
                <input
                  type="email"
                  value={recoveryEmail1}
                  onChange={(e) => setRecoveryEmail1(e.target.value)}
                  placeholder="e.g. owner1@gmail.com"
                  className="w-full border border-gray-300 rounded-xl px-4 py-2.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1">
                  Email ID 2
                </label>
                <input
                  type="email"
                  value={recoveryEmail2}
                  onChange={(e) => setRecoveryEmail2(e.target.value)}
                  placeholder="e.g. owner2@gmail.com"
                  className="w-full border border-gray-300 rounded-xl px-4 py-2.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]"
                />
              </div>
            </div>

            {recoveryFeedback && (
              <div className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${recoveryFeedback.success ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-red-50 text-red-700 border border-red-200"}`}>
                {recoveryFeedback.success ? <Check className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                <span>{recoveryFeedback.message}</span>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isSavingRecovery}
                className="bg-[#ff5a1f] text-white px-6 py-2.5 rounded-xl text-xs font-bold hover:bg-[#e04812] transition-colors flex items-center gap-1.5 disabled:opacity-60"
              >
                {isSavingRecovery ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                <span>{isSavingRecovery ? "Saving..." : "Save OTP Recipients"}</span>
              </button>
            </div>
          </form>
        </div>

        {/* ========================================================================= */}
        {/* 4. BUSINESS INFORMATION                                                   */}
        {/* ========================================================================= */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 sm:p-8">
          <div className="flex items-center gap-3 border-b border-gray-100 pb-3 mb-4">
            <Building2 className="w-5 h-5 text-[#ff5a1f]" />
            <h3 className="text-lg font-bold text-gray-900">Business Information</h3>
          </div>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Company Name</label>
              <input type="text" defaultValue="Havoc RC Funzone & Miniature World" className="w-full border border-gray-300 rounded-xl px-4 py-2.5 text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]" />
            </div>
            <button className="bg-[#ff5a1f] text-white px-6 py-2.5 rounded-xl font-bold hover:bg-[#e04812] transition-colors mt-2">
              Save Business Details
            </button>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* 3. TICKET GUIDELINES & RULES SHORTCUT                                     */}
        {/* ========================================================================= */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 sm:p-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="p-3 rounded-2xl bg-orange-50 text-[#ff5a1f] border border-orange-200">
                <FileText className="w-6 h-6" />
              </span>
              <div>
                <h3 className="text-lg font-bold text-gray-900">Important Guidelines &amp; Rules</h3>
                <p className="text-xs text-gray-500">
                  Edit the public Important Guidelines, pass prices, companion rules, and age limits displayed on <code className="bg-gray-100 px-1 py-0.5 rounded text-gray-700">/tickets</code>.
                </p>
              </div>
            </div>
            <Link
              href="/admin/tickets"
              className="px-4 py-2.5 bg-orange-50 hover:bg-orange-100 text-orange-800 border border-orange-200 rounded-xl text-xs font-bold flex items-center gap-2 self-start sm:self-auto transition-colors cursor-pointer shadow-2xs"
            >
              <span>Open Guidelines Editor</span>
              <ExternalLink className="w-3.5 h-3.5 text-[#ff5a1f]" />
            </Link>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* 4. SECURITY / PASSWORD MANAGEMENT                                         */}
        {/* ========================================================================= */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6 sm:p-8">
          <div className="flex items-center gap-2 mb-2">
            <KeyRound className="w-5 h-5 text-[#ff5a1f]" />
            <h3 className="text-lg font-bold text-gray-900">Change Admin Password</h3>
          </div>
          <p className="text-sm text-gray-500 mb-6 border-b border-gray-100 pb-3">
            All passwords are protected with salted bcrypt hashing in the database.
          </p>

          {passwordState.error && (
            <div className="mb-5 bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded-xl text-sm font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{passwordState.error}</span>
            </div>
          )}

          {passwordState.success && (
            <div className="mb-5 bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded-xl text-sm font-semibold flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0 text-green-600" />
              <span>{passwordState.success}</span>
            </div>
          )}

          <form onSubmit={handleChangePassword} className="space-y-4 max-w-lg">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1">Current Password</label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full border border-gray-300 rounded-xl px-4 py-2.5 text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1">New Password (Min. 8 characters)</label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full border border-gray-300 rounded-xl px-4 py-2.5 text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1">Confirm New Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full border border-gray-300 rounded-xl px-4 py-2.5 text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]"
              />
            </div>

            <button
              type="submit"
              disabled={passwordState.isLoading}
              className="bg-[#0d1b2a] text-white px-6 py-2.5 rounded-xl font-bold hover:bg-gray-800 transition-colors mt-2 disabled:opacity-60"
            >
              {passwordState.isLoading ? "Updating Password..." : "Update Password"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

"use client";

import { useState } from "react";
import { loginAction, requestPasswordResetOtpAction, verifyAndResetPasswordAction } from "./actions";
import { ArrowRight, Lock, ShieldCheck, Eye, EyeOff, User, KeyRound, CheckCircle2 } from "lucide-react";
import Link from "next/link";

export default function LoginPage() {
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // Forgot Password State
  const [mode, setMode] = useState<"login" | "forgot_request" | "forgot_verify">("login");
  const [resetUsername, setResetUsername] = useState("admin");
  const [resetOtp, setResetOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [sentDestinations, setSentDestinations] = useState<{ phones: string[]; emails: string[] } | null>(null);

  async function handleRequestOtp(e: React.FormEvent) {
    e.preventDefault();
    setIsLoading(true);
    setError(null);
    setSuccessMsg(null);
    const res = await requestPasswordResetOtpAction(resetUsername);
    setIsLoading(false);
    if (!res.success) {
      setError(res.error || "Failed to send OTP.");
      return;
    }
    setSentDestinations({
      phones: res.sentToPhones || [],
      emails: res.sentToEmails || [],
    });
    setMode("forgot_verify");
  }

  async function handleVerifyReset(e: React.FormEvent) {
    e.preventDefault();
    setIsLoading(true);
    setError(null);
    const res = await verifyAndResetPasswordAction({
      username: resetUsername,
      otp: resetOtp,
      newPassword,
      confirmPassword,
    });
    setIsLoading(false);
    if (!res.success) {
      setError(res.error || "Failed to reset password.");
      return;
    }
    setSuccessMsg("Password reset successfully! You can now sign in with your new password.");
    setMode("login");
    setResetOtp("");
    setNewPassword("");
    setConfirmPassword("");
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    const formData = new FormData(e.currentTarget);
    try {
      const result = await loginAction(formData);
      if (result?.error) {
        setError(result.error);
        setIsLoading(false);
      }
    } catch (err: any) {
      // Next.js redirect throws a digest error during redirect, which is normal
      if (err?.message?.includes("NEXT_REDIRECT")) {
        return;
      }
      setIsLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#0d1b2a] flex flex-col justify-center items-center py-12 px-4 sm:px-6 lg:px-8 relative overflow-hidden">
      {/* Background radial glow */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-[#ff5a1f]/10 rounded-full blur-[140px] pointer-events-none" />

      <div className="sm:mx-auto sm:w-full sm:max-w-md relative z-10">
        <Link href="/" className="flex justify-center mb-6 transition-transform hover:scale-105 duration-200">
          <img src="/logo_dark.png" alt="Havoc RC Fun Zone" className="h-20 w-auto object-contain" />
        </Link>
        <div className="flex items-center justify-center gap-2 mb-2">
          <ShieldCheck className="w-5 h-5 text-[#ff5a1f]" />
          <span className="text-xs font-black tracking-widest uppercase text-[#ff5a1f]">Secure Portal</span>
        </div>
        <h2 className="text-center text-3xl font-heading font-black text-white tracking-tight">
          Admin Dashboard Login
        </h2>
        <p className="mt-2 text-center text-sm text-gray-400">
          Authorized personnel only. Passwords are securely hashed.
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md relative z-10">
        <div className="bg-white py-9 px-6 sm:px-10 shadow-2xl rounded-3xl border border-gray-100 relative overflow-hidden">
          {/* Top accent bar */}
          <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-[#ff5a1f] to-[#ff7e4f]" />

          {mode === "login" ? (
            <form key="login-form" onSubmit={handleSubmit} className="space-y-5">
              {successMsg && (
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-3 rounded-xl text-sm font-semibold flex items-center gap-2 animate-in fade-in">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}
              {error && (
                <div className="bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded-xl text-sm font-semibold flex items-center gap-2 animate-in fade-in">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-600 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1.5">
                  Username
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                    <User className="w-4 h-4" />
                  </div>
                  <input
                    name="username"
                    type="text"
                    required
                    autoComplete="username"
                    className="block w-full pl-10 pr-4 py-3 border border-gray-200 rounded-xl placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]/20 focus:border-[#ff5a1f] sm:text-sm font-medium text-gray-900 bg-gray-50/50 transition-all"
                    placeholder="admin"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-700">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setSuccessMsg(null);
                      setMode("forgot_request");
                    }}
                    className="text-xs font-bold text-[#ff5a1f] hover:text-[#e04812] transition-colors cursor-pointer"
                  >
                    Forgot Password?
                  </button>
                </div>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                    <Lock className="w-4 h-4" />
                  </div>
                  <input
                    name="password"
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    className="block w-full pl-10 pr-11 py-3 border border-gray-200 rounded-xl placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]/20 focus:border-[#ff5a1f] sm:text-sm font-medium text-gray-900 bg-gray-50/50 transition-all"
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-gray-400 hover:text-gray-600 focus:outline-none transition-colors"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full flex justify-center items-center gap-2 py-3.5 px-4 border border-transparent rounded-xl shadow-md text-sm font-bold text-white bg-[#ff5a1f] hover:bg-[#e04812] focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#ff5a1f] transition-all disabled:opacity-60 disabled:cursor-not-allowed group"
                >
                  {isLoading ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Verifying Credentials...</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-4 h-4" />
                      <span>Sign In to Admin</span>
                      <ArrowRight className="w-4 h-4 ml-0.5 group-hover:translate-x-1 transition-transform" />
                    </>
                  )}
                </button>
              </div>
            </form>
          ) : mode === "forgot_request" ? (
            <form key="forgot-request-form" onSubmit={handleRequestOtp} className="space-y-5">
              <div className="text-center space-y-1">
                <h3 className="text-lg font-bold text-gray-900">Reset Admin Password</h3>
                <p className="text-xs text-gray-500">
                  A 6-digit OTP will be sent to your registered recovery contacts.
                </p>
              </div>

              {error && (
                <div className="bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded-xl text-sm font-semibold flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-600 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1.5">
                  Username
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                    <User className="w-4 h-4" />
                  </div>
                  <input
                    type="text"
                    required
                    value={resetUsername}
                    onChange={(e) => setResetUsername(e.target.value)}
                    className="block w-full pl-10 pr-4 py-3 border border-gray-200 rounded-xl placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]/20 focus:border-[#ff5a1f] sm:text-sm font-medium text-gray-900 bg-gray-50/50"
                    placeholder="admin"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full flex justify-center items-center gap-2 py-3.5 px-4 rounded-xl shadow-md text-sm font-bold text-white bg-[#ff5a1f] hover:bg-[#e04812] transition-all disabled:opacity-60"
              >
                <KeyRound className="w-4 h-4" />
                <span>{isLoading ? "Sending OTP..." : "Send OTP"}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode("login");
                }}
                className="w-full text-center text-xs font-bold text-gray-500 hover:text-gray-800 cursor-pointer"
              >
                ← Back to Sign In
              </button>
            </form>
          ) : (
            <form key="forgot-verify-form" autoComplete="off" onSubmit={handleVerifyReset} className="space-y-4">
              <div className="text-center space-y-1">
                <h3 className="text-lg font-bold text-gray-900">Enter OTP &amp; New Password</h3>
                {sentDestinations && (
                  <p className="text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-1.5">
                    OTP sent to{" "}
                    {[...sentDestinations.phones, ...sentDestinations.emails].join(", ")}
                  </p>
                )}
              </div>

              {error && (
                <div className="bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded-xl text-sm font-semibold flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-600 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1">
                  6-Digit OTP
                </label>
                <input
                  type="text"
                  name="otp_code"
                  autoComplete="one-time-code"
                  required
                  maxLength={6}
                  value={resetOtp}
                  onChange={(e) => setResetOtp(e.target.value)}
                  className="block w-full px-4 py-2.5 border border-gray-200 rounded-xl text-center font-mono text-lg tracking-widest font-bold text-gray-900 bg-gray-50/50 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]/20 focus:border-[#ff5a1f]"
                  placeholder="123456"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1">
                  New Password
                </label>
                <input
                  type="password"
                  name="new_password"
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="block w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-900 bg-gray-50/50 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]/20 focus:border-[#ff5a1f]"
                  placeholder="Min 6 characters"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1">
                  Confirm New Password
                </label>
                <input
                  type="password"
                  name="confirm_new_password"
                  autoComplete="new-password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="block w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-900 bg-gray-50/50 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]/20 focus:border-[#ff5a1f]"
                  placeholder="Re-enter new password"
                />
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-3 px-4 rounded-xl shadow-md text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 transition-all disabled:opacity-60"
              >
                {isLoading ? "Resetting..." : "Verify OTP & Reset Password"}
              </button>

              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode("forgot_request");
                }}
                className="w-full text-center text-xs font-bold text-gray-500 hover:text-gray-800 cursor-pointer"
              >
                ← Resend OTP
              </button>
            </form>
          )}

          <div className="mt-6 pt-5 border-t border-gray-100 flex items-center justify-between text-xs text-gray-500">
            <Link href="/" className="hover:text-[#ff5a1f] transition-colors font-medium">
              ← Return to website
            </Link>
            <span className="flex items-center gap-1 text-gray-400">
              <ShieldCheck className="w-3.5 h-3.5 text-green-600" />
              SQL Injection Protected
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { getAdminUserByUsername, getAdminUserById, initDB, updateAdminPassword, getSiteSetting, setSiteSetting } from "@/lib/db";
import { signToken, verifyToken, AUTH_COOKIE_NAME } from "@/lib/auth";
import { sendOtpEmail } from "@/lib/email";
import { sendOtpWhatsApp } from "@/lib/whatsapp";

// Ensure DB is initialized
initDB();

// Simple in-memory rate limiting to defend against brute-force attacks
const loginAttempts: Map<string, { count: number; lockedUntil: number }> = new Map();

function checkRateLimit(key: string): { allowed: boolean; waitSeconds?: number } {
  const now = Date.now();
  const attempt = loginAttempts.get(key);

  if (!attempt) return { allowed: true };

  if (attempt.lockedUntil > now) {
    const waitSeconds = Math.ceil((attempt.lockedUntil - now) / 1000);
    return { allowed: false, waitSeconds };
  }

  // Reset window if lock has passed
  if (attempt.lockedUntil > 0 && attempt.lockedUntil <= now) {
    loginAttempts.delete(key);
    return { allowed: true };
  }

  return { allowed: true };
}

function recordFailedAttempt(key: string) {
  const now = Date.now();
  const attempt = loginAttempts.get(key) || { count: 0, lockedUntil: 0 };
  attempt.count += 1;

  // After 5 consecutive failed attempts, lock for 5 minutes (300,000ms)
  if (attempt.count >= 5) {
    attempt.lockedUntil = now + 5 * 60 * 1000;
  }

  loginAttempts.set(key, attempt);
}

function resetAttempts(key: string) {
  loginAttempts.delete(key);
}

export async function loginAction(formData: FormData) {
  const username = formData.get("username");
  const password = formData.get("password");

  // Strict input validation
  if (!username || typeof username !== "string" || !password || typeof password !== "string") {
    return { error: "Username and password are required" };
  }

  const cleanUsername = username.trim();
  const cleanPassword = password;

  if (cleanUsername.length === 0 || cleanUsername.length > 50) {
    return { error: "Invalid username format" };
  }

  if (cleanPassword.length === 0 || cleanPassword.length > 100) {
    return { error: "Invalid password format" };
  }

  // Rate limiting check
  const rateLimitKey = cleanUsername.toLowerCase();
  const rateCheck = checkRateLimit(rateLimitKey);
  if (!rateCheck.allowed) {
    return { 
      error: `Too many failed attempts. Account temporarily locked for security. Please try again in ${rateCheck.waitSeconds}s.` 
    };
  }

  // Parameterized database lookup (protects against SQL Injection)
  const admin = getAdminUserByUsername(cleanUsername);

  if (!admin) {
    // Record failure and execute dummy comparison to mitigate timing attacks
    recordFailedAttempt(rateLimitKey);
    await bcrypt.compare("dummy_pass", "$2b$10$dummyHashToPreventTimingAttacks12345678901234567890");
    return { error: "Invalid username or password" };
  }

  // Verify password with bcrypt against hashed password stored in database
  const passwordMatches = await bcrypt.compare(cleanPassword, admin.password_hash);

  if (!passwordMatches) {
    recordFailedAttempt(rateLimitKey);
    return { error: "Invalid username or password" };
  }

  // Successful authentication - reset failed attempts
  resetAttempts(rateLimitKey);

  // Generate cryptographically signed HMAC-SHA256 JWT token
  const token = signToken({
    userId: admin.id,
    username: admin.username,
    role: admin.role,
    permissions: admin.permissions || 'all',
    mustChangePassword: Boolean(admin.must_change_password === 1),
  });

  // Set hardened HTTP-only cookie
  const cookieStore = await cookies();
  cookieStore.set(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 7, // 7 days
    path: "/",
  });

  redirect("/admin");
}

export async function logoutAction() {
  const cookieStore = await cookies();
  cookieStore.delete(AUTH_COOKIE_NAME);
  redirect("/login");
}

export async function checkSessionAction() {
  const cookieStore = await cookies();
  const tokenCookie = cookieStore.get(AUTH_COOKIE_NAME);
  if (!tokenCookie) return null;

  const payload = verifyToken(tokenCookie.value);
  if (!payload) return null;

  // Always re-read live user role and permissions from DB for existing and active sessions
  try {
    const user = (payload.userId ? getAdminUserById(payload.userId) : null) || getAdminUserByUsername(payload.username);
    if (!user) return null;

    const isPrimaryAdmin = user.username.toLowerCase() === "admin";
    const isSuperAdmin = user.role === "super_admin" || isPrimaryAdmin;
    const normalizedRole = isSuperAdmin ? "super_admin" : "staff";
    const normalizedPerms = isSuperAdmin ? "all" : (user.permissions || "bookings,slots");

    return {
      userId: user.id,
      username: user.username,
      role: normalizedRole,
      permissions: normalizedPerms,
      mustChangePassword: Boolean(user.must_change_password === 1),
    };
  } catch (err) {
    return payload;
  }
}

export async function changePasswordAction(formData: FormData) {
  const cookieStore = await cookies();
  const tokenCookie = cookieStore.get(AUTH_COOKIE_NAME);
  if (!tokenCookie) return { error: "Unauthorized" };

  const session = verifyToken(tokenCookie.value);
  if (!session) return { error: "Unauthorized session expired" };

  const currentPassword = formData.get("currentPassword") as string;
  const newPassword = formData.get("newPassword") as string;
  const confirmPassword = formData.get("confirmPassword") as string;

  if (!currentPassword || !newPassword || !confirmPassword) {
    return { error: "All fields are required" };
  }

  if (newPassword !== confirmPassword) {
    return { error: "New passwords do not match" };
  }

  if (newPassword.length < 8) {
    return { error: "New password must be at least 8 characters long" };
  }

  const admin = getAdminUserByUsername(session.username);
  if (!admin) return { error: "User not found" };

  const matches = await bcrypt.compare(currentPassword, admin.password_hash);
  if (!matches) {
    return { error: "Current password is incorrect" };
  }

  // Hash new password using bcrypt salt rounds = 10
  const newHash = await bcrypt.hash(newPassword, 10);
  updateAdminPassword(session.username, newHash);

  return { success: true };
}

// In-memory OTP store for Forgot Password (keyed by lowercase username)
const passwordResetOtps = new Map<string, { otp: string; expiresAt: number; attempts: number }>();

function maskPhone(p: string) {
  const digits = p.replace(/\D/g, "");
  return digits.length >= 4 ? `******${digits.slice(-4)}` : "****";
}

function maskEmail(e: string) {
  const [user, domain] = e.split("@");
  if (!user || !domain) return "***";
  return `${user.slice(0, 2)}***@${domain}`;
}

export async function requestPasswordResetOtpAction(usernameInput: string) {
  const username = (usernameInput || "").trim();
  if (!username) {
    return { success: false, error: "Please enter your username." };
  }

  const admin = getAdminUserByUsername(username);
  if (!admin) {
    return { success: false, error: "Admin account not found." };
  }

  const phone1 = getSiteSetting("forgot_pwd_phone_1", "").trim();
  const phone2 = getSiteSetting("forgot_pwd_phone_2", "").trim();
  const email1 = getSiteSetting("forgot_pwd_email_1", "").trim();
  const email2 = getSiteSetting("forgot_pwd_email_2", "").trim();

  const phones = [phone1, phone2].filter(Boolean);
  const emails = [email1, email2].filter(Boolean);

  if (phones.length === 0 && emails.length === 0) {
    return {
      success: false,
      error: "No recovery phone numbers or email IDs are configured in Admin Settings."
    };
  }

  const otp = String(Math.floor(100000 + Math.random() * 900000));
  passwordResetOtps.set(admin.username.toLowerCase(), {
    otp,
    expiresAt: Date.now() + 10 * 60 * 1000, // 10 minutes
    attempts: 0,
  });

  const results = await Promise.allSettled([
    ...phones.map((p) => sendOtpWhatsApp(p, otp, admin.username)),
    ...emails.map((e) => sendOtpEmail(e, otp, admin.username)),
  ]);

  const anySent = results.some((r) => r.status === "fulfilled" && r.value?.success);
  if (!anySent) {
    return {
      success: false,
      error: "Failed to dispatch OTP. Please verify WhatsApp/SMTP settings."
    };
  }

  return {
    success: true,
    sentToPhones: phones.map(maskPhone),
    sentToEmails: emails.map(maskEmail),
  };
}

export async function verifyAndResetPasswordAction(params: {
  username: string;
  otp: string;
  newPassword: string;
  confirmPassword: string;
}) {
  const username = (params.username || "").trim();
  const otp = (params.otp || "").trim();
  const newPassword = params.newPassword || "";
  const confirmPassword = params.confirmPassword || "";

  if (!username || !otp || !newPassword) {
    return { success: false, error: "All fields are required." };
  }
  if (newPassword !== confirmPassword) {
    return { success: false, error: "Passwords do not match." };
  }
  if (newPassword.length < 6) {
    return { success: false, error: "New password must be at least 6 characters long." };
  }

  const admin = getAdminUserByUsername(username);
  if (!admin) {
    return { success: false, error: "Admin account not found." };
  }

  const key = admin.username.toLowerCase();
  const record = passwordResetOtps.get(key);
  if (!record) {
    return { success: false, error: "No active OTP found. Please request a new OTP." };
  }

  if (Date.now() > record.expiresAt) {
    passwordResetOtps.delete(key);
    return { success: false, error: "OTP has expired. Please request a new one." };
  }

  if (record.attempts >= 5) {
    passwordResetOtps.delete(key);
    return { success: false, error: "Too many invalid attempts. Please request a new OTP." };
  }

  if (record.otp !== otp) {
    record.attempts += 1;
    passwordResetOtps.set(key, record);
    return { success: false, error: "Invalid OTP. Please check and try again." };
  }

  const newHash = await bcrypt.hash(newPassword, 10);
  updateAdminPassword(admin.username, newHash);
  passwordResetOtps.delete(key);
  resetAttempts(key);

  return { success: true };
}

export async function getRecoveryContactsAction() {
  const session = await checkSessionAction();
  if (!session) {
    return { success: false, phone1: "", phone2: "", email1: "", email2: "" };
  }
  return {
    success: true,
    phone1: getSiteSetting("forgot_pwd_phone_1", ""),
    phone2: getSiteSetting("forgot_pwd_phone_2", ""),
    email1: getSiteSetting("forgot_pwd_email_1", ""),
    email2: getSiteSetting("forgot_pwd_email_2", ""),
  };
}

export async function saveRecoveryContactsAction(params: {
  phone1: string;
  phone2: string;
  email1: string;
  email2: string;
}) {
  const session = await checkSessionAction();
  if (!session) {
    return { success: false, error: "Unauthorized" };
  }
  setSiteSetting("forgot_pwd_phone_1", (params.phone1 || "").trim());
  setSiteSetting("forgot_pwd_phone_2", (params.phone2 || "").trim());
  setSiteSetting("forgot_pwd_email_1", (params.email1 || "").trim());
  setSiteSetting("forgot_pwd_email_2", (params.email2 || "").trim());
  return { success: true };
}

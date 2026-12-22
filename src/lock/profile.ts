/**
 * The TravelTab account on this phone: name, email, password and a 4-digit PIN for quick unlock.
 * Everything is kept only on this device. Password and PIN are stored as salted PBKDF2 hashes, never as text.
 */
export interface Profile {
  v: 2;
  name: string;
  email: string;
  pwSalt: string;
  pwHash: string;
  pinSalt: string;
  pinHash: string;
  createdAt: string;
  privacyAcceptedAt: string;
  /** Salted hash of the one-time recovery code (never the code itself). Missing on older accounts. */
  rcSalt?: string;
  rcHash?: string;
}

/** Older profile (name + PIN only), from before email accounts. */
export interface LegacyProfile { name: string; salt: string; pinHash: string; createdAt: string }

const KEY_V2 = "traveltab-account-v2";
const KEY_V1 = "traveltab-profile-v1";
const ATTEMPTS_KEY = "traveltab-pin-attempts";
const SIGNED_OUT_KEY = "traveltab-signed-out";

/** After Log out, the app asks for the password (not the PIN) until the person signs in again. */
export const isSignedOut = () => { try { return localStorage.getItem(SIGNED_OUT_KEY) === "1"; } catch { return false; } };
export const setSignedOut = (value: boolean) => { try { if (value) localStorage.setItem(SIGNED_OUT_KEY, "1"); else localStorage.removeItem(SIGNED_OUT_KEY); } catch { /* ignore */ } };

export const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/;

export function storageWorks() {
  try {
    localStorage.setItem("traveltab-probe", "1");
    localStorage.removeItem("traveltab-probe");
    return true;
  } catch {
    return false;
  }
}

export function loadProfile(): Profile | null {
  try {
    const profile = JSON.parse(localStorage.getItem(KEY_V2) ?? "null") as Profile | null;
    return profile?.v === 2 && profile.email && profile.pwHash && profile.pinHash ? profile : null;
  } catch {
    return null;
  }
}

export function loadLegacy(): LegacyProfile | null {
  try {
    const legacy = JSON.parse(localStorage.getItem(KEY_V1) ?? "null") as LegacyProfile | null;
    return legacy?.name && legacy.pinHash && legacy.salt ? legacy : null;
  } catch {
    return null;
  }
}

const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
const newSalt = () => hex(crypto.getRandomValues(new Uint8Array(16)).buffer);

async function pbkdf2(salt: string, secret: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 120_000 }, key, 256);
  return hex(bits);
}

/** Legacy PIN check (v1 used plain salted SHA-256). */
export async function checkLegacyPin(legacy: LegacyProfile, pin: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${legacy.salt}:${pin}`));
  return hex(digest) === legacy.pinHash;
}

function store(profile: Profile) {
  localStorage.setItem(KEY_V2, JSON.stringify(profile));
  localStorage.removeItem(KEY_V1);
  return profile;
}

export async function createAccount(input: { name: string; email: string; password: string; pin: string; createdAt?: string }): Promise<Profile> {
  const pwSalt = newSalt();
  const pinSalt = newSalt();
  const now = new Date().toISOString();
  return store({
    v: 2,
    name: input.name.trim(),
    email: input.email.trim().toLowerCase(),
    pwSalt, pwHash: await pbkdf2(pwSalt, input.password),
    pinSalt, pinHash: await pbkdf2(pinSalt, input.pin),
    createdAt: input.createdAt ?? now,
    privacyAcceptedAt: now,
  });
}

export const checkPassword = async (profile: Profile, password: string) => (await pbkdf2(profile.pwSalt, password)) === profile.pwHash;
export const checkPin = async (profile: Profile, pin: string) => (await pbkdf2(profile.pinSalt, pin)) === profile.pinHash;

export async function setPin(profile: Profile, pin: string) {
  const pinSalt = newSalt();
  return store({ ...profile, pinSalt, pinHash: await pbkdf2(pinSalt, pin) });
}
export async function setPassword(profile: Profile, password: string) {
  const pwSalt = newSalt();
  return store({ ...profile, pwSalt, pwHash: await pbkdf2(pwSalt, password) });
}
/** Recovery code: 12 characters from an alphabet without look-alikes (no 0/O, 1/I/L), shown as XXXX-XXXX-XXXX. */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function generateRecoveryCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const chars = [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8)}`;
}
/** Ignores spaces, dashes and letter case. */
export const normalizeRecoveryCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const hasRecoveryCode = (profile: Profile | null) => Boolean(profile?.rcHash && profile.rcSalt);
export async function setRecoveryCode(profile: Profile, code: string) {
  const rcSalt = newSalt();
  return store({ ...profile, rcSalt, rcHash: await pbkdf2(rcSalt, normalizeRecoveryCode(code)) });
}
export async function checkRecoveryCode(profile: Profile, code: string) {
  if (!profile.rcSalt || !profile.rcHash) return false;
  return (await pbkdf2(profile.rcSalt, normalizeRecoveryCode(code))) === profile.rcHash;
}

export const updateDetails = (profile: Profile, details: { name?: string; email?: string }) =>
  store({ ...profile, name: details.name?.trim() || profile.name, email: details.email?.trim().toLowerCase() || profile.email });

/** "Weak", "OK" or "Strong" — shown while typing a new password. */
export function passwordStrength(password: string): { ok: boolean; label: string; score: number } {
  let score = 0;
  if (password.length >= 8) score++;
  if (password.length >= 12) score++;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
  if (/\d/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password)) score++;
  const ok = password.length >= 8 && /[A-Za-z]/.test(password) && /\d/.test(password);
  return { ok, score, label: !password ? "" : !ok ? "Too weak" : score >= 4 ? "Strong" : "OK" };
}

/** Wrong guesses: after 5, wait 30 s; each further miss doubles the wait (max 15 min). Survives reloads. */
export function attemptState(): { count: number; until: number } {
  try {
    return (JSON.parse(localStorage.getItem(ATTEMPTS_KEY) ?? "null") as { count: number; until: number } | null) ?? { count: 0, until: 0 };
  } catch {
    return { count: 0, until: 0 };
  }
}
export function recordMiss() {
  const state = attemptState();
  const count = state.count + 1;
  const until = count >= 5 ? Date.now() + Math.min(15 * 60_000, 30_000 * 2 ** (count - 5)) : 0;
  try { localStorage.setItem(ATTEMPTS_KEY, JSON.stringify({ count, until })); } catch { /* ignore */ }
  return { count, until };
}
export function clearMisses() {
  try { localStorage.removeItem(ATTEMPTS_KEY); } catch { /* ignore */ }
}

/** Deletes the account and every trip, expense and photo on this phone. */
export async function eraseDevice() {
  try {
    const keep = localStorage.getItem("roam-theme");
    localStorage.clear();
    if (keep) localStorage.setItem("roam-theme", keep);
  } catch { /* ignore */ }
  const { db } = await import("../db/database");
  await db.delete(); // closes the open connection first, so the delete is never blocked
}

/** Lock again after the app has been in the background this long. */
export const RELOCK_AFTER_MS = 5 * 60_000;

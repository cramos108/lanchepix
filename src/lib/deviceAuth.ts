import { db, ensureSettings } from "./db";
import { nowIso } from "./id";
import { isOwnerDevice, staffRole } from "./account";
import { supabase, supabaseConfigured } from "./supabase";
import type { Settings } from "./types";

const CLAIMED_UID_KEY = "vendor_claimed_uid";
export const LAUNCH_CHOICE_KEY = "lanchepix_launch_choice";
export const BACKUP_PENDING_EMAIL_KEY = "lanchepix_backup_email_pending";
export const BACKUP_NAG_UNTIL_KEY = "lanchepix_backup_nag_until";

let sessionInflight: Promise<string | null> | null = null;
let identityInflight: Promise<Settings> | null = null;
let blockAnonymousSignIn = false;

export type AuthSnapshot = {
  userId: string | null;
  email: string | null;
  isAnonymous: boolean;
  pendingEmail: string;
};

const emptyAuth: AuthSnapshot = {
  userId: null,
  email: null,
  isAnonymous: true,
  pendingEmail: "",
};

let authSnapshot: AuthSnapshot = emptyAuth;
const authListeners = new Set<() => void>();

function readLs(key: string): string {
  try {
    return localStorage.getItem(key)?.trim() || "";
  } catch {
    return "";
  }
}

function writeLs(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* private mode */
  }
}

export function readLaunchChoice(): "new" | "restore" | "" {
  const v = readLs(LAUNCH_CHOICE_KEY);
  if (v === "new" || v === "restore") return v;
  return "";
}

export function setLaunchChoice(choice: "new" | "restore" | ""): void {
  writeLs(LAUNCH_CHOICE_KEY, choice);
  if (choice === "restore") {
    blockAnonymousSignIn = true;
    sessionInflight = null;
  }
  if (choice === "new") {
    blockAnonymousSignIn = false;
    sessionInflight = null;
    identityInflight = null;
  }
}

export function setAnonymousSignInBlocked(blocked: boolean): void {
  blockAnonymousSignIn = blocked;
}

export function readPendingBackupEmail(): string {
  return readLs(BACKUP_PENDING_EMAIL_KEY);
}

export function setPendingBackupEmail(email: string): void {
  writeLs(BACKUP_PENDING_EMAIL_KEY, email.trim().toLowerCase());
  authSnapshot = { ...authSnapshot, pendingEmail: email.trim().toLowerCase() };
  authListeners.forEach((l) => l());
}

function snapshotFromUser(user: {
  id?: string;
  email?: string | null;
  is_anonymous?: boolean;
} | null): AuthSnapshot {
  const userId = user?.id?.trim() || null;
  const email = user?.email?.trim() || null;
  const isAnonymous =
    !user ||
    user.is_anonymous === true ||
    (user.is_anonymous !== false && !email);
  const pendingEmail = isAnonymous ? readPendingBackupEmail() : "";
  if (!isAnonymous && pendingEmail) writeLs(BACKUP_PENDING_EMAIL_KEY, "");
  return { userId, email, isAnonymous, pendingEmail };
}

function applyAuthSnapshot(next: AuthSnapshot): void {
  authSnapshot = next;
  authListeners.forEach((l) => l());
}

export function getAuthSnapshot(): AuthSnapshot {
  return authSnapshot;
}

export function subscribeAuthSnapshot(listener: () => void): () => void {
  authListeners.add(listener);
  return () => authListeners.delete(listener);
}

export async function refreshAuthSnapshot(): Promise<AuthSnapshot> {
  if (!supabaseConfigured) {
    applyAuthSnapshot(emptyAuth);
    return emptyAuth;
  }
  const { data } = await supabase.auth.getUser();
  const next = snapshotFromUser(data.user ?? null);
  applyAuthSnapshot(next);
  return next;
}

if (typeof window !== "undefined") {
  void supabase.auth.getSession().then(({ data }) => {
    applyAuthSnapshot(snapshotFromUser(data.session?.user ?? null));
  });
  supabase.auth.onAuthStateChange((_event, session) => {
    applyAuthSnapshot(snapshotFromUser(session?.user ?? null));
    if (session?.user && session.user.is_anonymous === false) {
      blockAnonymousSignIn = false;
      sessionInflight = Promise.resolve(session.user.id);
    }
  });
}

export function resetDeviceAuthCache(): void {
  sessionInflight = null;
  identityInflight = null;
}

export async function ensureAnonymousSession(): Promise<string | null> {
  if (!supabaseConfigured) return null;
  if (typeof window === "undefined") return null;
  if (sessionInflight) return sessionInflight;
  sessionInflight = (async () => {
    const { data: existing } = await supabase.auth.getSession();
    const user = existing.session?.user;
    const current = user?.id?.trim() || "";
    if (current) {
      applyAuthSnapshot(snapshotFromUser(user ?? null));
      if (user?.is_anonymous === false) blockAnonymousSignIn = true;
      return current;
    }
    if (blockAnonymousSignIn || readLaunchChoice() === "restore") {
      return null;
    }
    const { data, error } = await supabase.auth.signInAnonymously();
    if (error) {
      console.error("Anonymous sign-in failed:", error.message);
      return null;
    }
    applyAuthSnapshot(snapshotFromUser(data.user ?? null));
    return data.user?.id?.trim() || null;
  })();
  try {
    return await sessionInflight;
  } catch (err) {
    sessionInflight = null;
    throw err;
  }
}

export async function getAuthUserId(): Promise<string | null> {
  if (!supabaseConfigured) return null;
  const { data } = await supabase.auth.getSession();
  const fromSession = data.session?.user?.id?.trim() || "";
  if (fromSession) return fromSession;
  return ensureAnonymousSession();
}

function rpcMissing(error: { message?: string; code?: string } | null): boolean {
  const msg = (error?.message ?? "").toLowerCase();
  const code = error?.code ?? "";
  return (
    code === "42883" ||
    code === "PGRST202" ||
    msg.includes("could not find the function") ||
    msg.includes("function public.claim_legacy_vendor") ||
    msg.includes("schema cache")
  );
}

async function upsertSelfOwner(userId: string): Promise<void> {
  const { error } = await supabase.from("vendor_members").upsert(
    { vendor_id: userId, user_id: userId, role: "dono" },
    { onConflict: "vendor_id,user_id" },
  );
  if (error) {
    console.error("vendor_members self-owner:", error.message);
  }
}

/**
 * One-time claim: keep the local vendor_id (and all Dexie/cloud rows) and
 * attach this device's auth.uid() as dono. New shops use auth.uid() as vendor_id.
 */
export async function claimOwnerVendor(
  settings: Settings,
  userId: string,
): Promise<Settings> {
  if (!supabaseConfigured || !userId || !settings.vendorId) return settings;
  if (!isOwnerDevice(settings)) return settings;

  if (settings.vendorId === userId) {
    await upsertSelfOwner(userId);
    try {
      localStorage.setItem(CLAIMED_UID_KEY, userId);
    } catch {
      /* private mode */
    }
    return settings;
  }

  try {
    if (localStorage.getItem(CLAIMED_UID_KEY) === userId) return settings;
  } catch {
    /* private mode */
  }

  const { error } = await supabase.rpc("claim_legacy_vendor", {
    p_vendor_id: settings.vendorId,
  });
  if (!error) {
    try {
      localStorage.setItem(CLAIMED_UID_KEY, userId);
    } catch {
      /* private mode */
    }
    return settings;
  }

  const already = /already claimed/i.test(error.message ?? "");
  if (already) {
    console.error("claim_legacy_vendor:", error.message);
    return settings;
  }

  const insert = await supabase.from("vendor_members").insert({
    vendor_id: settings.vendorId,
    user_id: userId,
    role: "dono",
  });
  if (!insert.error) {
    try {
      localStorage.setItem(CLAIMED_UID_KEY, userId);
    } catch {
      /* private mode */
    }
    return settings;
  }

  if (rpcMissing(error)) {
    console.error("claim_legacy_vendor not available yet:", error.message);
    return settings;
  }

  const emptyLegacy = /cannot claim empty/i.test(error.message ?? "");
  if (!emptyLegacy) {
    console.error("claim_legacy_vendor:", error.message);
    return settings;
  }

  // Never-synced local shop: adopt auth.uid() so later RLS writes succeed.
  const next: Settings = {
    ...settings,
    vendorId: userId,
    updatedAt: nowIso(),
    dirty: true,
  };
  await db.settings.put(next);
  await upsertSelfOwner(userId);
  try {
    localStorage.setItem(CLAIMED_UID_KEY, userId);
  } catch {
    /* private mode */
  }
  return next;
}

async function shopLooksEmpty(): Promise<boolean> {
  const [products, sales] = await Promise.all([
    db.products.count(),
    db.sales.count(),
  ]);
  return products === 0 && sales === 0;
}

export async function resolveOwnerVendorId(userId: string): Promise<string> {
  const { data, error } = await supabase
    .from("vendor_members")
    .select("vendor_id, role")
    .eq("user_id", userId);
  if (!error && data?.length) {
    const dono = data.find((row) => row.role === "dono") ?? data[0];
    const id = String(dono?.vendor_id ?? "").trim();
    if (id) return id;
  }
  return userId;
}

/** After email OTP: point Dexie at the restored vendor and pull cloud data. */
export async function hydrateOwnerFromCloud(userId: string): Promise<Settings> {
  resetDeviceAuthCache();
  const vendorId = await resolveOwnerVendorId(userId);
  const current = await ensureSettings(vendorId);
  const next: Settings = {
    ...current,
    vendorId,
    pairedOwnerId: undefined,
    deviceRole: "dono",
    attendantName: "",
    updatedAt: nowIso(),
    dirty: false,
  };
  await db.transaction("rw", db.products, db.sales, db.customers, db.settings, async () => {
    await db.products.clear();
    await db.sales.clear();
    await db.customers.clear();
    await db.settings.put(next);
  });
  await claimOwnerVendor(next, userId);
  const { hydrateCloudShop } = await import("./sync");
  await hydrateCloudShop();
  setLaunchChoice("new");
  writeLs(CLAIMED_UID_KEY, userId);
  return (await db.settings.get("app")) ?? next;
}

/** Anonymous session + local settings + one-time vendor claim. Safe to call often. */
export async function ensureDeviceAuth(): Promise<Settings> {
  if (identityInflight) return identityInflight;
  identityInflight = (async () => {
    const { data: existing } = await supabase.auth.getSession();
    const sessionUser = existing.session?.user;
    if (sessionUser?.is_anonymous === false) {
      blockAnonymousSignIn = true;
    }

    const empty = await shopLooksEmpty();
    const choice = readLaunchChoice();
    if (
      !sessionUser &&
      empty &&
      !choice &&
      staffRole(await db.settings.get("app")) === "dono"
    ) {
      return ensureSettings();
    }

    const userId = await ensureAnonymousSession();
    const settings = await ensureSettings(userId ?? undefined);
    if (userId && staffRole(settings) === "dono") {
      return claimOwnerVendor(settings, userId);
    }
    return settings;
  })();
  try {
    return await identityInflight;
  } catch (err) {
    identityInflight = null;
    throw err;
  }
}

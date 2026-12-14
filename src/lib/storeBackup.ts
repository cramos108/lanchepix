import { isOwnerDevice, isStaffDevice } from "./account";
import {
  BACKUP_NAG_UNTIL_KEY,
  hydrateOwnerFromCloud,
  refreshAuthSnapshot,
  resetDeviceAuthCache,
  setAnonymousSignInBlocked,
  setPendingBackupEmail,
  type AuthSnapshot,
} from "./deviceAuth";
import { supabase, supabaseConfigured } from "./supabase";
import type { Settings } from "./types";

export const BACKUP_SALE_THRESHOLD = 10;
export const BACKUP_NAG_MS = 7 * 24 * 60 * 60 * 1000;

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function normalizeOtp(value: string): string {
  return value.replace(/\D/g, "").slice(0, 6);
}

function emailRedirectTo(): string | undefined {
  if (typeof window === "undefined") return undefined;
  return `${window.location.origin}/configuracoes`;
}

function authErrorMessage(error: { message?: string } | null, fallback: string): string {
  const msg = (error?.message ?? "").toLowerCase();
  if (msg.includes("rate") || msg.includes("too many")) {
    return "Muitos e-mails em pouco tempo. Espere um minuto e tente de novo.";
  }
  if (msg.includes("signups not allowed") || msg.includes("user not found")) {
    return "Não achamos uma loja com este e-mail. Confira o endereço.";
  }
  if (msg.includes("expired") || msg.includes("invalid") || msg.includes("otp")) {
    return "Código inválido ou vencido. Peça um novo.";
  }
  return error?.message?.trim() || fallback;
}

export async function startStoreBackup(email: string): Promise<void> {
  if (!supabaseConfigured) throw new Error("Sem conexão com o servidor.");
  const trimmed = email.trim().toLowerCase();
  if (!isValidEmail(trimmed)) throw new Error("Digite um e-mail válido.");
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) {
    const { error } = await supabase.auth.signInAnonymously();
    if (error) throw new Error(error.message);
  }
  const { error } = await supabase.auth.updateUser(
    { email: trimmed },
    { emailRedirectTo: emailRedirectTo() },
  );
  if (error) throw new Error(authErrorMessage(error, "Não deu para enviar o e-mail."));
  setPendingBackupEmail(trimmed);
  await refreshAuthSnapshot();
}

export async function confirmBackupOtp(email: string, code: string): Promise<AuthSnapshot> {
  if (!supabaseConfigured) throw new Error("Sem conexão com o servidor.");
  const trimmed = email.trim().toLowerCase();
  const token = normalizeOtp(code);
  if (token.length !== 6) throw new Error("Digite o código de 6 dígitos do e-mail.");
  const attempts: Array<"email_change" | "email"> = ["email_change", "email"];
  let lastError: { message?: string } | null = null;
  for (const type of attempts) {
    const { error } = await supabase.auth.verifyOtp({ email: trimmed, token, type });
    if (!error) {
      setPendingBackupEmail("");
      return refreshAuthSnapshot();
    }
    lastError = error;
  }
  throw new Error(authErrorMessage(lastError, "Código inválido ou vencido. Peça um novo."));
}

export async function sendRestoreOtp(email: string): Promise<void> {
  if (!supabaseConfigured) throw new Error("Sem conexão com o servidor.");
  const trimmed = email.trim().toLowerCase();
  if (!isValidEmail(trimmed)) throw new Error("Digite um e-mail válido.");
  setAnonymousSignInBlocked(true);
  const { error } = await supabase.auth.signInWithOtp({
    email: trimmed,
    options: {
      shouldCreateUser: false,
      emailRedirectTo: emailRedirectTo(),
    },
  });
  if (error) throw new Error(authErrorMessage(error, "Não deu para enviar o código."));
}

export async function verifyRestoreOtp(
  email: string,
  code: string,
  opts?: { discardDirty?: boolean },
): Promise<Settings> {
  if (!supabaseConfigured) throw new Error("Sem conexão com o servidor.");
  const trimmed = email.trim().toLowerCase();
  const token = normalizeOtp(code);
  if (token.length !== 6) throw new Error("Digite o código de 6 dígitos do e-mail.");
  const { data, error } = await supabase.auth.verifyOtp({
    email: trimmed,
    token,
    type: "email",
  });
  if (error || !data.user?.id) {
    throw new Error(authErrorMessage(error, "Código inválido ou vencido. Peça um novo."));
  }
  setAnonymousSignInBlocked(true);
  resetDeviceAuthCache();
  const settings = await hydrateOwnerFromCloud(data.user.id, opts);
  setPendingBackupEmail("");
  await refreshAuthSnapshot();
  return settings;
}

export function ownerNeedsBackup(snapshot: AuthSnapshot, settings?: Settings | null): boolean {
  if (!settings) return false;
  if (isStaffDevice(settings) || !isOwnerDevice(settings)) return false;
  return snapshot.isAnonymous;
}

export function ownerBackupConfirmed(snapshot: AuthSnapshot): boolean {
  return snapshot.isAnonymous === false && Boolean(snapshot.email || snapshot.userId);
}

export function backupNagDismissed(): boolean {
  try {
    const until = Number(localStorage.getItem(BACKUP_NAG_UNTIL_KEY) ?? "");
    return Number.isFinite(until) && until > Date.now();
  } catch {
    return false;
  }
}

export function dismissBackupNag(): void {
  try {
    localStorage.setItem(BACKUP_NAG_UNTIL_KEY, String(Date.now() + BACKUP_NAG_MS));
  } catch {
    /* private mode */
  }
}

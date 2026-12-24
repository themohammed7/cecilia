import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { del, get, set } from "idb-keyval";
import { generateIdentity, unlock } from "./crypto";
import type { Account, Identity, Profile } from "./types";

export const paired = process.env.NEXT_PUBLIC_MAYFLY_PAIR === "1";
export const accounts = process.env.NEXT_PUBLIC_MAYFLY_PAIR === "2";
export const remoteTest = paired || accounts;
export const local =
  remoteTest ||
  (process.env.NODE_ENV === "development" &&
    process.env.NEXT_PUBLIC_MAYFLY_LOCAL === "1");
const tokenKey = "mayfly.local.session";
let client: SupabaseClient;
function cloud() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key)
    throw Error(
      "Set both public Supabase variables in .env.local or run npm run local.",
    );
  return (client ??= createClient(url, key, { auth: { flowType: "pkce" } }));
}
async function devApi(op: string, params: object = {}) {
  const response = await fetch("/api/local", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: paired ? "" : (sessionStorage.getItem(tokenKey) ?? ""),
    },
    body: JSON.stringify({ op, ...params }),
    cache: "no-store",
  });
  if (remoteTest && !response.ok && response.status !== 400)
    throw Error(
      "This phone test has ended. Start a new session on the laptop.",
    );
  if (response.status === 404)
    throw Error("Open the local test app at http://localhost:3100.");
  const result = await response.json();
  if (result.error) throw Error(result.error);
  return result.data;
}
export async function rpc<T = boolean>(
  action: string,
  args: object = {},
): Promise<T> {
  if (local) return devApi("rpc", { action, args });
  if (action === "send" && "alert" in args) {
    const offer = await cloud().rpc("cecilia_push", { action: "offer", args });
    if (!offer.error) return offer.data as T;
    // During rollout an older database can still deliver in-app calls.
    if (offer.error.code !== "PGRST202") throw Error(offer.error.message);
  }
  const { data, error } = await cloud().rpc("mayfly", { action, args });
  if (error) {
    if (error.code === "PGRST202")
      throw Error(
        "Run supabase/mayfly.sql once in the Supabase SQL Editor to finish setup.",
      );
    throw Error(error.message);
  }
  return data as T;
}
export async function pushRpc(action: string, args: object = {}) {
  if (local) throw Error("Background notifications need the hosted app.");
  const { data, error } = await cloud().rpc("cecilia_push", { action, args });
  if (error)
    throw Error(
      error.code === "PGRST202"
        ? "Notifications are still being set up. Try again later."
        : error.message,
    );
  return data as string | boolean | null;
}
export async function auth(
  email: string,
  password: string,
  create: boolean,
): Promise<Account | null> {
  if (local) {
    const user = await devApi(create ? "signup" : "login", { email, password });
    sessionStorage.setItem(tokenKey, user.token);
    return { id: user.id, email: user.email };
  }
  if (create) {
    // Confirm signup must send {{ .Token }}. Supabase keeps the password
    // while the user enters the code, so the browser needn't retain it.
    const { data, error } = await cloud().auth.signUp({ email, password });
    if (error) throw Error(error.message);
    if (data.session) {
      await cloud().auth.signOut({ scope: "local" });
      throw Error(
        "Email verification is disabled. Ask the administrator to enable Confirm email in Supabase.",
      );
    }
    return null;
  }
  const { data, error } = await cloud().auth.signInWithPassword({
    email,
    password,
  });
  if (error) throw Error(error.message);
  if (!data.session)
    throw Error("Could not start a session. Try logging in again.");
  return { id: data.session.user.id, email };
}
export type Purpose = "login" | "reset" | "signup";
// The laptop issues six digits. Supabase determines its own email OTP length
// and verifies the entire token, including leading zeros.
export const otpPattern = accounts ? "[0-9]{6}" : "[0-9]{6,10}";
const validOtp = new RegExp("^" + otpPattern + "$");
export function relayProtocol() {
  return accounts ? (sessionStorage.getItem(tokenKey) ?? "") : [];
}
export function activateAdmin(code: string) {
  return devApi("activate", { code });
}
export async function requestCode(
  email: string,
  purpose: Purpose,
): Promise<{ method: "terminal" | "email"; ref?: string }> {
  if (accounts) return devApi("request", { email, purpose });
  if (local) throw Error("Use the accounts test for this option.");
  if (purpose === "signup") {
    const { error } = await cloud().auth.resend({ type: "signup", email });
    if (error) throw Error(error.message);
    return { method: "email" };
  }
  const { error } =
    purpose === "reset"
      ? await cloud().auth.resetPasswordForEmail(email)
      : await cloud().auth.signInWithOtp({
          email,
          options: { shouldCreateUser: false },
        });
  if (error) throw Error(error.message);
  return { method: "email" };
}
export async function verifyCode(
  email: string,
  purpose: Purpose,
  code: string,
  password: string,
): Promise<Account> {
  if (!validOtp.test(code))
    throw Error("Enter the complete numeric verification code.");
  if (accounts) {
    const user = await devApi("verify", { email, purpose, code, password });
    sessionStorage.setItem(tokenKey, user.token);
    return { id: user.id, email: user.email };
  }
  const { data, error } = await cloud().auth.verifyOtp({
    email,
    token: code,
    type: purpose === "reset" ? "recovery" : "email",
  });
  if (error?.code === "otp_expired")
    throw Error(
      "That code is invalid or expired. Use the latest code or request another one.",
    );
  if (error || !data.user || !data.session)
    throw Error(error?.message || "Verification failed. Request a new code.");
  if (purpose === "reset") {
    const updated = await cloud().auth.updateUser({ password });
    if (updated.error) {
      await cloud().auth.signOut({ scope: "local" });
      throw Error(updated.error.message + " Request a new code.");
    }
    await cloud().auth.signOut({ scope: "others" });
  }
  return { id: data.user.id, email };
}
export async function restore(): Promise<Account | null> {
  if (paired) return devApi("session");
  if (local) {
    if (!sessionStorage.getItem(tokenKey)) return null;
    try {
      return await devApi("session");
    } catch {
      sessionStorage.removeItem(tokenKey);
      return null;
    }
  }
  const { data, error } = await cloud().auth.getSession();
  if (error) throw Error(error.message);
  if (!data.session) return null;
  const {
    data: { user },
  } = await cloud().auth.getUser();
  return user ? { id: user.id, email: user.email! } : null;
}
export function watchSession(ended: () => void) {
  if (local) return;
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  )
    return;
  let current: string | undefined;
  const { data } = cloud().auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT") ended();
    if (current && session && current !== session.user.id) location.reload();
    current = session?.user.id;
  });
  return () => data.subscription.unsubscribe();
}
export async function logout() {
  if (local) {
    try {
      await devApi("logout");
    } finally {
      sessionStorage.removeItem(tokenKey);
    }
  } else {
    await cloud().auth.signOut({ scope: "local" });
  }
}
const deviceKey = (id: string) => "mayfly-recovery-" + id;
// Keep a recoverable local copy even if the connection drops after the insert commits.
const pendingKey = (id: string, pub: string) => deviceKey(id) + ":" + pub;
export async function loadAccount(
  account: Account,
  code?: string,
): Promise<Identity | Profile | null> {
  const profile = await rpc<Profile | null>("profile");
  if (!profile) return null;
  if (profile.id !== account.id) throw Error("Sign in again.");
  const pending = pendingKey(account.id, profile.pub);
  const recovery =
    code?.trim() ||
    (await get<string>(pending)) ||
    (await get<string>(deviceKey(account.id)));
  if (!recovery) return profile;
  const secret = await unlock(profile, recovery).catch((err) => {
    if (code) throw err;
    return null;
  });
  if (!secret) return profile;
  await set(deviceKey(account.id), recovery);
  await del(pending);
  return { ...account, ...profile, secret, recovery };
}
export async function freshIdentity(user: Account, otp?: string) {
  if (local) throw Error("Email recovery requires the hosted app.");
  const prior = await rpc<Profile>("profile");
  if (!prior || prior.id !== user.id) throw Error("Sign in again.");
  const verified =
    otp === undefined ? user : await verifyCode(user.email, "login", otp, "");
  if (verified.id !== prior.id) throw Error("Sign in with the original email.");
  const next = await generateIdentity(user.id);
  const pending = pendingKey(user.id, next.pub);
  await set(pending, next.recovery);
  await rpc("new_chat_key", {
    pub: next.pub,
    backup: next.backup,
    previous: prior.pub,
    confirm: "START FRESH",
  });
  await set(deviceKey(user.id), next.recovery);
  await del(pending);
  await cloud()
    .auth.signOut({ scope: "others" })
    .catch(() => {});
  const profile = { ...prior, ...next };
  return { ...user, ...profile, secret: await unlock(profile, next.recovery) };
}
export async function createProfile(
  account: Account,
  name: string,
  handle: string,
) {
  const { pub, backup, recovery } = await generateIdentity(account.id);
  const pending = pendingKey(account.id, pub);
  await set(pending, recovery);
  const profile = await rpc<Profile>("create", {
    name,
    handle,
    pub,
    backup,
  }).catch(async (e) => {
    if (e instanceof Error && e.message.includes("username is taken"))
      await del(pending);
    throw e;
  });
  if (profile.id !== account.id) throw Error("Sign in again.");
  await set(deviceKey(account.id), recovery);
  await del(pending);
  return {
    ...account,
    ...profile,
    secret: await unlock(profile, recovery),
    recovery,
  };
}
export async function deleteAccount(user: Account, password: string) {
  if (local) {
    await devApi("delete", { password });
    sessionStorage.removeItem(tokenKey);
  } else {
    const { data, error } = await cloud().auth.signInWithPassword({
      email: user.email,
      password,
    });
    if (error || data.user?.id !== user.id)
      throw Error("Check your password and try again.");
    await rpc("delete_account", { confirm: "DELETE" });
    await logout();
  }
  await del(deviceKey(user.id));
}
export function listen(id: string, refresh: () => void) {
  if (local) return;
  const changes = cloud()
    .channel("inbox-" + id)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "mayfly_updates",
        filter: "owner_id=eq." + id,
      },
      refresh,
    )
    .subscribe();
  return () => {
    void cloud().removeChannel(changes);
  };
}
export async function iceServers(): Promise<RTCIceServer[]> {
  if (remoteTest) return (await devApi("ice")).iceServers;
  if (local) return [];
  const { data } = await cloud().auth.getSession();
  const response = await fetch("/api/ice", {
    method: "POST",
    headers: { Authorization: "Bearer " + data.session?.access_token },
  });
  if (!response.ok)
    throw Error("Could not load call settings. Check your connection.");
  return (await response.json()).iceServers;
}

export async function otherSessions() {
  if (accounts) return devApi("others") as Promise<number>;
  if (local) throw Error("Use the accounts test to manage sessions.");
  const result = await cloud().auth.signOut({ scope: "others" });
  if (result.error) throw result.error;
}
export async function changePassword(
  email: string,
  current: string,
  password: string,
) {
  if (accounts) return devApi("password", { password, args: { current } });
  if (local) throw Error("Use the accounts test to change passwords.");
  const client = cloud();
  const check = await client.auth.signInWithPassword({
    email,
    password: current,
  });
  if (check.error) throw check.error;
  const result = await client.auth.updateUser({ password });
  if (result.error) throw result.error;
  await otherSessions();
}

export async function listDevices(revoke?: string) {
  return devApi("devices", { args: { revoke } }) as Promise<
    Array<{ id: string; current: boolean; slot: number; started: number }>
  >;
}

"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { completeLogin, endSession, requestLogin } from "@/auth/auth";
import { InvalidEmailError } from "@/auth/email-address";
import { chooseIndustries } from "@/auth/industries";
import { authSecret, isValidUnsubscribe } from "@/auth/tokens";
import { AUTH_CONFIG } from "@/config/industries";
import { appUrl, resendSender } from "@/email/send";
import { openStoreFromEnv } from "@/store";
import { clientId } from "../client-id";
import { currentReader } from "./session";

export async function sendLink(formData: FormData): Promise<void> {
  const email = String(formData.get("email") ?? "");
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    const binding = await requestLogin({ store, secret: authSecret(), send: resendSender(), baseUrl: appUrl() }, email, await clientId());
    if (binding) {
      (await cookies()).set(AUTH_CONFIG.loginBindCookie, binding, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/account",
        maxAge: AUTH_CONFIG.loginLinkTtlMs / 1000,
      });
    }
  } catch (e) {
    // Show what the reader can fix (a bad address); log nothing that could hold a secret.
    redirect(`/account?error=${e instanceof InvalidEmailError ? "invalid_email" : "send_failed"}`);
  } finally {
    await store.close();
  }
  redirect("/account?sent=1");
}

export async function verifyLink(formData: FormData): Promise<void> {
  const token = String(formData.get("token") ?? "");
  const jar = await cookies();
  const store = openStoreFromEnv();
  let ok = false;
  try {
    await store.migrate();
    const done = await completeLogin(
      { store, secret: authSecret() },
      token,
      jar.get(AUTH_CONFIG.anonCookie)?.value,
      jar.get(AUTH_CONFIG.loginBindCookie)?.value,
    );
    if (done) {
      ok = true;
      jar.set(AUTH_CONFIG.sessionCookie, done.sessionToken, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: AUTH_CONFIG.sessionTtlMs / 1000,
      });
      jar.delete(AUTH_CONFIG.anonCookie);
      jar.delete(AUTH_CONFIG.loginBindCookie);
    }
  } finally {
    await store.close();
  }
  redirect(ok ? "/account" : "/account?error=link_used");
}

export async function saveIndustries(formData: FormData): Promise<void> {
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    const reader = await currentReader(store);
    if (!reader) redirect("/account");
    await chooseIndustries(store, reader.id, formData.getAll("industry").map(String));
  } finally {
    await store.close();
  }
  redirect("/account?saved=1");
}

export async function signOut(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(AUTH_CONFIG.sessionCookie)?.value;
  if (token) {
    const store = openStoreFromEnv();
    try {
      await store.migrate();
      await endSession({ store, secret: authSecret() }, token);
    } finally {
      await store.close();
    }
  }
  jar.delete(AUTH_CONFIG.sessionCookie);
  redirect("/account");
}

export async function unsubscribeReader(formData: FormData): Promise<void> {
  const readerId = String(formData.get("reader") ?? "");
  if (!isValidUnsubscribe(readerId, String(formData.get("sig") ?? ""), authSecret())) redirect("/account/unsubscribe");
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    await store.unsubscribe(readerId);
  } finally {
    await store.close();
  }
  redirect("/account/unsubscribe?done=1");
}

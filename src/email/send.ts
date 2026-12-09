export type Email = { to: string; subject: string; text: string; html: string };
export type EmailSender = (email: Email) => Promise<void>;

/**
 * Sends through Resend's HTTP API. The key and sender address come from the
 * environment (EMAIL_API_KEY, EMAIL_FROM). Errors say what failed, never the key.
 */
export function resendSender(env: Record<string, string | undefined> = process.env, fetchFn: typeof fetch = fetch): EmailSender {
  const key = env.EMAIL_API_KEY;
  const from = env.EMAIL_FROM;
  if (!key || !from) throw new Error("EMAIL_API_KEY and EMAIL_FROM must be set");
  return async (email) => {
    const res = await fetchFn("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [email.to], subject: email.subject, text: email.text, html: email.html }),
    });
    if (!res.ok) throw new Error(`Email provider answered ${res.status}`);
  };
}

export function appUrl(env: Record<string, string | undefined> = process.env): string {
  const url = env.APP_URL;
  if (!url) throw new Error("APP_URL must be set (for example https://radar.example.com)");
  return url.replace(/\/+$/, "");
}

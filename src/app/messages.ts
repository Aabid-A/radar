/** Error codes pages accept in `?error=`. Only these fixed texts are shown, so a link can't put words on the page. */
export const ERROR_MESSAGES = {
  invalid_email: "Enter a valid email address.",
  send_failed: "Could not send the link. Try again later.",
  link_used: "That link has expired or was already used. Ask for a new one.",
  save_failed: "Could not save your email. Try again later.",
  busy: "Lots of people are joining right now. Try again in a few minutes.",
} as const;

export type ErrorCode = keyof typeof ERROR_MESSAGES;

export const errorMessage = (code: string | undefined): string | undefined =>
  code !== undefined && Object.hasOwn(ERROR_MESSAGES, code) ? ERROR_MESSAGES[code as ErrorCode] : undefined;

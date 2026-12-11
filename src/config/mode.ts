/**
 * Personal mode: Radar run by one person on their own laptop (`npm run radar`). The site then
 * hides what only a hosted Radar needs: sign-up, the waitlist, the account page and email.
 */
export const isPersonal = (env: Record<string, string | undefined> = process.env): boolean => env.RADAR_MODE === "personal";

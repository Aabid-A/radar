export const FEEDBACK_KINDS = ["thumbs_up", "thumbs_down", "save"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

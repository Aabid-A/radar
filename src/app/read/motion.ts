/** Whether the reader asked for less motion: then the reader jumps where it would glide. */
export const prefersStill = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

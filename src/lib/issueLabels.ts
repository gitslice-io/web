const LABEL_TONES = [
  "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900/60 dark:bg-sky-950/45 dark:text-sky-300",
  "border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-900/60 dark:bg-violet-950/45 dark:text-violet-300",
  "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/45 dark:text-amber-200",
  "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/45 dark:text-emerald-300",
  "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/45 dark:text-rose-300"
];

export function labelToneClass(label: string): string {
  const lower = label.toLowerCase();
  if (lower.includes("bug") || lower.includes("p0") || lower.includes("security")) {
    return LABEL_TONES[4];
  }
  if (lower.includes("feat") || lower.includes("enhancement")) {
    return LABEL_TONES[3];
  }
  let hash = 0;
  for (let i = 0; i < lower.length; i++) {
    hash = (hash * 31 + lower.charCodeAt(i)) | 0;
  }
  return LABEL_TONES[Math.abs(hash) % LABEL_TONES.length];
}

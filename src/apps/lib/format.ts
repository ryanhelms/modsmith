export const stars = (n: number | null): string => (n === null ? "no star count" : `★ ${n.toLocaleString("en-US")}`);

/** "mod/while-you-wait" → "Mod / While you wait". */
export function categoryLabel(c: string | null): string | null {
  if (!c) return null;
  return c
    .split("/")
    .map((p) => {
      const words = p.replace(/-/g, " ");
      return words.charAt(0).toUpperCase() + words.slice(1);
    })
    .join(" / ");
}

/** A license that limits reuse: none at all, or a GPL family license. */
export function licenseRisk(license: string | null): "none" | "copyleft" | null {
  if (!license) return "none";
  return /GPL/i.test(license) ? "copyleft" : null;
}

export const short = (sha: string): string => sha.slice(0, 12);

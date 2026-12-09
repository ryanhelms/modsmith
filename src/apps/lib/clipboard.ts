/**
 * Copies text with the Clipboard API. The view asks the host for
 * clipboardWrite; a host may refuse it, so a failure says to select the text,
 * which every code block leaves selectable.
 */
export async function copyText(text: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    if (!navigator.clipboard?.writeText) throw new Error("no clipboard");
    await navigator.clipboard.writeText(text);
    return { ok: true };
  } catch {
    return { ok: false, error: "This host does not let the view copy. Select the text and copy it yourself." };
  }
}

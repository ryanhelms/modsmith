/** What a page may ask the app to do. Every call goes through the host. */
export interface Actions {
  /** Calls a view tool and shows the page its data draws. */
  view: (tool: string, args: Record<string, unknown>, mode?: "push" | "replace") => void;
  /** Calls a plain tool (mod_source, find_capability, github_status) and shows its text. */
  text: (tool: string, args: Record<string, unknown>, title: string) => void;
  /** Asks the host to open a web link. */
  external: (url: string) => void;
  /** Copies text and says whether it worked. */
  copy: (text: string, what: string) => void;
  /** Shows a short message in the notice bar. */
  notify: (text: string) => void;
}

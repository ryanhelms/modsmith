import { VIEW_PREFIX } from "../contract/mod-views.ts";

/** Who this app is to the host at ui/initialize. The version is inlined at build time from plugin.json. */
export const VIEW = {
  prefix: VIEW_PREFIX,
  name: "modsmith",
  version: __MODSMITH_VERSION__,
  /** The list kinds put their rows under `rows`, so the kit tells empty from ready. */
  rowsKey: "rows",
} as const;

// modsmith's MCP App views, registered through @ryanhelms/mcp-kit.
//
// Each view tool is a view spec in its tools/ file: the same text answer as
// before as the summary, the same answer as data for the view, and the kit's
// ui://mods/<view>/v1 resource serving the one single-file app in dist/apps/.
//
// The kit requires every view tool's name to start with the prefix ("mods_").
// modsmith's tool names were published before the views (search_mods,
// get_mod…), and the skill, the instructions and people's prompts use them.
// So each view is prepared under mods_<slug>, which also gives its URI, and
// the registered tool then takes its published name back. Everything else the
// kit does (input validation, the data check against the outputSchema, the
// budgets, the resource, the other invariants) is untouched.
import type { McpServer, RegisteredTool } from "@modelcontextprotocol/sdk/server/mcp.js";
import { type AnyView, type RegisteredViews, type ViewHtml, defineView, prepareViews } from "@ryanhelms/mcp-kit/apps";

import { VIEW_PREFIX, VIEW_SLUGS, type ViewTool } from "../../contract/mod-views.ts";
import { apiDriftView, apiLookupView } from "../tools/api.ts";
import { githubLoginView } from "../tools/auth.ts";
import { CATALOG_VIEWS } from "../tools/catalog.ts";
import { capabilityMatrixView } from "../tools/matrix.ts";
import { extractTechniqueView } from "../tools/source.ts";
import type { ModsContext, ViewSpec } from "./context.ts";

/** The view tools, in the order tools/list shows them. */
export const VIEW_SPECS: readonly ViewSpec<any, any>[] = [...CATALOG_VIEWS, capabilityMatrixView, extractTechniqueView, githubLoginView, apiLookupView, apiDriftView];

/** modsmith's plain tools, so the kit's unique-name rule sees them. */
export const OTHER_TOOLS = ["kb_search", "kb_read", "find_similar", "find_capability", "mod_source", "scaffold_mod", "validate_mod", "github_status"] as const;

/** The name a view tool is prepared under: mods_<slug>. */
const kitName = (tool: ViewTool): string => `${VIEW_PREFIX}_${VIEW_SLUGS[tool]}`;

/** Registers the view tools and their ui:// resources on one server, serving `html` as the app. */
export function registerViews(server: McpServer, context: ModsContext, html: ViewHtml): RegisteredViews {
  const defs: AnyView[] = VIEW_SPECS.map((spec) => {
    const tool = spec.name as ViewTool;
    if (!(tool in VIEW_SLUGS)) throw new Error(`view tool ${spec.name} has no slug in VIEW_SLUGS`);
    return defineView({ ...spec, name: kitName(tool), html });
  });
  const set = prepareViews<ModsContext>(defs, { prefix: VIEW_PREFIX, reservedNames: [...OTHER_TOOLS, ...VIEW_SPECS.map((s) => s.name)], refuseAnimation: true });
  // github_login saves a token, so the kit counts it a write and registers it only with writes on.
  const registered = set.register(server, { writesEnabled: true, context });
  const tools = new Map<string, RegisteredTool>();
  for (const spec of VIEW_SPECS) {
    const handle = registered.tools.get(kitName(spec.name as ViewTool));
    if (!handle) throw new Error(`the kit did not register ${spec.name}`);
    handle.update({ name: spec.name });
    tools.set(spec.name, handle);
  }
  return { tools, resources: registered.resources };
}

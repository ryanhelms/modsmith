// Vendored from ryanhelms/mcp-app-developer src/server/kb/lifecycle.ts (mcpapp-developer 0.1.0), copied 2026-12-08.
// The MCP App lifecycle as data, for kb_lifecycle (text, here) and the
// interactive sequence view draws from the same steps.
//
// Message names follow the MCP Apps specification 2026-01-26 and
// @modelcontextprotocol/ext-apps 1.7.5, as the bundle's spec/ and sdk/ concepts
// record them. Each step names the concept that explains it; kb_lifecycle says
// when that concept is missing from the bundle or stale, so this list cannot
// quietly outlive the knowledge it points at.

export interface LifecycleMessage {
  from: "View" | "Host";
  to: "View" | "Host";
  /** The method, or the result, as the spec names it. */
  message: string;
  /** Request, notification or response, and when it is sent. */
  note: string;
}

export interface LifecycleStep {
  name: string;
  messages: LifecycleMessage[];
  /** The concept that explains the step. */
  concept: string;
  seeAlso: string[];
}

export const LIFECYCLE_VERSIONS = "MCP Apps specification 2026-01-26, @modelcontextprotocol/ext-apps 1.7.5";

/** What happens before step 1, and the concepts that explain it. */
export const DISCOVERY = {
  text: "Before step 1 the host lists the tool, finds its _meta.ui.resourceUri and reads that ui:// resource. A web host loads the view through a sandbox proxy on another origin.",
  concepts: ["spec/tool-metadata", "spec/ui-resource"],
};

export const LIFECYCLE: readonly LifecycleStep[] = [
  {
    name: "Handshake",
    messages: [
      { from: "View", to: "Host", message: "ui/initialize", note: "request; App.connect() sends it" },
      { from: "Host", to: "View", message: "initialize result", note: "protocolVersion, hostInfo, hostCapabilities, hostContext" },
      { from: "View", to: "Host", message: "ui/notifications/initialized", note: "notification; the host sends nothing else before it" },
    ],
    concept: "spec/lifecycle",
    seeAlso: ["spec/capability-negotiation", "spec/host-context-and-theming"],
  },
  {
    name: "Tool input",
    messages: [
      { from: "Host", to: "View", message: "ui/notifications/tool-input-partial", note: "0 or more, optional; App.ontoolinputpartial" },
      { from: "Host", to: "View", message: "ui/notifications/tool-input", note: "at most once, before the result; App.ontoolinput" },
    ],
    concept: "spec/host-to-view-notifications",
    seeAlso: ["techniques/streaming-input"],
  },
  {
    name: "Result",
    messages: [
      { from: "Host", to: "View", message: "ui/notifications/tool-result", note: "when the tool completes; App.ontoolresult" },
      { from: "Host", to: "View", message: "ui/notifications/tool-cancelled", note: "instead, if the call failed or was stopped; App.ontoolcancelled" },
    ],
    concept: "spec/host-to-view-notifications",
    seeAlso: ["patterns/text-fallback"],
  },
  {
    name: "Calls",
    messages: [
      { from: "View", to: "Host", message: "tools/call", note: "request; App.callServerTool(), forwarded to the server" },
      { from: "View", to: "Host", message: "ui/message, ui/update-model-context, ui/open-link", note: "requests; into the chat, the model's context, a link" },
      { from: "View", to: "Host", message: "ui/notifications/size-changed", note: "notification; automatic with autoResize" },
      { from: "Host", to: "View", message: "ui/notifications/host-context-changed", note: "notification; theme, display mode or size changed" },
    ],
    concept: "spec/view-to-host-requests",
    seeAlso: ["spec/visibility", "techniques/app-only-tools", "techniques/model-context-updates"],
  },
  {
    name: "Teardown",
    messages: [
      { from: "Host", to: "View", message: "ui/resource-teardown", note: "request; the host waits for the answer; App.onteardown" },
      { from: "View", to: "Host", message: "ui/notifications/request-teardown", note: "1.7.5 only, not in the 2026-01-26 text; the host decides" },
    ],
    concept: "spec/lifecycle",
    seeAlso: ["sdk/app-class", "sdk/app-bridge"],
  },
];

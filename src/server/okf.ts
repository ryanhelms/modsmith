// Proves the shared engine resolves and type-checks here. Phase 2 replaces
// this with the server, which imports @ryanhelms/okf and @ryanhelms/okf/kb/*.
export { loadBundle, checkBundleAt } from "@ryanhelms/okf";
export { createKnowledgeBase } from "@ryanhelms/okf/kb/knowledge-base";

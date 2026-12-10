// Files the Worker imports as text: wrangler's Text module rule (wrangler.jsonc).
declare module "*.html" {
  const text: string;
  export default text;
}
declare module "*.txt" {
  const text: string;
  export default text;
}

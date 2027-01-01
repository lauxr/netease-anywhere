// Bundle entry. esbuild wraps this module as an IIFE; the packager then
// assigns the exported process(ctx) onto the script scope Anywhere expects.
export { process } from "./adapter";

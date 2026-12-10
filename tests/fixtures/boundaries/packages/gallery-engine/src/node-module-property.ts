// Reaches a Node.js global through globalThis instead of a bare global.
export const loader = () => globalThis.module;

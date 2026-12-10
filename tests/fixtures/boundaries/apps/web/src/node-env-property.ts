// Reaches a Node.js global through a global object instead of a bare global.
export const apiAddress = () => globalThis.process.env.API_ADDRESS;

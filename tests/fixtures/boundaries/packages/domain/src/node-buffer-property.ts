// Reaches a Node.js global through window instead of a bare global.
export const encode = (text: string) => window.Buffer.from(text);

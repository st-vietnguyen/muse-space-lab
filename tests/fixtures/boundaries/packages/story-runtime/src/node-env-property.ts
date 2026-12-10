// Reaches a Node.js global through self instead of a bare global.
export const apiAddress = () => self.process.env.API_ADDRESS;

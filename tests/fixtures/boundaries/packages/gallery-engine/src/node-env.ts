// Reads the environment through a Node.js global, which a browser package never has.
export const apiAddress = () => process.env.API_ADDRESS;

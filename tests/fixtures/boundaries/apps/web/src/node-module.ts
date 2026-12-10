// Reaches the CommonJS loader of Node.js, which the website never has.
export const load = () => module.require("node:fs");

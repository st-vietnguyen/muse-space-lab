// Reads a Node.js path from import.meta, which a pure package never has.
export const file = () => import.meta.filename;

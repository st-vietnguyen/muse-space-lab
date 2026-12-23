// Bytes that are no file format, the same on every run: for a reader that must refuse content it cannot recognise.
export const NOISE = Buffer.from(Array.from({ length: 4096 }, (_, index) => (index * 7919 + 13) % 256));

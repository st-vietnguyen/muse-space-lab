// Spec 006 FR-015: asked before the 3D view is shown. Without a context React Three Fiber throws while rendering.
export const canUseWebGl = (): boolean => {
  try {
    const context = document.createElement("canvas").getContext("webgl2");
    // Browsers drop the oldest context once about 16 are open, so the probe gives its own up at once.
    context?.getExtension("WEBGL_lose_context")?.loseContext();
    return context !== null;
  } catch {
    return false;
  }
};

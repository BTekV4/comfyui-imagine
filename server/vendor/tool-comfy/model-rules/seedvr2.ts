/**
 * The operational note of the SeedVR2 upscale graphs. They take no prompt:
 * the guide tells the writer what the model is for.
 * @module tool-comfy/model-rules/seedvr2
 */

export const SEEDVR2_RULES = `SeedVR2 — upscale and restoration (no prompt)

- SeedVR2 raises the resolution of a photo or a clip and restores its detail; it takes no text prompt.
- Use it to sharpen and enlarge an existing file. Never promise it changes the content, the style or what is in the picture: that is an edit, not an upscale.
- A larger target side costs more time and memory; pick the smallest side the user asked for.`

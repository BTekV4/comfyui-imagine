/**
 * The operational note of the BiRefNet background-removal graph (no prompt).
 * @module tool-comfy/model-rules/birefnet
 */

export const BIREFNET_RULES = `BiRefNet — remove the background (no prompt)

- BiRefNet cuts the subject out of a photo; it takes no text prompt.
- Use it when the user wants the background gone or a cut-out of the subject. It does not replace the background: that is an edit or a swap.
- The result keeps the subject's pixels; say what was removed, never that the picture was redrawn.`

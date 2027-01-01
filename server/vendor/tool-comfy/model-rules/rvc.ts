/**
 * The operational note of the RVC voice-change graphs (no prompt).
 * @module tool-comfy/model-rules/rvc
 */

export const RVC_RULES = `RVC — change the voice (no prompt)

- RVC re-sings an existing track with another voice; it takes no text prompt.
- Use it when the user asks to change the voice or re-sing a track or a clip's soundtrack. It does not write new words or a new song: that is music generation.
- The voice comes from the studio's installed voices, by its exact name; the pitch shifts the voice in semitones (negative is lower).`

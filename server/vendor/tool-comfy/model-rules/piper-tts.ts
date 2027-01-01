/**
 * The operational note of the speech graphs: they read a text aloud, and the
 * text is the user's own words (no prompt rewriting).
 * @module tool-comfy/model-rules/piper-tts
 */

export const PIPER_RULES = `Piper — read a text aloud (the text is the prompt)

- The text is read as written: never rewrite, translate, shorten or embellish what the user asked to be read.
- Keep punctuation and the user's language: they decide the pauses and the pronunciation.
- The voice is the studio's own; it is not a choice the prompt makes.`

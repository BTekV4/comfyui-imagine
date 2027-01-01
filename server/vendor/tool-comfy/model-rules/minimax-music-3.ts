/**
 * The guide of the MiniMax Music 3 family: its two inputs (a structured
 * caption and a tagged lyric sheet) and how the writer fills them.
 * @module tool-comfy/model-rules/minimax-music-3
 */

export const MINIMAX_MUSIC_3_RULES = `MiniMax Music 3 — how to write the song prompt

- The model takes two texts: a caption and the lyrics. Neither is ordinary prose.
- The caption is written in English (the song language stays in the lyrics) in three sections, one paragraph each: Global Metadata (genre and subgenre, BPM, key, mood, listening context, how the production sounds); Vocal Details (the voice — timbre, register, sex, technique — how it pronounces, backing vocals and harmonies, how forward it sits in the mix; always ask for clear diction and every word understandable, never whispered or mumbled); Arrangement (the instruments and what each does, then section by section what comes in and what drops out). Be concrete; no empty words ("beautiful", "epic"); no real artist names.
- The lyrics carry the section tags on a line of their own: [Intro] [Verse] [Pre-Chorus] [Chorus] [Post-Chorus] [Bridge] [Instrumental] [Solo] [Outro]. They are the only structure the model follows: without them it sings one flat stream. One short sung line per row; a returning chorus is written out every time; only words to sing, no stage directions or notes other than the tags.
- The user's words are theirs: never change, translate, drop or add a sung line. When the user gave no words, decide whether the track is an instrumental (only when the request says so or can only mean that) and otherwise write the whole song in the language of the request.
- "seconds" is a ceiling, not a target: the code cuts the track hard there when the model does not close by itself. Size it from the words at about 2–3 words per second (more in rap), plus intro, outro, instrumental sections and 5–10 seconds of margin. With no words, 60 seconds.`

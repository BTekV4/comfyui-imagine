/**
 * The guide of the MiniMax H3 family (image-to-video, continuation, loop and
 * chained scenes). It collects the rules the clip's prompt is written by, so
 * the vision pass reads them from a written guide instead of from code.
 * @module tool-comfy/model-rules/minimax-h3
 */

export const MINIMAX_H3_RULES = `MiniMax H3 — how to write the video prompt

- Write the prompt in English, whatever language the request is in: it is the language H3 was trained on. Only words spoken or sung stay in their original language.
- H3 reads a structured prompt with four fields: integrated_multimodal_description (one block per shot, opened by [Shot 1]), overall_soundscape and non_diegetic_music.
- The description opens with the MANDATORY ANCHOR, one or two sentences: who is in the picture and what they look like (hair with its colour, the eyes), ONE GARMENT PER ITEM with its colour and material, the key objects and where they are. The anchor comes BEFORE the actions and is never skipped: without it the model reinvents face, hair and clothes.
- After the anchor write only what changes — do not restate the rest of the frame: two or three actions with a physically plausible rhythm and one outcome, and one or two camera movements (Push In, Pull Out, Pan, Truck, Tilt, Pedestal, Arc, Tracking, Static, Zoom, Roll, Shake, POV) with an amplitude and a speed. The description must cover exactly the clip's length in seconds. Prefer concrete details to abstract words ("cinematic", "beautiful").
- H3 samples at cfg 1 and has no negative branch: never write a prohibition about audio ("no singing", "no voices", "no dialogue"). Describe only what is heard: ambience and physical sounds in overall_soundscape, the instruments in non_diegetic_music. Voices are kept out by leaving their lines out.
- A loop: the photo is the REFERENCE, the camera is locked off, one clear subject does one continuous or cyclic motion in one spot, the motion stays in one moment with nothing used up or accumulating, light and sound stable; close with "Continuous, smooth, unbroken motion throughout."
- A continuation: open by holding the same framing for the first two seconds, one anchor sentence, no cut, one camera movement, and copy the soundscape and music of the clip being continued word for word.
- A chain of scenes: one continuous take cut into consecutive scenes; split the request across the scenes in time order and repeat nothing; each scene covers its own length, and scenes after the first open with the continuation sentence.
- Keep the user's own adjectives and the intensity they ask for: in the request they may be "erotico", "sensuale", "sexy"; in the English prompt they become erotic, sensual or sexy, with concrete visible body motion that shows them, never neutral breathing or camera drift alone.`

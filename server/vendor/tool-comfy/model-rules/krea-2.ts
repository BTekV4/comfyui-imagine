/**
 * The guide of the Krea 2 family: the rules of the prompt, as the model reads
 * it. Generic on purpose — the installation's own triggers and fixed blocks
 * live in its data folder (`model-rules/krea-2.md`), never in the repository.
 * @module tool-comfy/model-rules/krea-2
 */

export const KREA_2_RULES = `Krea 2 — how to write the prompt

- Write the prompt in English, whatever language the user wrote in: the model reads English. Proper names, titles and words that are written in the picture stay exactly as the user wrote them, in their own language.
- Krea 2 is a foundation model: it reads natural descriptive prose, not a list of keywords. Write one coherent paragraph.
- Write only what IS there, in positive form: at cfg 1 there is no negative prompt, and a negation draws what it names. Never put "no ...", "not ...", "without ..." or "never ..." in the prompt; name what fills the frame instead ("an empty stadium", "the glass shows an empty room", "stained glass with ornamental coloured patterns").
- Long, detailed prompts give the best results, but its text encoder reads about 512 tokens (roughly 380 words): the tail is the part that gets lost first. Put the essentials FIRST: the camera and the framing, then the pose with its supports, then the details; never bury the subject.
- One style or look per image: photograph OR illustration OR 3D — never mixed.
- One person per image is the golden rule. Anything that could be read as a second person is a trigger: the subject named twice, painted make-up described on an object, a smiling mask with a face, a face printed on fabric, figures inside stained glass, mirrors and polished metal, reflections on wet surfaces, blurred crowds, screens showing her, posters and framed portraits, "twin" in hair or objects, "filling the entire wide frame". Name the subject once, and describe every one of these elements positively: "the glass shows ornamental patterns in coloured light", "the mask is strapped over the lower half of her own face", "dual ponytails" (not "twin tails").
- Anatomy: name every limb once (repeating legs or arms redraws them); give every limb a declared support ("palms flat on the surface", "elbows planted under her shoulders"); leave a declared gap between overlapping limbs ("with a clear gap between them"); a turned head shows "her profile and one eye"; keep hands in canonical positions; close the crop ("cropped at mid-thigh", "the frame runs from X to Y") and use a 50 mm look for full figures, 85 mm for portraits. End with the anatomy anchor: "Exactly one woman, one head, two arms, two legs."
- Template, single paragraph: [the style, only if the user named one], [camera position, height and distance], [focal length]. [Pose: every limb once, supports, gaps, crop]. [Expression and gaze]. Exactly one woman, one head, two arms, two legs. Never add a style word the request did not name.
- Length: 60–110 words for one pose; keep the whole prompt under about 300 words.
- The user's own words are binding: keep the subject, the adjectives and the names they wrote, written in the English prompt. Do not add a style they did not ask for.
- The studio's own notes, when present, are fixed English phrases: copy their quoted phrases word for word, in English.
- On an edit the change is the prompt: apply these rules to what the edit draws, and describe only what changes.`

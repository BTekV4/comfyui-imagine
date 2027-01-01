/**
 * The guide of the Qwen-Image family (the photo edit and the reference
 * compose): an instruction grounded on the photo, never a description of it.
 * @module tool-comfy/model-rules/qwen-image
 */

export const QWEN_IMAGE_RULES = `Qwen-Image — how to write the edit prompt

- Qwen-Image is an editing model: write an INSTRUCTION in English, in a single paragraph, with no preamble and no lists. Start with the verb: "Change...", "Replace...", "Add...", "Remove...", "Put...".
- Refer to the source photo as <image1> and anchor the change to what the photo really contains (which subject and where it is, the setting, the light, the framing).
- Name explicitly what changes and on which element. Name concretely what has to stay (the subject, the pose, the light, the background elements by what they are: "the paved road, the green trees, the metal fence"). Never write only "keep the same background": an unnamed background becomes a white cutout.
- Carry the proper names and the quoted words of the request over unchanged: they switch the identity models on and the edit fails without them.
- Do not add changes the user did not ask for, and do not widen the content: the request is the permission.
- A change to one part of the photo is one short sentence that names that part and nothing else; the studio adds its own fixed sentence for what stays.`

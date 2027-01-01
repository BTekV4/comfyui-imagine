# The written rules of each model

Every model family the studio runs has a written guide for its prompt, kept
with the code in `server/vendor/tool-comfy/model-rules/`. The guides are data,
not code: a prompt-writing pass reads the guide of the model it is writing
for, and the agent reads the guides of the graphs it can run.

The guides ask for the prompt in English whatever language the user wrote in:
proper names, titles and words written in the picture stay exactly as the user
wrote them. The guides whose model samples at cfg 1 (Krea 2, MiniMax H3) ask
for positive form only — a negation names the thing it wants kept out. The
agent instruction (rule 1) and `englishPromptRefusal` in `agent-tools.ts` say
the same, so a prompt written in Italian is refused instead of running.

## Which family a graph draws with

`familyOfGraph` reads the model files the graph's loaders name (`unet_name`,
`ckpt_name`, `bg_removal_name`, an RVC voice, an Imagine text-to-speech node)
and answers the family key: `krea-2`, `minimax-h3`, `minimax-music-3`,
`qwen-image`, `flux-3-klein`, `seedvr2`, `relayvsr`, `birefnet`, `rvc`,
`pixal3d`, `piper-tts`. A graph whose model is not recognised has no guide and
its prompt is written the way it was before.

## Where the guides are read

- **The agent instruction** gets the guide of every family it can run — the
  generation graph, the edit graph and the personal cards, one guide per
  family (`modelRuleNotes` in `agent-tools.ts`).
- **The edit prompt pass** gets the guide of the editing family that has one
  (Qwen-Image 2.1), chosen from the graph that will run the edit
  (`writeEditPrompt`, given the workflow's graph by `run-job.ts`). A local
  edit keeps its own short instruction: naming what must stay is what redraws
  the whole photo there. Krea 2 region edits run on the studio's edit
  instruction; the Krea 2 guide is for drawing a new picture.
- **The clip prompt pass** gets the MiniMax H3 guide (a clip, a loop, a
  continuation, a chain of scenes).
- **The song pass** gets the MiniMax Music 3 guide.

The families that take no prompt (SeedVR2, RelayVSR, BiRefNet, RVC, Pixal3D,
Piper) have a short operational note instead, so the agent knows what the
model is for.

## The studio's own notes

A guide ships generic. What one installation learned on its own pictures —
its characters, its fixed blocks, its verified triggers — stays out of the
repository: it is filed in the studio's data folder as
`<data>/comfy/model-rules/<slug>.md` (for example `krea-2.md`). The text is
appended to the built-in guide under `STUDIO NOTES FOR THIS INSTALLATION`, so
the prompt writer follows both. A missing or empty file is simply nothing: the
built-in guide is used alone.

## Lessons from the checks

`model-lessons.ts` records the faults the edit check (`verifyEdit`) finds,
by kind: identical to the source, the change did not land, written text lost,
a subject, framing, style or format changed, an element missing, something
unrequested added. A fault seen twice becomes a lesson shown to the agent and
to the edit prompt writer; three clean checks in a row retire it; a fault seen
once and never confirmed expires after thirty days. Only the verdict counts,
never the model's own words. The state is filed in
`<data>/comfy/edit-lessons.json`.

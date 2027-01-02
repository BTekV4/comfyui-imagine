# Changelog

Notable changes, newest first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project's
versions follow [semantic versioning](https://semver.org/).

## Unreleased

## 0.5.7 — 2027-01-02

This release adds covers of a song and 3D models from photos, writes the words
of a song asked for without them, starts every run on the quality recipe, and
tidies the settings, the chat and the workflow panels.

### Added

- **A question about a past run gets an answer, not a run.** The chat no longer
  queues a generation to answer "dimmi lora pesi e il prompt che hai usato":
  a line that asks what an earlier run used (workflow, LoRA, prompt) is answered
  from what the studio already records, and the queuing tools are refused for
  it. When a tool refuses a prompt, the refusal names the words it matched, and
  the agent instruction says to report that reason instead of inventing one.
- **A written guide for each model's prompt.** The rules the prompt-writing
  passes and the agent follow are now per model family, written in
  `server/vendor/tool-comfy/model-rules/` (Krea 2, MiniMax H3, MiniMax Music 3,
  Qwen-Image 2.1, FLUX.3 Klein, and operational notes for the models that take
  no prompt), read by the family the graph's loaders name. A studio can file
  its own notes in `<data>/comfy/model-rules/<slug>.md`: they are appended to
  the built-in guide and stay out of the repository. The agent instruction
  shows the guides of the graphs it can run; the edit, clip and song prompt
  passes read the guide of their model (docs/model-rules.md).
- **Lessons from the edit checks.** The faults the vision check finds
  (`verifyEdit`) are counted by kind. A fault seen twice becomes a lesson the
  agent and the edit prompt writer read; three clean checks retire it. Only
  the verdict counts, never the model's own words (model-lessons.ts).
- **Cover a song.** A new card under Audio keeps the melody of a track and
  performs it again in another style: SheetSage2 writes the melody down,
  [ACE Music](https://acemusic.ai) v1 Flash arranges it and YuE2 performs it.
  It starts from an audio file or a clip, lasts as long as the song, and sings
  the words pasted in, or plays them when there are none. Also from the chat
  and over MCP (`imagine_cover_song`). It needs ComfyUI 0.50 and the
  `coverSong` entry in `config.yaml`.
- **Photo to 3D.** A new card in "New generation" turns a photo of an object or
  a character into a textured 3D model (`.glb`), with Pixal3D on ComfyUI's own
  nodes. Photos of its left, back and right are optional and are followed when
  given; "Fine detail" trades a few minutes for finer shapes and 4K textures.
  The model turns in the viewer, shows its own picture on the canvas, in the
  Media page and in the Trash, and can be asked for in the chat and through the
  MCP (`model3d`). A `.glb` can be uploaded too. Needs the new `createModel` and
  `createModelViews` entries of `config.example.yaml`, and about 15 GB of weights
  the setup check downloads (5.6 GB more for several sides).

### Changed

- **Prompts are written in English, in positive form.** Every prompt the studio
  writes for a model is now in English whatever language the user wrote in,
  with proper names, titles and words written in the picture kept exactly as
  the user wrote them: the agent instruction (rule 1), the classic reading
  instruction, the edit, clip and song passes. A prompt returned in Italian is
  refused with "write it in English" instead of running. The Krea 2 guide and
  the MiniMax H3 guide say the same, and the Krea 2 guide asks for positive
  form only: at cfg 1 there is no negative prompt and a negation names the
  thing it wants kept out. This also ends the mixed prompt the studio's notes
  produced (an Italian prompt with an English closing). The edit "più X" steps
  add their phrase in English too.
- **The default recipe is «Qualità».** A run that names no quality and no speed
  now uses the high recipe when the deployment has one (a card's
  `graph_quality.json`, the entry's `pathHigh`, `steps.high` or `highInputs`):
  for Krea 2 the 8-step teacher graph without the 3-step distillation LoRA. The
  fast recipe is chosen by name (`quality: 'standard'`, `speed: 'fast'`). The
  composer, the card panels, the chat agent's tools, the classic reading and
  the MCP all start on Qualità.
- **The model's thinking stays folded while it is being written.** The chat
  shows one "Thinking" line to press, as it already did under a finished
  answer, instead of the text running by.
- **The model's answers are drawn, not shown as typed.** The chat reads the
  Markdown a model writes: headings, bold, italics, code, lists, tables, quotes
  and links. The user's lines sit on the right, as wide as they need.
- **Settings in rows.** What a setting is on the left, its control on the
  right, in a centred column; «Apply» appears when there is something to apply.
- **The workflow panels.** They start at the top of the page, the upload boxes
  of a row line up, a yes-or-no is a switch, and the run bar stays at the foot.
  On a phone the fields come before the notes.
- **"New generation" is separated by type of workflow.** The cards are in
  sections — Images, Video, Audio and the user's own workflows — and the chips
  keep one type, 3D included. They replace Photo, People, Product and Graphics.

### Fixed

- **An anti-nudity sentence is no longer falsified as nudity.** The guard that
  keeps a run from adding what the line did not ask for now ignores a negated
  term in its own clause ("Fully clothed, not nude, no nudity", "non nuda,
  nessuna nudità") and bare feet ("piedi nudi", "bare feet"); the refusal names
  the words it matched, so the reply can report the reason instead of guessing.
- The switches in the settings showed no knob, and a LoRA without a
  description was not marked: two selectors were written with escaped quotes.
- A long LoRA name pushed its menu out of the card on a phone.
- **A song asked for without its words is sung.** With no lyrics the track was
  always made as a 60-second instrumental, although the panel says the studio
  writes them. The writing model now writes the lyrics, in the language of the
  request and with their section tags (the chat's model no longer makes up its
  own), and sets the length from them; a request
  for an instrumental, a beat or background music still has no voice. The MCP's
  `imagine_generate_music` does the same when `lyrics` is left out, and makes an
  instrumental when it is empty.
- **A song ends where its words end.** The file was always as long as the
  length planned for it: a song that closed earlier went on with music that
  followed nothing, and one that needed longer was cut. A sung track now lasts
  as long as the model composed it, with some room past the plan.
- **"Upload audio or video" has its spaces.** The button of a slot that takes two
  kinds of file read "audioorvideo".

## 0.5.6 — 2027-01-01

This release adds a 30-day Trash for deleted media and a queue that survives a
restart, gives the MCP server the Trash and the clip tools, arranges the canvas
in rows without holes, and fixes the chat, LoRA edits and slow canvas loading.

### Added

- **30-day Trash for deleted media.** Deleting a file from the canvas, the
  viewer, the Media page or anywhere else in the studio now moves it into
  `<media>/.trash/` on the same disk as the gallery instead of deleting it for
  good. Its project, canvas position, note, written clip prompt and cached
  thumbnails stay with it for 30 full days. The new **Trash** page (rail and
  Media page) lists every entry with its thumbnail and the days left, restores
  one or several files to their project and position (choosing a free name
  instead of overwriting; a project deleted meanwhile is not recreated),
  deletes one permanently or empties the Trash after a confirmation. A file
  still needed by an active Instagram post or story is refused until it leaves
  the queue. The automatic sweep at startup and hourly removes only entries
  whose registry date is readable and at least 30 full days old; a corrupt
  registry, hostile paths and symlinks never delete anything. The question
  before a file moves to the Trash has a "Don't ask again" box, and the Trash
  page turns it back on; permanent deletion always asks. Existing
  installations start with an empty Trash and need no manual step. The Trash
  page and messages ship in English and Italian (`locales/it.json`).
- **The queue survives a restart.** Generations still queued when the server
  stops are kept in `<data>/comfy/queue/` and go back in the queue at startup,
  in the same order and on the same tiles; the one that was rendering starts
  over. They are resumed for 24 hours, and one interrupted three times is
  reported instead of started again. It follows the existing switch in
  Settings, now «Resume interrupted work» (`IMAGINE_RESUME_SWEEP=1`), which
  still also continues music videos.
  When ComfyUI is not there yet, or goes away, the jobs in line wait for it
  instead of failing one after the other.
- **MCP: Trash and clip tools.** `imagine_trash`, `imagine_trash_files` and
  `imagine_restore`; `imagine_trim_video`, `imagine_merge_videos` and
  `imagine_extract_frame`.

### Fixed

- **Canvas keeps new files in rows and snaps Arrange from where tiles are.**
  New files and live job placeholders continue the last row in its free cells
  to the right of the last tile (checking each real cell and the grid gap
  against every saved tile), and start a new row below everything only when
  that row has no room; a board built one file and one Arrange at a time no
  longer collapses into a column. "Arrange in a grid" packs the files without
  holes in the order they are seen now, instead of restoring their old spots,
  and its result is saved through the projects sync.
- **The canvas no longer downloads original pictures to draw its tiles.** On a
  large screen a tile wider than 640 pixels switched to the original file, tens
  of MB for an upscaled still; it now takes a new 1280-pixel cut, and the
  original only when zoomed in past that. Pictures and thumbnails whose URL
  names their version are kept by the browser, so panning or coming back to a
  project draws them without asking the server again. The missing cuts are made
  in the background after the first restart.
- **The chat no longer draws an empty box for a deleted file.** A line shows
  only the files the gallery still has; one restored from the Trash comes back
  to its line.
- **Audio tracks on the canvas are heard again.** A track, such as one made by
  Voice from text, played muted: the board silenced every tile without the
  audio focus, which only clips can take.
- **The chat's buttons are in the bar above it, on every screen.** "Hide the
  chat" was drawn only on the phone and nothing said how to bring the chat
  back. "Clear the chat" and "Hide the chat" now sit over the chat column, and
  "Show the chat" takes their place while it is away.
- **A LoRA that feeds a switch can be removed.** Only inputs named `model` were
  rewired, so taking out a LoRA read by a switch was refused with "broken
  links"; one added in front of a switch now reaches it too.
- **A LoRA edit changes both recipes of a workflow.** Adding, tuning or
  removing a LoRA, from a card or from Settings, touched the fast graph only,
  so a LoRA taken out came back with "Quality". Workflows whose recipes already
  differ stay as they are.
- **An open page no longer reads the whole studio every second.** An unchanged
  gallery was taken for a read still owed, so after opening the Library the page
  asked for the gallery, the queue and the projects again every second until a
  file was added.
- **Behind a proxy that compresses, unchanged lists are not downloaded again.**
  The proxy weakens the version tag and the server did not recognise it. Long
  JSON answers are now compressed by the server itself.
- **The agent keeps the end of an answer.** When a provider closed the stream
  without `[DONE]` and a final newline, the last words, or the last piece of a
  tool call, were lost.
- **A model that was down for a moment gets the agent back.** One failed tool
  check kept the chat on the classic lane until a restart; it is now asked again
  after two minutes.
- **A 5:2 picture keeps its shape** when the agent only changes its resolution;
  it was taken for 21:9.
- **Jobs accepted with "yes" join the project at once**, also when the turn is
  stopped right after.
- **The chat column stays at its narrowest width**, and a narrow window no longer
  overwrites the width chosen on a wide one.
- **Files put back on the canvas keep their new spot** after the next read.
- **Every file can be picked in the tool panels.** They offered the latest 36;
  they now have a search and "Show more".
- **The light looks are named in the page's language** in the chat.
- **The portable Linux package's desktop entry works.** `Imagine.sh` writes it
  where the folder really is, with an icon that exists.
- **Leaving a page while a file is being opened no longer leaks the file.**

### Changed

- **Cut-outs are made when they are asked for.** An analysed photo keeps its
  masks and small previews only; the full-size cut-outs, about 99% of the space,
  are made on download. Those of earlier analyses are still served. An analysis
  is deleted with its photo, when the photo leaves the Trash for good.
- The Docker image no longer carries `node_modules`.
- The Italian and English texts say "provider" where they named one gateway.
- Updated dependencies, with the security fixes of `hono`, `cross-spawn` and
  `tar`.

### Removed

- `POST /comfy-imagine/chat`, replaced by `POST /comfy-imagine/agent`, and
  `PUT /comfy-media/<name>`, the in-place crop. The studio used neither.

## 0.5.5 — 2026-12-29

This release finishes the move of speech to ComfyUI: text to speech and voice
change no longer use an external speech service. It also labels the Voice from
text card with the model that reads it.

### Changed

- **Speech runs on ComfyUI only.** The external OpenAI-shaped speech service
  (`toolComfy.tts`), its speech job and its voice-change path were removed.
  `speak` always runs the `speakText` graph (Piper in the comfyui-imagine
  pack, `workflows/audio_tts_piper_API.json`) and `voice` always runs the RVC
  graph. A deployment whose configuration still carries a `tts` block ignores
  it; an installation without the `speakText` entry says the action is not
  configured instead of calling another service.

### Fixed

- **Voice from text model label.** The workflow cover now reads the
  `ImagineTextToSpeech` node and shows the **Piper** badge, matching the card.

## 0.5.4 — 2026-12-29

This release adds a local text-to-speech workflow to Imagine, a Qwen-Image 2.1
photo edit graph, model labels on the workflow covers, a LoRA inventory read
from ComfyUI, OpenCode provider presets and the copy button in the chat, and
fixes the canvas wheel zoom on scaled Windows displays.

### Added

- **Text to speech on ComfyUI with Piper.** The new `ImagineTextToSpeech` node
  in `comfyui-nodes/comfyui-imagine` reads text aloud locally on CPU (Italian
  `it_IT-paola-medium` and English `en_US-amy-medium` voices, downloaded once
  from Hugging Face into `models/tts/piper`) and the new
  `workflows/audio_tts_piper_API.json` graph saves the MP3. The `speak` action
  now runs that graph when `workflows.speakText` is configured, and only falls
  back to an OpenAI-shaped `toolComfy.tts` service when no graph is present.
  The pack requires `piper-tts` (`comfyui-imagine/requirements.txt`).
- **OpenCode provider presets.** Settings → Assistant now offers OpenCode Zen
  (`https://opencode.ai/zen/v1`) and OpenCode Go
  (`https://opencode.ai/zen/go/v1`), both with the `OPENCODE_API_KEY` hint.
- **Workflow model labels on the home cards.** Each cover in New generation
  shows a small badge with the model its active graph draws with (for example
  Krea 2, Qwen-Image 2.1, MiniMax H3, FLUX.3 Klein, RelayVSR, SeedVR2,
  BiRefNet, RVC, MiniMax Music 3); the model is read from the graph loaders,
  so changing a graph in `config.yaml` changes its label.
- **ComfyUI LoRA inventory in Settings.** The LoRA section now reads the
  installed `LoraLoader` files from ComfyUI (with reload, search and a
  composer count), offers each with a single Add button, and keeps the known
  entries as editable cards with purpose, trigger word and weight.
- **Copy button on every chat bubble.** A message's text can be copied with
  one click; the button shows a check mark for a moment after copying.
- **Qwen-Image 2.1 edit graph.**
  `workflows/comfyui_edit_qwen21_API.json` runs the whole-image edit on
  Qwen-Image 2.1 (25 steps, CFG 1, source in `images.image_1`), and the edit
  prompt writer now names the source `<image1>` and spells out the background
  and elements to keep. Krea 2 remains available for the other edit entries.

### Changed

- **Settings rework.** The tabs are a segmented control, the page has cleaner
  spacing, focused fields and buttons, switches for boolean options, and the
  LoRA section sits after Model. The Workflow tab includes the new
  `speakText` entry.

### Fixed

- **Canvas wheel zoom on scaled displays.** Chromium divides `wheelDeltaY` by
  `devicePixelRatio`, so a mouse notch on Windows at 125% or 150% arrived as
  96 or 80 instead of 120 and was read as a touchpad gesture; the board now
  reconstructs the notch from the display ratio and zooms at the pointer.
- **For existing installations:** copy the updated `comfyui-imagine` folder
  into ComfyUI's `custom_nodes`, run
  `pip install -r comfyui-imagine/requirements.txt`, and add the `speakText`
  entry from `config.example.yaml` to use Voice from text without an external
  speech service.

## 0.5.3 — 2026-12-28

This release makes the chat remember personal-card runs and the whole
conversation, adds Fast and Quality recipes to the Krea 2 cards, and fixes
canvas placeholders to show the format the run was asked for.

### Added

- **Whole-conversation memory and personal-card controls in the chat.** Both
  the classic and agent lanes now receive the whole conversation up to a
  160k-character budget instead of the last eight messages; only the oldest
  turns are dropped, with a note in the instruction. Custom-card runs persist
  their card id, title and controls in file notes, and the chat reads those
  values, exposes each card's closed value lists and batch control, expands
  all-values batches (such as "tutte le pose") server-side even when the model
  lists only a few, inherits the look from the project's previous files by
  mode, and refuses missing or invented combo values instead of silently
  falling back to the graph default. The sentence prompt no longer overwrites
  a card prompt field such as the Lookbook title, and card batches appear as
  one meaningful chat line with their results grouped under a shared batch id.
- **Fast and Quality recipes on Krea 2 cards.** Personal cards can ship a
  second graph (`graph_quality.json`) and `quality: { fast, high }` metadata.
  The card panel shows a Fast · 3 step / Quality · 8 step selector on the five
  Krea 2 cards, and the server loads and selects the quality graph for
  custom, edit and zone-edit runs when `quality: high` is requested.

### Fixed

- **Canvas placeholders follow the chosen format.** Runs started from a
  personal card now send the panel's aspect ratio and resolution as the job
  size, so the live canvas tile takes the requested shape (for example 16:9)
  instead of the default 9:16. The "Generate image/video" preview frame on the
  canvas follows the composer's aspect too.
- The Krea 2 recipe hints now report the real Fast 3-step and Quality 8-step
  values.

## 0.5.2 — 2026-12-27

This release adds the Kitchen int8 attention to the Krea 2 graphs. There are
no UI or model-weight changes; the 0.5.1 installation updates in place.

### Added

- **Kitchen int8 attention (`ModelAttentionBackend`) on the Krea 2 graphs.**
  The 3-step generation, photo edit and zone-edit graphs and the 8-step
  generation quality teacher now route the model through the core Kitchen
  attention backend (`comfy kitchen attention`). Measured on an RTX 3060
  12 GB with the 3-step distillation LoRA: generate 17.1 s to 10.1 s, edit
  42.9 s to 31.4 s, zone edit 29.7 s to 19.1 s, quality teacher 39.1 s to
  28.4 s. Qwen compose and Ricrea fotogramma showed no gain (12.4 s against
  12.3 s; 54.7 s against 41.0 s), and the edit and zone quality teachers were
  left unchanged.

### Changed

- `README.md` and `workflows/README.md` document the Kitchen attention on the
  Krea 2 graphs. The release page now shows this Changelog section, with no
  extra download or setup instructions.

## 0.5.1 — 2026-12-27

The follow-up to 0.5.0: the home page now separates the studio's fixed cards
from the user's own workflows, the fixed cards draw only the shipped covers,
and the graphs get faster recipes measured on a 12 GB card.

### Added

- **Krea 2 3-step distillation.** Generation, first-frame redraw, photo edit
  and zone edit run the 3-step LoRA (`krea2_turbo_3step_rank_64_lora_comfyui`,
  from `lvladikov/Krea2-Turbo-Distill-3step-LoRA`) at 3 steps, cfg 1 and
  euler/simple. Measured at 1080x1920 on an RTX 3060 12 GB: generate 35.3 s
  to 26.4 s, edit 70.1 s to 36.5 s, zone edit 71.4 s to 23.5 s. The 8-step
  teacher with LC Speed Boost stays as the `pathHigh` quality graph
  (`comfyui_generazione_krea2_quality_API.json`, `comfyui_edit_krea2_quality_API.json`,
  `comfyui_edit_krea2_region_quality_API.json`).
- **MiniMax H3 image-to-video quality recipe on pi-H3 1.5 4-step DWD.** The
  quality graph now runs the 4-step DWD adapter instead of the Pika full
  6-step LoRA: 80 s against 128-134 s at 864x480 for 5 s, with frames close
  to the teacher and audio kept. The fast recipe stays pi-H3 2-step; loop,
  extend and song keep their Pika recipes. `config.example.yaml` writes the
  two overrides (`dwd:adapter` adapter name and `dwd:sched` steps) in
  `highInputs`, and the merged i2v graph no longer carries the unused Pika
  branch.
- **Regenerate detail: 3D latent upscaler and Sol-H3-VAE.** The refiner
  lifts the latent with the 3D latent upscaler and decodes with the
  non-causal `minimax_h3_sol_vae_int8_convrot`: 468 s to 314 s at 1088x1920,
  peak 11.6 GB VRAM.
- **Relight runs ForecastCache.** The FLUX.3 Klein graph adds ComfyUI's
  `ForecastCache` on its 16-step schedule: 98 s to 50.5 s, visually
  unchanged.
- **Compose uses the viggle sigma schedule and QwenImage21Cache.** The graph
  runs the 6-step shifted sigma schedule with `euler` and `BasicGuider`
  instead of a plain KSampler scheduler, and caches the text/reference prefix
  with `QwenImage21Cache` at int8: 15.2 s to 13.1 s warm. The entry now pins
  the seed node (`noise.noise_seed`).
- **Manifest weights.** The comfyui-imagine manifest adds the Krea 3-step
  LoRA, the pi-H3 1.5 4-step DWD adapter and the Sol-H3-VAE int8.
- **README refresh.** The README reflects 0.5.0 and thanks OpenCode and
  Hermes; `workflows/README.md` documents the new recipes and the ComfyUI
  0.50 requirement (`ForecastCache`, beyond 0.48 for RelayVSR and Spark).

### Changed

- **The home page separates fixed cards and personal workflows.** On «Nuova
  generazione» the studio's flow cards and ready-made models are one block
  and the user's workflows another, with a 1 px hairline between them
  (`splitHome` in `home-groups.ts`). Chip filters keep their own two blocks
  and the line is absent when no personal card matches.
- **Fixed cards draw only repository covers.** The personal cover override
  for fixed cards is gone: Settings → Workflows no longer has the cover
  picker, the `/comfy-cover` and `/comfy-cover-info` routes and the
  `<data>/covers` override in the static file service are removed, and the
  README section on home covers is dropped. Custom workflows keep their own
  covers (`/comfy-custom-cover`).

### Fixed

- **Compose with references uploads its second photo.** The reference image
  now reaches the graph's second `LoadImage` (`lastImageNodeId`); it stayed
  at the placeholder `2.png` and failed ComfyUI validation.

## 0.5.0 — 2026-12-27

The release where the studio's graphs fit a 12 GB card and 32 GB of RAM and
run faster: the MiniMax H3 clips get the pi-H3 DWD 2-step recipe and Spark
attention, Krea 2 and its edit get LC Speed Boost, upscaling moves to
RelayVSR, the detail pass lifts with the 2D latent upscaler, and the chat
keeps the words the user wrote.

### Added

- **One place to pick what to send.** The composer's "+" opens a media panel:
  **Creations** (what the studio drew, newest first) and **Uploads** (what came
  in through the upload route), both searched with the Media page's own index,
  a click per file, and a removable thumbnail above the field for each one.
  **Upload media** takes files from the disk or a drop on the panel. On a phone
  the panel is a sheet and the two lists become one row of tabs.
- `MAX_STAGED_FILES` in `shared/imagine-chat.ts`: the composer's ceiling and
  the number of runs one written line may queue, from one number.
- **Faster image-to-video: the pi-H3 DWD 2-step recipe.** `createVideo` and
  `recreateVideo` run the pi-H3 2-step adapter (`Load LakonLab Adapter`), the
  `pi-Flow Scheduler` at 2 steps (`euler`) and `DWD Decode` for the pixels
  (no VAE decode pass) on the fast recipe, with `BlockSparseAttention`
  (spark-attn, 20%) and the Comfy Kitchen dense backend. The quality recipe
  keeps the Pika full LoRA, `lcm` and the 6-step `pika:sigmas` list, and adds
  Spark. Measured on an RTX 3060 12 GB, 73 frames at 0.9 MP: 149 s to 72 s.
- **Spark attention across the H3 graphs.** `loopVideo`, `extendVideo` and
  `videoOnSong` add the Spark pair (`BlockSparseAttention` and
  `ModelAttentionBackend`, Comfy Kitchen) after the Pika LoRA; the five
  object-swap and two character-swap graphs add it before their low-VRAM
  chain; the three chained graphs (`i2v_chain`, `loop_chain`, `extend_chain`)
  add it after the Pika LoRA.
- **LC Speed Boost on Krea 2.** `generateImage`, `recreateFrame` and
  `editImage` sample with the LC123 pack's `LCSpeedBoostKSampler`: layout
  steps at half size, then full size (`grow_at_step` 4). Measured at 1080x1920
  and 8 steps: 40 s to 27 s for a still, 140 s to 46 s for the edit. The zone
  edit keeps its sampler: LC Speed Boost switches itself off on inpaint masks.
- **Qwen-Image 2.1 compose in 6 steps.** `composeRefs` runs the viggle turbo
  LoRA (`Qwen-Image-2.1-viggle-turbo-v0.3-6step-lora-r128`) at 6 steps and
  cfg 1 (measured at 0.9 MP: 99 s to 17 s).
- **RelayVSR upscaling.** `upscaleImage` uses RelayVSR x4 (input scaled to
  0.6 MP, output about 9.6 MP) and `upscaleVideo` uses RelayVSR x2 (short side
  scaled to 540, output 1080). SeedVR2 stays for long videos
  (`upscaleVideoLong`) and as an alternative graph.
- **The comfyui-imagine manifest ships the new packs and weights**: the LC123
  and pi-Flow node packs (GitHub commits pinned with tree hashes), the pi-H3
  2-step DWD adapter, the viggle Qwen turbo LoRA, the RelayVSR x4/x2 models
  and Flash VAEs, and the 2D MiniMax H3 latent upscaler, now used by
  `regenerateDetail` instead of the 3D convolution.
- **A demo in motion, issue forms and Discussions.** `docs/assets/demo.webp`
  shows six recipes in motion under the README hero, with "When it is not for
  you" and "Requests, ideas and help" sections; three issue forms (bug, idea,
  model or workflow) route questions to Discussions; the ComfyUI pack carries
  the metadata the Comfy Registry asks for (classifiers, icon, links,
  `requires-comfyui`).
- **A switch for the comment notice.** `notifyComments` (Settings → Instagram,
  on unless turned off) silences the round-up of comments left alone (spam,
  offensive, questions without a reply) while the pass keeps reading,
  answering and liking.

### Changed

- **The swap graphs fit 32 GB of RAM and 12 GB at 1080p.** They unload the 8B
  describer and SAM 3 before H3 conditioning and free the 32B text encoder
  before sampling (`VRAM_Debug`, `H3FreeTextEncoder`), and route the model
  through `MiniMaxChunkFeedForward` (4 chunks) and `MiniMaxLowVRAMAttention`
  (4 head chunks). The detail regeneration graph frees the H3 text encoder
  before sampling; the long-video SeedVR2 upscale lowers its block from 241 to
  81 frames (a 690-frame 1080p clip was OOM-killed on 32 GB RAM at 241, and a
  121-frame block peaked at 23.5 GB RAM and 11.3 GB VRAM), and clips up to 5 s
  use the one-pass upscale instead of 10 s.
- **The chat keeps the user's own adjectives.** Rule 12 of the agent
  instruction, and a binding line on every clip prompt instruction (video,
  extend, loop, chain), keep words such as «erotico», «sensuale» and «sexy» in
  the prompt and turn them into concrete body motion instead of neutral
  movements; «più X» pushes X further than the last attempt. The guard against
  unrequested nudity is unchanged.
- **A still asked as a resolution lands on that frame.** The custom image
  workflow's ResolutionSelector budget is sent in mebipixels
  (`selectorMegapixels`) instead of decimal megapixels, so a 9:16 1440p still
  comes back 1440x2560 rather than 1472x2624.

### Fixed

- **The media panel's tiles stayed square with hundreds of files.** The grid
  rows were sized by `align-items: stretch`, so as soon as the tiles outgrew
  the panel every row came out as tall as the gap and the pictures were
  "squashed" strips; the rows now follow each tile's own height, and the grid
  scrolls inside the panel, whose height stays inside the window. The list is
  drawn a page at a time (60 tiles, grown by the scroll or by "Show more")
  instead of laying out the whole gallery before the first tile is seen.
- **The song workflow runs with Motion Context again.** Its inputs carry
  `hold`, `geiru_drop` and `sound_release` and read the reference conditioning
  directly; the audio-only `MiniMaxH3AddGuide` the H3 payload cannot carry
  with reference audio is gone.

## 0.4.1 — 2026-11-21

The release where the chat keeps to what was asked: every run is built from a
spec, the result is checked against it and against the source, and the reply
says what the check saw. The chat reads inside a graph, but the LoRAs stay the
owner's.

### Added

- **The agent reads inside a graph.** `inspect_workflow` and the instruction
  carry each LoRA with its weight and the word that switches it on, the
  sampler values, the frame and whether the graph takes a picture in.
  `generate_image` and `run_card` take `tweaks`, values for one run, checked
  like a settings edit.
- **A spec for every run.** Generate, edit and card runs say what changes,
  what has to stay (framing, visible text, subjects, style, format) and how
  far a "more" goes: one step.
- **A check against the source.** An edit is compared with its source by the
  vision pass: what stayed, what went missing, what was added, which text is
  there.
- **One state per picture.** A "more X" starts from the last accepted state
  with the smallest change, failed combinations are remembered and not run
  again, and a local fault is fixed on its own spot.
- **A LoRA catalog the owner writes.** Settings list each LoRA's purpose,
  trigger word and weight; the chat reads it, the repository carries none.
- **A style reference on a generation graph.** `dropRefBranch` puts the
  sampler back on the graph's own text encode when no reference is given.
- `run_card` takes a `count`, and a batch speaks once, as its files land.

### Changed

- The LoRAs are the owner's: `tweaks` refuse any LoRA weight, file or switch.
- A run never adds nudity or explicit content the line did not ask for.
- The reply is held to the vision pass: what the check reported is said, never
  denied. At most three attempts per request, a repeated result counts as a
  failure, and the reply says what is still missing.
- A name the user wrote is kept whole in the prompt.
- A turn gets the run budget its line asks for, up to ten pictures.

### Fixed

- The README install line reads the latest version instead of a fixed tarball.
- A run joins its project as soon as it is queued, so an interrupted turn no
  longer loses a batch.
- The style comes from the references and the words, not from the word "foto".

## 0.4.0 — 2026-11-20

The release where the chat does the work itself: it calls the studio's tools,
checks what they made against the request, and says what is still running. The
vision pass stops guessing numbers the file already knows, and a requested
length is the length that is rendered.

### Added

- **An agent chat with tools, not one fixed reading.** A project's chat can
  queue a still, edit one, remove a mark, look at a file, read the project and
  check a run; it also renders a clip from a picture, a continuation, a loop, a
  story, music, speech, a voice change, an upscale and a personal card. The
  exact same paths the page uses are behind the tools, so an agent run is an
  ordinary job on the board and can be cancelled from the gallery.
- **The agent reaches every studio action.** `run_action` carries object swap,
  character swap, recreate, relight, compose, background removal, redo, resume,
  `scanFrame`, regenerate and personal cards, with the action's own fields as
  the page sends them. Dedicated tools exist where one reads better.
- **Expensive work asks first.** A clip longer than fifteen seconds, a story,
  music, a montage, a personal card and a 4K upscale stop before they start:
  the turn ends with a Yes/No card, nothing is queued and nothing is cancelled
  until the answer, and the yes resumes the same turn. `cancel_job` only ever
  proposes; the user's yes is what stops the run. The limit is shown in
  Settings.
- **The agent looks before it claims.** A finished run returns each file with
  its real width, height, ratio and duration, and a `mismatch` when the shape
  or the length is not what was asked. The `look` tool answers one targeted
  question and carries the file's measured numbers.
- **A repeatable bench for the agent chat.** `scripts/agent-bench.mjs` starts a
  studio of its own (port 3091, its own data root, media folder, settings and
  IOPaint plugin), records the model's tool calls through a small proxy, draws
  neutral fixtures, runs fifteen Italian requests against a real model and
  ComfyUI, and writes a Markdown and a JSON report with the real measurements,
  the reply language, timings, errors and automatic checks.
- **Writing, a logo and a watermark go straight to the masked eraser.** The
  written lane recognises the request and runs «Remove object» (IOPaint's LaMa)
  instead of a remix: nothing else redraws the photo around it. The zone is
  found by the vision model, and the mask is grown and softened so the fill does
  not leave the halo a hard edge leaves. It is a host edit, not a graph: no job
  is queued.
- **A named thing becomes the zone.** "Make the leather bag dark" is grounded
  on the photo, with the file's own description, so the word the user used
  ("la borsa") is matched to what is really there ("the red handbag") before a
  box is drawn. When a SAM 3 mask is available the zone is cut along the
  object's own outline, not the rectangle around it.
- **A track can be laid over a clip** (`addAudio`, chat and MCP): the clip
  decides the length, the picture is copied and never re-rendered, and the
  original files stay.
- **MCP audio tools**: `imagine_generate_music`, `imagine_speak`,
  `imagine_change_voice` and `imagine_add_audio`, with the same actions the
  chat queues.

### Changed

- **Zones follow the object, not its box.** A grounded edit or erasure cuts the
  SAM 3 mask when the studio can segment the thing, so a rectangle's background
  is no longer regenerated around it. A rectangle the user painted stays a
  rectangle.
- **Durations are real.** A length off the video ladder takes the next rung up,
  a chained video renders at the frame its ladder step asks for, and one past
  the longest single clip runs as a chain at the length asked for instead of
  falling back to ten seconds. A music request keeps its length too: the graph's
  `max_duration` is only a cap, so the requested length is written on the empty
  latent that actually fixes the audio.
- **The vision pass is sober.** Its instruction carries the file's measured
  width, height, ratio and duration and says those are the only truth for size
  and shape. It is told not to estimate dimensions, counts, colours, written
  text, marks or objects it cannot see plainly, and to say when something is not
  clearly visible. The description stays; the invented numbers go.
- **An image edit keeps the photo's own shape.** The Krea 2 edit graphs measure
  the photo they are given; the written lane no longer sends a studio canvas for
  a remix, so a 4:5 photo no longer comes back on a studio ratio with its
  composition cropped. A ratio the user really names ("falla quadrata") still
  travels, and a resolution without a shape keeps the source's shape.
- **The prompt is the user's words; the studio's orders are arguments.** The
  drawn prompt keeps the subject, the adjectives and the language the user
  wrote, and leaves out "modifica", "9:16", "1080p", "tre foto", "16 secondi"
  and the talk around them. Those choices go in `aspect`, `resolution`, `count`
  and `seconds`; one the user made and the model drops is recovered from the
  line, and one the model invents is refused.
- **The agent's reply is in the interface's language.** Every tool result says
  which language the reply is written in; a reply in another language is sent
  back once, with no tools, to be rewritten. A reply carrying a foreign script
  is caught even when the rest of the sentence is Italian.
- **The written lane carries the composer's controls.** A sentence can ask for
  the «Quality» pill (`quality: "high"` for a photo, `speed: "slow"` for a
  clip), an upscale target (`upscaleTo`, on the ladder of the file's kind), and
  a precise edit's zone (`region`, fractions of the photo, the rest left
  untouched). Until now those choices only existed as buttons.
- **Personal cards are runnable from the chat.** The workflow inventory carries
  every uploaded card with its id, title, description and exposed inputs; a
  sentence runs one with `action: "custom"`, `customWorkflowId` and
  `customFields` keyed `<node>.<field>`, exactly as the MCP's `custom` action
  does. A configured entry that points at a card is shown by its title and
  description instead of the UUID.
- **Every workflow entry accepts a `description`** — when to use it, in one
  line — shown in Settings → Workflows and given to the written lane, which had
  been choosing a graph from its title alone. `config.example.yaml` describes
  all of them.
- **The graph second pass is given the node facts**: a combo's closed list (the
  LoRAs, checkpoints and models this installation really has), a number's
  bounds and step, and the pins that no longer resolve. A closed list is
  filtered by the sentence, and always keeps the value the input holds now.
- **The workflow gateway opens only on an explicit request.** A model that
  names a graph behind an ordinary request ("fammi una foto") no longer turns
  the sentence into a graph question, and a sentence that asks for a run *and*
  about a graph keeps its intents beside the proposal instead of losing them.
- **An edit that changed nothing is reported.** When a remix delivers the photo
  it started from, the job carries a notice saying so, instead of the same
  picture landing on the board with no word.

### Fixed

- **A music request keeps the length it asked for.** MiniMax Music 3's
  `max_duration` is a cap, not a fixed length, and the empty latent was linked
  to the encoder's own choice: a 30 s request came back 17.9 s or 21.9 s. The
  requested length is now written on the latent too; 15, 30 and 60 s render at
  15.02, 30.01 and 60.03 s.
- **The agent recovers a count and a length the model drops.** "Tre foto" and
  "un video di 16 secondi" were said in the reply and missing from the call;
  the studio now reads them from the user's line, as it already did for a
  ratio and a resolution. The length is also what drives the confirmation.
- **A translated prompt is replaced, not accepted.** A model that writes the
  drawing prompt in a language the user did not use gets the user's own line
  instead: the work runs, in the right words, instead of stopping to ask.
- **A run waiting for an install is never called "running".** The tool result
  says `setup-needed`, names the missing packs or models, and the reply points
  at the Install button. A run that ended in error says what failed, and an
  empty reply is never saved.
- **A graph this deployment does not configure is said in the chat**, before a
  job exists, instead of failing after the queue. A card whose graph does not
  load is reported the same way.
- **A change the node would refuse is refused by the plan**: a combo value off
  its closed list and a number outside its bounds are reported with the values
  that would work, and a measure is snapped to the node's own multiple.
- **The relight instruction is subject-neutral** and writes the provider the
  config defines, so a photo's person is not described by the pass that only
  has to change the light.
- **The ffmpeg download is bounded and has a second source**, and the
  production dependency tree is checked on every push, so a package cannot ship
  a binary or a dependency nobody checked.

## 0.3.1 — 2026-11-18

### Added

- **Story shots in the page's language.** The director writes a short caption
  for each shot in the page's language in the same planning step; the queue
  tile and the shot's Details show it, while the English beat still goes to the
  video model (it stays under «Show the prompt sent to the model»). When the
  plan comes back without captions, one short request fills them in without
  delaying the clips.
- **The open-studio banner can be hidden** for the whole studio, and comes
  back when the listening address or the login changes. Settings → Access can
  show it again.

### Changed

- Speech synthesis and voice change no longer have a fixed deadline: they stop
  only when the service stays silent for 10 minutes, or on Cancel.

- **Packages carry only `yaml`.** The server, the MCP server and every plugin
  are self-contained bundles: `react`, `react-dom` (and `scheduler`), `immer`
  and `fflate` are build-time packages and are no longer installed with a
  release. The tarball's `node_modules` goes from 11 MB to 1.3 MB (the tarball
  from 6.5 MB to 5.0 MB) and the portable zips are 1.8 MB smaller; the AppImage
  and the Windows installer already excluded `node_modules`, so they do not
  change.
- **ffmpeg is pinned, and every download is checked.** The Linux build is
  johnvansickle 7.0.2 and the Windows one is a fixed BtbN `autobuild-…`
  release, each with the SHA-256 of the exact bytes in
  `scripts/package-portable.sh`; the fallbacks (ffbinaries 6.1, Linux and
  Windows) are pinned the same way. A download that does not match is retried
  and then refused, never packaged. The AppImage and the Windows installer take
  those same binaries. The comment at the top of the pins says how to bump one.

### Fixed

- **H3 chain videos in 9:16 at 720p failed** with "width and height must be
  positive multiples of 32": the frame is now snapped to the 32 px grid
  (720x1280 becomes 736x1312), and a graph rejected by ComfyUI is no longer
  retried.
- **A local photo edit names one change and gives up after two redraws.**
  The photo edit redraws the whole picture, so a grounded prompt that also
  listed the clothing, the body and the background was read as a description
  of the scene. Two "remove the extra arm" runs on 2026-11-17 rewrote the whole
  photo and left the arm, and each retry started from the failed output. A
  local edit is now worded as the change only, closed by one fixed sentence
  that asks for the rest to stay; a correction starts from the photo the failed
  run started from; and after two failed redraws no third one is queued: the
  studio points to «Remove object» (IOPaint), which paints the part out and
  leaves the rest identical. The remove-object template asks for one thing too.
- `scripts/check-windows.ps1` failed once on the upgraded install (2026-11-17)
  on a blank screenshot: the window's DOM had rendered but the surface was
  captured before its first paint. The self-test now waits for a painted frame,
  looks at the pixels instead of trusting the file size, and retries a blank
  capture before keeping the last one for the failure report.

## 0.3.0 — 2026-11-17

### Added

- **A Windows installer.** `Imagine-<version>-windows-x64-setup.exe` installs
  Imagine for the user who runs it: per user, no administrator prompt, no folder
  to choose, icons on the Desktop and in the Start menu, an entry in *Installed
  apps* whose uninstall keeps `%APPDATA%\Imagine`, and an update that replaces
  the program in place. ffmpeg and ffprobe are inside the package
  (`resources\ffmpeg`) and first on `PATH`; Node is the one Electron carries.
  The installer is **unsigned** for now, so the first launch may go through
  SmartScreen (*More info → Run anyway*).
- `scripts/check-windows.ps1`: installs the installer silently, starts the
  installed program, checks the window and the packaged ffmpeg, edits a
  workflow, restarts the studio, launches it twice, closes the window (no server
  left), uninstalls (data kept) and installs the next version over the previous
  one. CI runs it on `windows-latest` on every push; the release runs it before
  attaching the file.
- **Log out**, and sessions that end: the login cookie lasts 30 days and is
  renewed while the studio is used, and saving a new password signs out every
  other browser. Existing sessions are asked for the password once after the
  update.
- A banner when the studio listens beyond this machine with the password off.
- A **Modified** label on the bundled workflows changed in the app, gone again
  after **Restore default**.
- `SECURITY.md`: how to report a problem, what the login protects, and the
  loopback bypass.

### Changed

- State-changing requests from another site are refused (`Origin`, `Referer`,
  `Sec-Fetch-Site`), and the studio sends a Content Security Policy,
  `X-Content-Type-Options`, `X-Frame-Options` and `Referrer-Policy`.
- The user's data files (likes, tags, Instagram records, custom workflows,
  prompts, notes, plugin state) are written readable by their owner only.
- React 19 and Vite 8; the web bundle is about 4% larger.
- `/api/restart` stops the studio the graceful way on every platform.
- CI: read-only token, a timeout on every job, a secret scan (gitleaks), every
  action on Node 24, and monthly Dependabot updates.

### Fixed

- Replacing a cover twice within the same millisecond (seen on Windows) no
  longer leaves the old file behind.

## 0.2.0 — 2026-11-17

### Added

- **Imagine is an app.** The Linux AppImage is no longer a script that copies the
  studio into `~/.local/share/imagine` on the first start and opens a browser: it
  is an **Electron window** with the studio inside — its own icon and menu, one
  instance at a time (a second launch brings the open window to the front),
  external links in the system browser, and the failures of the first minute in
  the window, with **Try again**. Closing the window stops the studio's server;
  if the server dies while the window is open, the window says so.
- **The program and the data are separate.** The program (server, page, graphs,
  language packs) stays inside the read-only AppImage and is replaced whole by an
  update; `config.yaml`, the media, the projects and the installed plugins live
  in the user's folder, which the new version finds again. A machine that used
  the previous AppImage keeps its folder, so an update finds everything where it
  was.
- A log in the data folder (`logs/imagine.log`, rotated at 5 MB) and **File →
  Open log folder** / **Open data folder** in the menu.
- **The bundled graphs can be changed without losing the updates.** The first
  edit to a workflow from **Settings → Workflow** copies that one file into the
  data folder (`workflows/<the same relative path>`) and writes there; the copy
  wins from then on, and **Restore default** on the workflow's card deletes it,
  so the program's graph is in use again. Every other installation (service,
  container, tarball, portable zip) keeps writing the file itself, as before.
- `scripts/check-appimage.sh`: starts the AppImage on a virtual screen and checks
  that the window really loaded the studio (address, title, what `#root` holds),
  that a second launch does not start a second studio, and that closing the
  window leaves no server process. CI runs it on every push; the release runs it
  before attaching the file.

### Changed

- The server reads `IMAGINE_PROGRAM_DIR`, `IMAGINE_PORT` and `IMAGINE_HOST`
  (`server/src/boot-env.ts`): a packaged app names its read-only program folder
  and the free loopback port it reserved, without rewriting `config.yaml` on
  every start. Every other installation boots exactly as before.
- `scripts/package-appimage.sh` is gone: `scripts/package-electron.sh` builds the
  AppImage with electron-builder, and the same tree is what a Windows NSIS
  installer will pack (`electron-builder.yml`; the target is one line away and
  deliberately off).

## 0.1.2 — 2026-11-16

### Added

- **An AppImage for Linux** — `Imagine-<version>-linux-x64.AppImage`: one file,
  `chmod +x`, double-click. Mounted read-only, so on the first start it copies
  itself into `~/.local/share/imagine` (`IMAGINE_DATA`) and works from there; a
  second launch reopens the page, and `IMAGINE_PORT` puts two copies side by side.
- The AppImage is built by the same script in CI, on every push, and attached to
  every release.

### Fixed

- A package built from a `dist/` older than `package.json` shipped the previous
  version inside (0.1.1 saying 0.1.0): the packaging script now rebuilds when the
  manifest is newer.
- The AppImage launcher reads its port from `config.yaml` instead of assuming
  3090, which made it believe a copy was already running whenever another
  installation used that port.

## 0.1.1 — 2026-11-16

The release that does not need a terminal.

### Added

- **A portable package for Linux** — `Imagine-<version>-linux-x64.zip`: the
  studio with **Node 24** and a static **ffmpeg** inside, plus `Imagine.sh`.
  Extract it anywhere and run it; the launcher opens the browser when the page
  answers, and a second launch reopens the page instead of starting a second
  copy. Everything the studio keeps (projects, thumbnails, plugins, language
  packs, media) lands in `data/` beside the app, so the folder is
  self-contained.
- **No configuration to write on a first run.** With no `config.yaml` the
  server writes one from `config.example.yaml` (ComfyUI on `127.0.0.1:8188`, a
  local text endpoint, one model), and the home page's first-run card says what
  is still missing and how to fix it. Before, the boot died on the missing file
  and the only way in was `install.sh` asking three questions in a terminal.
- **CI builds and boots the portable package** on every push, so a package that
  cannot start does not reach a release.

### Changed

- The release notes are a table by system: download, extract, double-click.

## 0.1.0 — 2026-11-16

The first release: from here the studio is something to download rather than a
repository to build.

### Added

- **Releases with a prebuilt tarball.** `comfyui-imagine-<version>.tar.gz`
  carries the built server, the MCP server, the page, the plugin bundles and the
  five runtime packages: installing needs no `npm install` and no build step.
  Attached by the `Release` workflow, with a SHA-256 digest beside it.
- **`install.sh`.** Checks Node 24+, `ffmpeg`/`ffprobe` and the ComfyUI address,
  asks three questions, writes `config.yaml`, and can install the systemd unit.
  `--check` only runs the checks.
- **The first-run card.** `GET /setup-status` reports ComfyUI (address, version,
  devices), ffmpeg, the configured model, the output folder and the Node the
  studio is running on; the home page draws one row per failure with the command
  that fixes it, and nothing when everything is in place.
- **CI and a release workflow.** Typecheck, the whole test suite and the build
  on every push and pull request; a tag builds the tarball and publishes it.
- **Docker.** A multi-stage `Dockerfile` and a `docker-compose.yml` for the
  Node process alone, with ComfyUI outside the container where its GPU is.

### Changed

- **README.** A `Start here` section with the downloads table (weights by kind
  of work, so a 12 GB card knows what it can and cannot do), three documented
  ways in (tarball, Docker, source), and Configuration / Workflows / Templates
  moved to `docs/`.
- **The media folder is created at boot** instead of failing the first job with
  `ENOENT` on a fresh installation.
- **The version is stamped into the bundle by the build** (`__IMAGINE_VERSION__`),
  so a deployment's folder layout cannot hide it.
- The studio's home is one grid for flows, models and your uploaded workflows,
  with filter chips and an address for every card; adding a workflow is a tile
  of that grid, not a strip under it.
- `plugins/instagram`: a refused comment pass is reported as a failure instead
  of "zero comments read".
- The Plugins page scrolls.

### Fixed

- The first-run card no longer reads `../package.json`: it is the build's own
  version.

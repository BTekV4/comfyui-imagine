# The graphs

Every file here is a ComfyUI graph in **API format**: the JSON you get from
"Save (API format)". They are examples from one machine: the `class_type` of
each node and the names of the checkpoints, VAEs, LoRAs and text encoders they
load are the ones installed there. **Before using a graph elsewhere, open it in
ComfyUI, point every loader at the models you have installed (and install the
custom nodes it uses), then export it again in API format.** The sample file
names in the `LoadImage` / `LoadVideo` / `LoadAudio` nodes (`input.png`,
`input.mp4`, …) are placeholders: the studio uploads the real input and writes
its name there on every run.

`config.yaml` does not read a graph as a whole: it pins the **node ids** that
change on every run — where the prompt goes, the seed, the canvas, the input
image or clip. A different graph works for an action as long as you pin the
nodes that play those roles; `config.example.yaml` wires every graph marked
"default" below with ids that match these files.

A **personal** graph does not belong here: it lives in
`<data>/custom-workflows/<id>/graph.json` and the config names it with
`path: custom:<id>`.

**Graphs are read once, at startup.** After editing one, restart the process,
or it keeps using the copy in memory.

Graphs that use community nodes say so in their row: the Krea 2 generation
graph needs the LC123 node pack (`LCSpeedBoostKSampler`,
[ComfyUI_LC123_nodes](https://github.com/lonecatone23/ComfyUI_LC123_nodes)); the
image-to-video Pika graph needs the LakonLab pi-Flow nodes
([ComfyUI-piFlow](https://github.com/Lakonik/ComfyUI-piFlow): `Load LakonLab
Adapter`, `pi-Flow Scheduler`, `DWD Decode`) and the adapter
`pi_h3_1_5_2step_dwd_adapter_int8_convrot.safetensors`
([Lakonik/pi-H3](https://huggingface.co/Lakonik/pi-H3)); the Qwen compose graph
needs the viggle turbo LoRA
([Viggle/Qwen-Image-2.1-viggle-turbo](https://huggingface.co/Viggle/Qwen-Image-2.1-viggle-turbo)).
Spark (`BlockSparseAttention`) and `ModelAttentionBackend` are core nodes of
recent ComfyUI.

## Images

| File | Config key(s) | What it does |
|---|---|---|
| `comfyui_generazione_krea2_API.json` | `generateImage`, `recreateFrame` (default) | Text to image (Krea 2), with the LC Speed Boost KSampler (LC123 node pack): half-size layout steps, then full size. |
| `comfyui_edit_krea2_API.json` | `editImage` (default) | Image to image: an anchored Krea 2 edit of a photo, with the LC Speed Boost KSampler (LC123 node pack). |
| `comfyui_edit_krea2_region_API.json` | `editImageRegion` (default) | The same edit confined to a masked zone; the rest of the photo keeps its own pixels. |
| `qwen_compose_refs_API.json` | `composeRefs` (default) | Two photos into one (Qwen-Image 2.1) in 6 steps: a person plus a reference (outfit, setting), with the viggle turbo LoRA. |
| `comfyui_edit_flux3_relight_API.json` | `relight` (default) | Relights a photo (FLUX.3 Klein) with the chosen lighting look; identity, pose and framing stay. |
| `RelayVSR_4K_image_upscale.json` | `upscaleImage` (default) | Image upscale to 4K: RelayVSR x4 (input scaled to 0.6 MP, output about 9.6 MP / 4096 long side). |
| `SeedVR2_4K_image_upscale.json` | (alternative) | Image upscale to 4K with SeedVR2; kept as an alternative. |
| `utility_birefnet_remove_background.json` | `removeBackground` (default) | Background removal (BiRefNet), transparent WebP out. |

## Video

The clip graphs are MiniMax H3. Each Pika graph carries two recipes:

- **Fast** — for `createVideo` / `recreateVideo` it is the pi-H3 DWD 2-step
  recipe: base H3 weights, the `pi_h3_1_5_2step_dwd_adapter_int8_convrot`
  LoRA through `Load LakonLab Adapter`, `MiniMaxH3SigmaShift` 12/3, the
  `pi-Flow Scheduler` at 2 steps (`euler`), `DWD Decode` for the pixels (no VAE
  decode pass) and `VAEDecodeAudio` for the sound. `spark` (`BlockSparseAttention`,
  spark-attn at 20%) and `kitchen` (`ModelAttentionBackend`, comfy kitchen
  attention) skip part of the attention work. The loop graph keeps the Pika
  turbo LoRA, 4 steps (`BasicScheduler`, `euler`), and adds the same Spark
  pair after its LoRA; the `extendVideo` and `videoOnSong` graphs do the same.
  The object and character swap graphs and the three chained graphs
  (`i2v_chain`, `loop_chain`, `extend_chain`) also carry the Spark pair
  (`BlockSparseAttention` and `ModelAttentionBackend`) after their LoRA.
- **Quality** — base H3 weights plus the full Pika LoRA, 6 steps from the
  sigma list of the `pika:sigmas` node (`ManualSigmas`), `lcm`, and Spark on
  every Pika graph. Used for "Quality: high" / "Speed: slow": the
  entry's `highInputs` in `config.example.yaml` lists the inputs it writes
  over the graph (the LoRA, the sampler, the sigmas, the model chain back to
  `pika:lora`, and the VAE decode for the pixels). The continuation graph reads
  its LoRA chain without the fast recipe's `pika:shift`. The nodes a recipe
  leaves unread are dropped before the graph is sent, so each run submits
  exactly the graph of its recipe.

Until 2026-11-15 the two recipes were two files per action (`…_pika_fast_API.json`
as `path`, `…_pika_quality_API.json` as `pathHigh`). `pathHigh` is still
accepted for a graph of your own whose high recipe differs by more than a few
inputs.

| File | Config key(s) | What it does |
|---|---|---|
| `comfyui_video_i2v_pika_API.json` | `createVideo`, `recreateVideo` (default) | Image to video, with an optional end frame. Fast recipe: pi-H3 DWD 2-step + Spark (no VAE pass); quality recipe: Pika full LoRA 6-step lcm + Spark. |
| `comfyui_video_loop_pika_API.json` | `loopVideo` (default) | Animated loop: the latent's end wraps onto its start (`MiniMaxH3Loop`), the photo is a reference. Spark attention on both recipes. |
| `comfyui_video_extend_pika_API.json` | `extendVideo` (default) | Continues an existing clip from its tail. Spark attention on both recipes. |
| `comfyui_video_song_pika_API.json` | `videoOnSong` (default) | A clip that sings a given track: the song slice is anchored at a frame, so the mouth follows it; shots chain into each other. Spark attention on both recipes. |
| `comfyui_video_object_swap_API.json` | `objectSwap` (default) | "Edit object", mode *change*: the tracked object is replaced, optionally from a photo. |
| `comfyui_video_object_swap_remove_API.json` | `objectSwapRemove` (default) | Mode *remove*: the masked object is regenerated as the surrounding scene. |
| `comfyui_video_object_swap_background_API.json` | `objectSwapBackground` (default) | Mode *background*: the mask is inverted, the surroundings are redrawn and the subject stays. No photo. |
| `comfyui_video_object_swap_add_API.json` | `objectSwapAdd` (default) | Mode *add*, from a description: the object is drawn inside the box the user placed. |
| `comfyui_video_object_swap_add_photo_API.json` | `objectSwapAddPhoto` (default) | Mode *add* from a photo of the object; chosen when the request carries a photo. |
| `comfyui_video_regenerate_detail_API.json` | `regenerateDetail` (default) | "Regenerate detail" (Open-H3 refiner): lifts the clip's latent with the 2D latent upscaler (sharpness 1, chunked) and redraws it in a few steps. |
| `RelayVSR_HD_video_upscale.json` | `upscaleVideo` (default) | Video upscale to HD: short side scaled to 540, RelayVSR x2 gives 1080. |
| `SeedVR2_HD_video_upscale_native.json` | (alternative) | Video upscale to HD with SeedVR2; kept as an alternative. |
| `SeedVR2_HD_video_upscale_native_batched.json` | `upscaleVideoLong` (default) | Long clips with SeedVR2, as a VHS meta-batch chain ComfyUI requeues per block. |

The object-swap graphs use SAM 3 to track the object named in `subjectText`
and several custom H3 nodes (`H3GreyMannequins`, `H3ObjectPlacementMask`,
`H3PeopleMask`, `MiniMaxH3FantasticVideoEditLatent`); install those node packs
before loading them. All the swap graphs add `spark` (`BlockSparseAttention`)
before their `ModelAttentionBackend` (Comfy Kitchen).

## Audio

| File | Config key(s) | What it does |
|---|---|---|
| `audio_minimax_music_3.json` | `generateMusic` (default) | Text to music (MiniMax Music 3), with lyrics and length. |
| `audio_voice_rvc_parlato_API.json` | `changeVoice` (default) | Voice changer: RVC over a spoken or sung track. List the RVC models you have in `voices`. |
| `audio_vocals_API.json` | `extractVocals` (default) | Isolates a track's vocal (an internal step of the singing clip). |

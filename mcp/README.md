# imagine-mcp — Imagine as an MCP server

Imagine's tools for LLM clients (Claude Code, other agents, any MCP client):
projects, files and jobs, as typed tools instead of a prompt that has to
remember routes and request bodies.

It is a separate process that talks to Imagine only through Imagine's own HTTP
API (the routes the page uses). It never touches the studio's state directly,
and restarting it does not stop any job.

- Endpoint: `http://<host>:3097/mcp` — MCP **Streamable HTTP**, stateless
- Auth: `Authorization: Bearer <token>`; the token is read from the file named
  by `MCP_TOKEN_FILE` (default `./mcp-token`)
- Build: `npm run build:mcp` → `dist/imagine-mcp.mjs` (one file, run with `node`)
- Service: see `deploy/imagine-mcp.service.example`

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `IMAGINE_URL` | `http://127.0.0.1:3090` | Where Imagine answers |
| `IMAGINE_PUBLIC_URL` | `IMAGINE_URL` | Base of the file links handed to the model: an address the client can open |
| `MCP_PORT` | `3097` | Port to listen on |
| `MCP_TOKEN_FILE` | `./mcp-token` | File holding the bearer token (`openssl rand -hex 24 > mcp-token`) |
| `IMAGINE_LANGUAGE` | `en` | Language Imagine writes its own notices in |

## Connecting a client

Claude Code:

```sh
claude mcp add --scope user --transport http imagine http://<host>:3097/mcp \
  --header "Authorization: Bearer $(cat /path/to/mcp-token)"
```

Other clients: add a `streamable-http` (or `http`) MCP server with that URL and
header.

## Tools

| Tool | What it does |
|---|---|
| `imagine_list_projects` | Projects, with how many files and jobs each holds |
| `imagine_create_project` | Create a project holding some files |
| `imagine_project_files` | A project's files, with URLs |
| `imagine_recent_media` | The library, newest first; `query` searches the words of the files |
| `imagine_upload` | Upload a file (from a URL or base64), optionally into a project |
| `imagine_view` | Return the picture (or a video frame) so the model can look at it |
| `imagine_generate_image` | Text to image: prompt, aspect, resolution, quality |
| `imagine_edit_image` | Edit a picture with an instruction; with `segments` or `region` only that zone changes (Precise edit), with `reference` a second picture to take something from |
| `imagine_segments` | Find the objects in a photo (Segments: vision model + SAM 3): index, label, box, share of the photo, cut-out and mask links |
| `imagine_remove_object` | Erase segments or a rectangle and fill from around them (LaMa, via the IOPaint plugin) |
| `imagine_crop` | Keep a rectangle of a photo as a new file |
| `imagine_make_video` | Picture to video (aspect, speed, last frame); up to 60 s, past 6 s one take of chained scenes |
| `imagine_generate_music`, `imagine_speak` | A song or an instrumental; a text read aloud |
| `imagine_change_voice`, `imagine_add_audio` | Another voice on a track that exists; a track laid over a clip |
| `imagine_trim_video`, `imagine_merge_videos`, `imagine_extract_frame` | Cut a clip, join clips, save one frame as a photo |
| `imagine_swap_person` | Character swap: the main person of a video becomes the one in a photo (lip-sync on or off, 480p/720p/1080p) |
| `imagine_object_swap` | Change, remove or add an object in a video, or change its setting (480p/720p/1080p) |
| `imagine_run_action` | Any other studio action (upscale, background, music, voice, loop and extend up to 60 s, …) |
| `imagine_custom_workflows` | The user's uploaded workflows, run with `imagine_run_action` `custom` |
| `imagine_templates` | The studio's own ready-made models (photo edit, headshot, collage, product set, emoji pack, …), with the fields each form takes |
| `imagine_run_template` | Run a model (`template_id`): the answers (`values`) and the gallery photos (`files`) become the studio's jobs |
| `imagine_job` | A job's state, waiting up to 50 s per call; finished jobs return their files |
| `imagine_list_jobs` | Queued and running jobs |
| `imagine_cancel_job` | Stop a job |
| `imagine_trash`, `imagine_trash_files`, `imagine_restore` | Move files to the 30-day Trash, list it, bring files back; deleting for good is left to the page |

Zones go from the model to the studio in two ways: as **segments** (call
`imagine_segments` on the photo, then pass the indexes — "the jacket", "the
person in the back") or as a **region**, a rectangle in fractions of the photo
(`{"x":0.1,"y":0.2,"w":0.3,"h":0.4}`). The masks are joined in the MCP process
itself (`mcp/masks.ts`); Remove object grows them by 2% of the short side, so
LaMa fills from the background around the object instead of redrawing its edge.

**Projects.** Every job can name a `project` (id or title). A title that does
not exist creates that project *with the job already in it* — an empty project
created from outside is removed by the page on its next sync. The files a job
starts from (its `source`, `reference`, …) are put into the project too.

**Templates.** `imagine_templates` reads the studio's own catalog
(`GET /comfy-imagine/templates`), so the MCP offers the same models the home
page does, down to the option values: the answer carries the shape of each
form — photo counts, options with their values, defaults — which is all
`imagine_run_template` needs to build a valid request. A run goes through the
studio's own path (`POST /comfy-imagine/template`), which validates the answers,
expands the model into its runs and adopts them into the project, so the steps
a model chains (a picture, then its cut-out) are queued by the studio when the
one before them finishes. The files a model composes itself, with no AI in the
middle (a collage, a resize), come back ready in the run's answer.

Sizes, video aspect labels and allowed durations come from
the same helpers the page uses, so a tool call and a click produce the same
request.

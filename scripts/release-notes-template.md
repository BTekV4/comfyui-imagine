**Choose your system, download, double-click.** Node and ffmpeg are
inside the packages: nothing else to install.

| Your system | Download | Then |
|---|---|---|
| Linux (64-bit) | `Imagine-{{VERSION}}-linux-x64.AppImage` | double-click it: imagine opens in its own window |
| Linux, or a folder you keep | `Imagine-{{VERSION}}-linux-x64.zip` | extract, run **Imagine.sh** |
| Windows (64-bit) | `Imagine-{{VERSION}}-windows-x64-setup.exe` | double-click it: the installer puts Imagine on the Desktop and in the Start menu, then opens it |
| macOS, or a server | `comfyui-imagine-{{VERSION}}.tar.gz` | `tar xzf … && ./install.sh` |

The Windows installer is **per user**: it does not ask for an
administrator, puts the program in `%LOCALAPPDATA%\Programs\Imagine`
and your data in `%APPDATA%\Imagine`. Uninstalling it (Windows
Settings → **Apps**) removes the program and its shortcuts and
leaves your configuration, projects and media where they are;
installing a new version over the old one does the same thing the
other way round.

**It is not signed yet**, so the first time Windows SmartScreen says
*"Windows protected your PC"*: click **More info** (or "Ulteriori
informazioni") and then **Run anyway** ("Esegui comunque"). A
certificate is a purchase, not a code change.

The Linux AppImage is the studio as an **app**: its own window, its
own icon in the menu, no browser and no terminal. Closing the window
stops it, a second double-click brings the open window to the front,
and the app updates by replacing the file — the data (configuration,
projects, media, plugins) lives in your home folder and stays.

The zips carry **Node 24** and a static **ffmpeg**: the launcher opens
the browser by itself, and a second double-click just reopens the page
instead of starting a second copy.

**What you need anyway:** a **ComfyUI** the studio can reach (the zip
assumes `127.0.0.1:8188`) and its weights — the first request that
needs them offers to download them (about 22.6 GB for the image
actions, 76–88 GB for video). The studio never downloads anything
before you say yes.

On the first start there is no configuration to write: the studio
creates one, and the home page shows a **first-run card** with what
is still missing (ComfyUI not answering, no model, no ffmpeg) and the
command or setting that fixes each row. The text model and the
ComfyUI address are set from that card and from **Settings**.

The one manual step: copy the node pack into ComfyUI, once —

```sh
# Windows: xcopy /E /I comfyui-nodes\comfyui-imagine C:\ComfyUI\custom_nodes\comfyui-imagine
cp -r comfyui-nodes/comfyui-imagine <ComfyUI>/custom_nodes/
```

See the [README](https://github.com/BTekV4/comfyui-imagine#start-here).

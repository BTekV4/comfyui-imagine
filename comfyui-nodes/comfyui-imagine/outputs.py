"""ComfyUI's own copies of what Imagine generated: which files a run saved, and
taking them out of the output folder when Imagine moves the file to its Trash.

Imagine downloads what a run produced, so ComfyUI's output folder keeps a second
copy of everything (in a synced folder, a copy in the cloud too). A graph may
also save a file it never reports: a save node with its preview off beside a
PreviewImage. So the run's files are read here, off the folder.

Nothing is deleted at once: a file moves to `<user folder>/imagine-held/<id>/`,
goes back where it was when Imagine restores it, and is removed when Imagine
deletes it for good, or after 31 days.

Routes (all JSON):
  POST /imagine/outputs/made     {"prompt_id"} -> {"files": [{path, size, mtime, reported}]}
  POST /imagine/outputs/hold     {"id", "files": [{path, size, mtime}]} -> {"held", "skipped"}
  POST /imagine/outputs/restore  {"id"} -> {"restored"}
  POST /imagine/outputs/purge    {"ids": [...]} -> {"purged"}

A path is relative to the output folder and cannot leave it, only media files
are touched, and only while size and date are the ones Imagine was told: a file
that took the name of a deleted one is not it.
"""

import asyncio
import json
import logging
import os
import re
import shutil
import threading
import time

import folder_paths
from aiohttp import web
from server import PromptServer

IMAGE = re.compile(r"\.(png|webp|jpe?g|gif|avif)$", re.IGNORECASE)
MEDIA = re.compile(r"\.(png|webp|jpe?g|gif|avif|mp4|webm|mov|mkv|mp3|wav|flac|ogg|opus|m4a)$", re.IGNORECASE)
ID = re.compile(r"^[A-Za-z0-9-]{4,64}$")
KEEP_SECONDS = 31 * 24 * 3600
# A sync client may rewrite a file's date to the whole second.
DATE_SLACK = 2.0

_lock = threading.Lock()


def _output():
    return os.path.realpath(folder_paths.get_output_directory())


def _held():
    return os.path.join(folder_paths.get_user_directory(), "imagine-held")


def _inside(path):
    """The absolute path of an output file named by a relative one, or None when it is not one."""
    if not isinstance(path, str) or not path or "\0" in path or not MEDIA.search(path):
        return None
    root = _output()
    full = os.path.join(root, *path.split("/"))
    folder = os.path.realpath(os.path.dirname(full))
    if folder != root and not folder.startswith(root + os.sep):
        return None
    return os.path.join(folder, os.path.basename(full))


def _view(full, reported):
    info = os.stat(full)
    return {"path": os.path.relpath(full, _output()).replace(os.sep, "/"), "size": info.st_size, "mtime": info.st_mtime, "reported": reported}


def made(prompt_id):
    """The media one run left in the output folder: what its nodes reported, and
    the pictures saved while it was executing (a queue runs one at a time)."""
    entry = PromptServer.instance.prompt_queue.get_history(prompt_id=prompt_id).get(prompt_id)
    if entry is None:
        return []
    found = {}
    for output in entry.get("outputs", {}).values():
        for refs in output.values():
            for ref in refs if isinstance(refs, (list, tuple)) else []:
                if not isinstance(ref, dict) or ref.get("type") != "output" or not ref.get("filename"):
                    continue
                full = _inside("/".join(part for part in (str(ref.get("subfolder") or "").replace("\\", "/"), str(ref["filename"])) if part))
                if full is not None and os.path.isfile(full):
                    found[full] = _view(full, True)
    times = {}
    for message in (entry.get("status") or {}).get("messages", []):
        if len(message) == 2 and isinstance(message[1], dict) and "timestamp" in message[1]:
            times[message[0]] = message[1]["timestamp"] / 1000
    start, end = times.get("execution_start"), times.get("execution_success")
    if start is not None and end is not None:
        for folder, _dirs, names in os.walk(_output()):
            for name in names:
                full = os.path.join(folder, name)
                if full in found or not IMAGE.search(name) or os.path.islink(full):
                    continue
                try:
                    date = os.stat(full).st_mtime
                    since = int(start) if date == int(date) else start
                    if since <= date <= end:
                        found[full] = _view(full, False)
                except OSError:
                    continue
    return list(found.values())


def _drop_old():
    try:
        ids = os.listdir(_held())
    except OSError:
        return
    for name in ids:
        folder = os.path.join(_held(), name)
        try:
            if ID.match(name) and time.time() - os.stat(folder).st_mtime > KEEP_SECONDS:
                shutil.rmtree(folder)
        except OSError:
            continue


def hold(key, files):
    """Move one Imagine file's copies out of the output folder; asked twice, the second adds nothing."""
    with _lock:
        _drop_old()
        folder = os.path.join(_held(), key)
        index = os.path.join(folder, "files.json")
        kept = json.load(open(index, encoding="utf-8")) if os.path.isfile(index) else []
        held = skipped = 0
        for item in files:
            full = _inside(item.get("path")) if isinstance(item, dict) else None
            try:
                info = os.lstat(full) if full is not None else None
                if (info is None or not os.path.isfile(full) or os.path.islink(full) or info.st_size != item.get("size")
                        or abs(info.st_mtime - float(item.get("mtime", 0))) > DATE_SLACK):
                    skipped += 1
                    continue
                os.makedirs(folder, exist_ok=True)
                kept.append({"path": item["path"], "name": f"{len(kept)}-{os.path.basename(full)}"})
                # The list first: a file held is always one that can be put back.
                with open(index + ".tmp", "w", encoding="utf-8") as out:
                    json.dump(kept, out)
                os.replace(index + ".tmp", index)
                shutil.move(full, os.path.join(folder, kept[-1]["name"]))
                held += 1
            except (OSError, ValueError, TypeError) as error:
                logging.warning("[Imagine Outputs] %s: %s", item, error)
                skipped += 1
        return {"held": held, "skipped": skipped}


def restore(key):
    """Put the held copies back where they were; a name taken meanwhile keeps its file."""
    with _lock:
        folder = os.path.join(_held(), key)
        index = os.path.join(folder, "files.json")
        if not os.path.isfile(index):
            return {"restored": 0}
        restored = 0
        for item in json.load(open(index, encoding="utf-8")):
            source, full = os.path.join(folder, item["name"]), _inside(item["path"])
            if full is None or not os.path.isfile(source):
                continue
            os.makedirs(os.path.dirname(full), exist_ok=True)
            stem, ext = os.path.splitext(full)
            number = 2
            while os.path.exists(full):
                full = f"{stem}-{number}{ext}"
                number += 1
            shutil.move(source, full)
            restored += 1
        shutil.rmtree(folder)
        return {"restored": restored}


def purge(keys):
    """Remove held copies for good."""
    with _lock:
        purged = 0
        for key in keys:
            folder = os.path.join(_held(), key)
            if os.path.isdir(folder):
                shutil.rmtree(folder)
                purged += 1
        return {"purged": purged}


routes = PromptServer.instance.routes


async def _body(request):
    try:
        body = await request.json()
    except ValueError:
        body = None
    return body if isinstance(body, dict) else {}


def _refused():
    return web.json_response({"error": "bad request"}, status=400)


@routes.post("/imagine/outputs/made")
async def outputs_made(request):
    prompt_id = (await _body(request)).get("prompt_id")
    if not isinstance(prompt_id, str):
        return _refused()
    return web.json_response({"files": await asyncio.to_thread(made, prompt_id)})


@routes.post("/imagine/outputs/hold")
async def outputs_hold(request):
    body = await _body(request)
    key, files = body.get("id"), body.get("files")
    if not isinstance(key, str) or not ID.match(key) or not isinstance(files, list):
        return _refused()
    return web.json_response(await asyncio.to_thread(hold, key, files))


@routes.post("/imagine/outputs/restore")
async def outputs_restore(request):
    key = (await _body(request)).get("id")
    if not isinstance(key, str) or not ID.match(key):
        return _refused()
    return web.json_response(await asyncio.to_thread(restore, key))


@routes.post("/imagine/outputs/purge")
async def outputs_purge(request):
    keys = (await _body(request)).get("ids")
    if not isinstance(keys, list) or not all(isinstance(key, str) and ID.match(key) for key in keys):
        return _refused()
    return web.json_response(await asyncio.to_thread(purge, keys))

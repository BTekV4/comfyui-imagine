"""Imagine Text to Speech: read a text aloud with Piper, locally on CPU.

Piper is a small neural TTS engine with one ONNX file per voice; it needs no
GPU and no external speech service. The voice files come from the public
``rhasspy/piper-voices`` repository on Hugging Face and are saved under
ComfyUI's ``models/tts/piper`` folder on first use; a voice already there is
used as it is.
"""

import os
import shutil
import urllib.request

import numpy as np
import torch
import folder_paths

# Every voice the node offers, by the name the graph writes. The key is also
# the file name inside ``models/tts/piper``; ``path`` is under the repository's
# root. Italian and English are the two the studio ships; add an entry here to
# offer another voice of the same repository.
VOICES = {
    "it_IT-paola-medium": "it/it_IT/paola/medium/it_IT-paola-medium",
    "en_US-amy-medium": "en/en_US/amy/medium/en_US-amy-medium",
}
_REPOSITORY = "https://huggingface.co/rhasspy/piper-voices/resolve/main/"


def _piper_dir():
    roots = [root for root in folder_paths.get_folder_paths("tts") if root]
    root = roots[0] if roots else os.path.join(folder_paths.models_dir, "tts")
    folder = os.path.join(root, "piper")
    os.makedirs(folder, exist_ok=True)
    return folder


def _download(url, destination):
    partial = destination + ".part"
    request = urllib.request.Request(url, headers={"User-Agent": "comfyui-imagine"})
    with urllib.request.urlopen(request, timeout=600) as response, open(partial, "wb") as file:
        shutil.copyfileobj(response, file, 1024 * 1024)
    os.replace(partial, destination)


def _ensure_voice(voice):
    """The model and its config on disk, downloaded once when they are missing."""
    if voice not in VOICES:
        raise ValueError(f"unknown voice {voice!r}; choose one of: {', '.join(VOICES)}")
    folder = _piper_dir()
    model_path = os.path.join(folder, f"{voice}.onnx")
    config_path = os.path.join(folder, f"{voice}.onnx.json")
    if not os.path.exists(model_path):
        _download(_REPOSITORY + VOICES[voice] + ".onnx", model_path)
    if not os.path.exists(config_path):
        _download(_REPOSITORY + VOICES[voice] + ".onnx.json", config_path)
    return model_path, config_path


class ImagineTextToSpeech:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "text": ("STRING", {"multiline": True, "default": "Hello, this is a test of text to speech."}),
                "voice": (list(VOICES.keys()), {"default": "it_IT-paola-medium"}),
                "length_scale": ("FLOAT", {"default": 1.0, "min": 0.5, "max": 2.0, "step": 0.05,
                                           "tooltip": "Speaking speed: 1 is normal, below 1 is faster, above 1 is slower."}),
            }
        }

    RETURN_TYPES = ("AUDIO",)
    RETURN_NAMES = ("audio",)
    FUNCTION = "speak"
    CATEGORY = "Imagine"

    def speak(self, text, voice, length_scale=1.0):
        if text is None or text.strip() == "":
            raise ValueError("text to read aloud is empty")
        model_path, config_path = _ensure_voice(voice)
        try:
            from piper_tts import PiperVoice, SynthesisConfig
        except ImportError:
            from piper import PiperVoice, SynthesisConfig
        piper = PiperVoice.load(model_path, config_path=config_path)
        chunks = list(piper.synthesize(text, SynthesisConfig(length_scale=length_scale)))
        if len(chunks) == 0:
            raise ValueError("Piper produced no speech")
        samples = np.concatenate([chunk.audio_int16_array for chunk in chunks]).astype(np.float32) / 32768.0
        waveform = torch.from_numpy(samples).reshape(1, 1, -1)
        return ({"waveform": waveform, "sample_rate": int(chunks[0].sample_rate)},)


NODE_CLASS_MAPPINGS = {"ImagineTextToSpeech": ImagineTextToSpeech}
NODE_DISPLAY_NAME_MAPPINGS = {"ImagineTextToSpeech": "Imagine Text to Speech"}

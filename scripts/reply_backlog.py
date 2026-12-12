"""Risponde ai commenti senza risposta, partendo dai piu' vecchi.

Il passaggio commenti del plugin guarda solo gli ultimi 20 post, quindi il grosso
dell'archivio (mesi di commenti) non verrebbe mai toccato. Questo motore prende i
commenti gia' letti che nessuno ha ancora risposto, li mette in ordine cronologico
e li smaltisce a poco a poco:

- scarta il profilo stesso, le emoji pure, gli spazi e lo spam noto;
- chiede al modello una risposta breve in italiano, con gli esempi di stile che
  il plugin usa gia' (`recent-replies.json`), oppure `SKIP` se non va risposto;
- spedisce con la rotta del plugin (`POST /comments/<id>/reply`), che segna il
  commento come risposto e salva la coda;
- tiene un registro (`ledger.jsonl`) per non riprovare le stesse voci;
- mette un tetto per esecuzione, un tetto per autore al giorno e una pausa fra un
  invio e l'altro: 1000 risposte in un'ora sarebbero spam.

Uso:
    python3 reply_backlog.py --dry-run --max 5
    python3 reply_backlog.py --max 10
"""
from __future__ import annotations

import argparse
import json
import os
import random
import re
import time
import urllib.error
import urllib.request
from collections import Counter
from datetime import datetime, timezone

BASE = "http://127.0.0.1:3090/plugin/instagram/social"
SETTINGS = "/srv/imagine/imagine.env"
STYLE = "/srv/imagine/data/social/recent-replies.json"
WORKDIR = "/root/ig-replies"
LEDGER = os.path.join(WORKDIR, "ledger.jsonl")
GATEWAY = "http://192.168.178.193:20128/v1/chat/completions"
IMAGINE = "http://127.0.0.1:3090"


def selected_model() -> str:
    """Il modello scelto nelle impostazioni di Imagine: quello che usa l'app."""
    try:
        with urllib.request.urlopen(f"{IMAGINE}/api/models", timeout=10) as resp:
            route = json.load(resp).get("default") or {}
        model = route.get("model")
        if isinstance(model, str) and model:
            return model
    except Exception as exc:
        print(f"  modello: impostazioni di Imagine non leggibili ({exc})", flush=True)
    return ""

SELF = {"giorgasm15", "giorgasm1977"}
SPAM = re.compile(
    r"(send (us|me) (this|the) post|check (my|our) (page|profile)|dm (me|us)|"
    r"follow (me|us|back)|visit (my|our) (page|profile)|amazing (page|profile))",
    re.IGNORECASE,
)
OFFENSIVE = re.compile(
    r"(trump|putin|merda|cazzo|cazz|vaffan|fott|troia|zoccola|idiota|cretin|"
    r"schifo|vergogna|fascist|nazi|pedofil)",
    re.IGNORECASE,
)


def env_key() -> str:
    for line in open(SETTINGS, encoding="utf-8"):
        line = line.strip()
        if line.startswith("OMNIROUTE_API_KEY="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit("OMNIROUTE_API_KEY assente in imagine.env")


KEY = env_key()


def api(method: str, path: str, body=None):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(BASE + path, data=data, method=method,
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.load(resp)


def ledger_seen() -> tuple[set[str], Counter]:
    """Id gia' trattati e coppie (autore, testo) gia' risposte."""
    done: set[str] = set()
    oggi = datetime.now(timezone.utc).date().isoformat()
    per_author: Counter = Counter()
    if not os.path.exists(LEDGER):
        return done, per_author
    for line in open(LEDGER, encoding="utf-8"):
        try:
            rec = json.loads(line)
        except Exception:
            continue
        # "capped": la persona ha gia' avuto le sue risposte di oggi e il
        # commento non si riprende piu' — senza questo la coda non si svuota mai
        done.add(rec.get("id"))
        if rec.get("action") == "sent":
            done.add(f"{rec.get('author')}|{(rec.get('comment') or '').strip().lower()[:80]}")
        if rec.get("ts", "")[:10] == oggi and rec.get("action") == "sent":
            per_author[rec.get("author") or "?"] += 1
    return done, per_author


def append(rec: dict) -> None:
    os.makedirs(WORKDIR, exist_ok=True)
    with open(LEDGER, "a", encoding="utf-8") as fh:
        fh.write(json.dumps(rec, ensure_ascii=False) + "\n")


def author_of(c: dict) -> str:
    a = (c.get("username") or "").strip()
    if a:
        return a
    return (c.get("author") or "").strip().lstrip("@").strip() or "?"


def has_letters(text: str) -> bool:
    return bool(re.search(r"[0-9A-Za-zÀ-ÿ]", text or ""))


def style_examples(limit: int = 12) -> list[str]:
    try:
        data = json.load(open(STYLE))
        return [x for x in data if isinstance(x, str)][:limit]
    except Exception:
        return []


def ask_model(comment: dict, caption: str, examples: list[str], model: str) -> str:
    system = (
        "Scrivi UNA risposta breve (massimo 90 caratteri) a un commento su un post Instagram di "
        "Giorgia Meloni in versione cosplay/generata con IA. Tono caldo, spiritoso, mai volgare, "
        "mai politica, mai hashtag, mai inviti a seguire. Al massimo una emoji. "
        "Se il commento e' offensivo, politico, spam o incomprensibile rispondi esattamente SKIP. "
        "Rispondi SOLO con il testo della risposta, senza virgolette."
    )
    esempi = "\n".join(f"- {e}" for e in examples)
    user = (
        f"Esempi di risposte gia' usate da questo profilo:\n{esempi}\n\n"
        f"Testo del post: {caption[:300]}\n"
        f"Commento di @{author_of(comment)}: {(comment.get('text') or '')[:200]}\n\n"
        "Risposta:"
    )
    body = json.dumps({"model": model, "temperature": 0.7,
                       "messages": [{"role": "system", "content": system},
                                    {"role": "user", "content": user}]}).encode()
    req = urllib.request.Request(GATEWAY, data=body, method="POST",
                                 headers={"Content-Type": "application/json",
                                          "Authorization": f"Bearer {KEY}"})
    for attempt in range(2):
        with urllib.request.urlopen(req, timeout=120) as resp:
            data = json.load(resp)
        msg = data["choices"][0]["message"]
        text = (msg.get("content") or "").strip().strip('"').strip()
        if text:
            return text
        # content vuoto: il modello ha speso i token nel ragionamento
        print(f"    (content vuoto, tentativo {attempt + 1})", flush=True)
        body = json.dumps({"model": model, "temperature": 0.5,
                           "messages": [{"role": "system", "content":
                                         "Rispondi SOLO con la frase, in italiano, una riga."},
                                        {"role": "user", "content": user}]}).encode()
        req = urllib.request.Request(GATEWAY, data=body, method="POST",
                                     headers={"Content-Type": "application/json",
                                              "Authorization": f"Bearer {KEY}"})
    return ""


def candidates() -> list[dict]:
    store = api("GET", "/comments").get("comments") or []
    done, _ = ledger_seen()
    out = []
    for c in store:
        if not isinstance(c, dict) or c.get("replied") is True:
            continue
        if c.get("id") in done:
            continue
        who = author_of(c)
        if who in SELF:
            continue
        text = (c.get("text") or "").strip()
        if not text or not has_letters(text):
            continue
        if SPAM.search(text) or OFFENSIVE.search(text):
            continue
        # stesso autore + stesso testo gia' risposto: non si risponde due volte
        chiave = f"{who}|{text.strip().lower()[:80]}"
        if chiave in done:
            continue
        done.add(chiave)
        out.append(c)
    out.sort(key=lambda c: c.get("timestamp") or "")
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--max", type=int, default=8, help="quante risposte in questa esecuzione")
    ap.add_argument("--sleep", type=float, default=75.0, help="pausa fra invii (secondi)")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--lock", default="/run/ig-replies.lock",
                    help="file di lock: due processi insieme si pestano i piedi")
    ap.add_argument("--per-author", type=int, default=4, help="tetto giornaliero per autore")
    ap.add_argument("--budget", type=int, default=None,
                    help="elementi da esaminare al massimo (default max*5)")
    args = ap.parse_args()
    if args.budget is None:
        args.budget = max(12, args.max * 5)

    import fcntl
    lock = open(args.lock, "a+")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        print("un'altra esecuzione e' in corso: esco", flush=True)
        return
    lock.write(f"{os.getpid()}\n")
    lock.flush()

    todo = candidates()
    print(f"commenti in attesa di risposta (ordinati dal piu' vecchio): {len(todo)}")
    if not todo:
        return
    print(f"piu' vecchio: {todo[0].get('timestamp')} @{author_of(todo[0])}")

    model = selected_model()
    if not model:
        raise SystemExit("nessun modello scelto nelle impostazioni di Imagine: esco")
    print(f"modello dalle impostazioni: {model}", flush=True)
    examples = style_examples()
    _, per_author = ledger_seen()
    # il tetto per autore va applicato PRIMA del ciclo: altrimenti il budget si
    # consuma su voci che non si possono comunque rispondere
    prima = len(todo)
    tenuti = []
    for c in todo:
        who = author_of(c)
        if per_author[who] < args.per_author:
            tenuti.append(c)
        elif not args.dry_run:
            append({"id": c["id"], "ts": datetime.now(timezone.utc).isoformat(),
                    "action": "capped", "author": who,
                    "perche": f"{per_author[who]} risposte oggi a @{who}",
                    "comment": (c.get("text") or "")[:100]})
    todo = tenuti
    print(f"dopo il tetto per autore: {len(todo)} (esclusi {prima - len(todo)}, "
          f"marcati come 'capped')", flush=True)

    sent = skipped = errors = esaminati = 0
    for c in todo:
        if sent >= args.max or esaminati >= args.budget:
            break
        esaminati += 1
        who = author_of(c)
        if per_author[who] >= args.per_author:
            continue
        caption = c.get("mediaCaption") or ""
        try:
            text = ask_model(c, caption, examples, model)
        except Exception as exc:
            print(f"  modello: errore su {c['id']} ({exc})")
            errors += 1
            continue
        if not text:
            errors += 1
            append({"id": c["id"], "ts": datetime.now(timezone.utc).isoformat(),
                    "action": "empty", "author": who,
                    "text": (c.get("text") or "")[:120]})
            print(f"  content vuoto @{who}: rilancio piu' tardi", flush=True)
            continue
        if text.upper().startswith("SKIP"):
            append({"id": c["id"], "ts": datetime.now(timezone.utc).isoformat(),
                    "action": "skip", "author": who,
                    "text": (c.get("text") or "")[:120]})
            skipped += 1
            print(f"  SKIP @{who}: {(c.get('text') or '')[:50]!r}", flush=True)
            continue
        if args.dry_run:
            print(f"  [prova] @{who}: {(c.get('text') or '')[:45]!r} -> {text!r}")
            sent += 1
            continue
        try:
            api("POST", f"/comments/{c['id']}/reply", {"text": text})
        except Exception as exc:
            errors += 1
            append({"id": c["id"], "ts": datetime.now(timezone.utc).isoformat(),
                    "action": "error", "author": who, "error": str(exc)[:200]})
            print(f"  ERRORE @{who}: {exc}")
            continue
        sent += 1
        per_author[who] += 1
        append({"id": c["id"], "ts": datetime.now(timezone.utc).isoformat(),
                "action": "sent", "author": who, "reply": text,
                "comment": (c.get("text") or "")[:120]})
        print(f"  [{sent}/{args.max}] @{who}: {(c.get('text') or '')[:45]!r} -> {text!r}", flush=True)
        if sent < args.max:
            time.sleep(args.sleep + random.uniform(0, 20))

    print(f"\nfine: inviate={sent} saltate={skipped} errori={errors}"
          f" {'(prova)' if args.dry_run else ''}")


if __name__ == "__main__":
    main()

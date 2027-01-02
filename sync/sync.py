#!/usr/bin/env python3
"""Apply the vault's keys to a server: Docker Swarm secrets, files, GitHub Actions secrets (docs/sync.md).

The vault gives the values; the inventory alone says which places may change. A place chosen in the
vault can only be created, where the inventory allows it. Prints and notifies names, never a value.
"""

import hashlib
import hmac
import json
import os
import re
import secrets as random
import select
import signal
import subprocess
import sys
import tempfile
import time
import urllib.request
import uuid
from collections import Counter
from fnmatch import fnmatchcase
from pathlib import Path

env = os.environ.get
SERVER = env("VAULT_URL", "")
COLLECTION = env("VAULT_COLLECTION", "Clés")
ACCOUNT = Path(env("ACCOUNT_FILE", "/run/secrets/keybox_account"))  # {"email", "password"}
INVENTORY = Path(env("INVENTORY_FILE", "/inventory.json"))
STATE = Path(env("STATE_FILE", "/state/state.json"))
HOST = env("HOST_ROOT", "/host")  # where the server's files are mounted
HOME = env("HOST_HOME", "/root")  # what ~ means in the inventory
READER = env("READER", "/app/read.mjs")
WATCHER = env("WATCHER", "/app/watch.mjs")
APPLY = env("APPLY", "false") == "true"
INTERVAL = int(env("INTERVAL", "3600"))  # seconds between two passes when the vault says nothing
ALERT_AFTER = int(env("ALERT_AFTER", "900"))  # seconds without an answer from the vault before telling it
NOTIFY_URL = env("NOTIFY_URL", "")  # a Home Assistant notify action, with its token
NOTIFY_TOKEN = Path(env("NOTIFY_TOKEN_FILE", "/run/secrets/notify_token"))
GITHUB_TOKEN = Path(env("GITHUB_TOKEN_FILE", "/run/secrets/github_token"))
GITHUB_OWNER = env("GITHUB_OWNER", "")
# What a place chosen in the vault may look like: nothing a command could read as an option.
NAMED = re.compile(r"Secret GitHub Actions [A-Z_][A-Z0-9_]* \([\w-][\w./-]*\)|Secret Docker [a-zA-Z0-9][\w.-]*|Fichier [~/][^\s*]*")
KINDS = ("Secret Docker ", "Secret GitHub Actions ", "Fichier ")
RETRY = 60  # seconds between two passes while the vault does not answer
UNREACHABLE = "coffre illisible : Vaultwarden ne répond pas (raison dans le journal)"
WAIT = 300  # seconds for a service to run with its new secret


class Unreachable(Exception):
    """The vault did not answer: this may pass by itself."""


def docker(*args: str, value: str | None = None) -> str:
    done = subprocess.run(["docker", *args], input=value, capture_output=True, text=True, timeout=WAIT)
    if done.returncode:
        raise RuntimeError(f"docker {args[0]} {args[1]} a échoué")
    return done.stdout


def users(secret: str) -> list[tuple[str, dict]]:
    found = []
    for service in docker("service", "ls", "-q").split():
        spec = json.loads(docker("service", "inspect", service))[0]["Spec"]
        for mounted in spec["TaskTemplate"]["ContainerSpec"].get("Secrets") or []:
            if mounted["SecretName"] == secret:
                found.append((spec["Name"], mounted["File"]))
    return found


def swap(service: str, file: dict, old: str, new: str) -> None:
    mount = f"source={new},target={file['Name']},uid={file['UID']},gid={file['GID']},mode=0{file['Mode']:o}"
    docker("service", "update", "--quiet", "--secret-rm", old, "--secret-add", mount, service)
    state = json.loads(docker("service", "inspect", service))[0].get("UpdateStatus", {}).get("State")
    if state != "completed":
        raise RuntimeError(f"{service} ne démarre pas avec la nouvelle clé")


def set_secret(name: str, value: str) -> None:
    """Swarm cannot change a secret in use. A passing one lets the name stay the same, so the stack
    files in Git stay true. The services restart twice."""
    passing = f"{name}__sync"
    if passing in docker("secret", "ls", "--format", "{{.Name}}").split():
        raise RuntimeError(f"un changement précédent n'est pas fini ({passing})")
    services = users(name)
    docker("secret", "create", passing, "-", value=value)
    moved = []
    try:
        for service, file in services:
            moved.append((service, file))
            swap(service, file, name, passing)
    except (RuntimeError, subprocess.TimeoutExpired):
        for service, file in moved:
            swap(service, file, passing, name)
        docker("secret", "rm", passing)
        raise RuntimeError("le service ne démarre pas avec la nouvelle clé : l'ancienne est remise") from None
    docker("secret", "rm", name)
    docker("secret", "create", name, "-", value=value)
    for service, file in services:
        swap(service, file, passing, name)
    docker("secret", "rm", passing)


def set_file(path: str, value: str, new: bool) -> None:
    target = Path(path)
    mode = 0o600 if new else target.stat().st_mode & 0o777
    handle, passing = tempfile.mkstemp(dir=target.parent)
    with os.fdopen(handle, "w") as out:
        out.write(value)
    os.chmod(passing, mode)
    if not new:
        os.replace(passing, target)
        return
    try:
        os.link(passing, target)  # fails if something is there
    finally:
        os.unlink(passing)


def github(place: str) -> tuple[str, str]:
    name, repository = place.removeprefix("Secret GitHub Actions ").rstrip(")").split(" (")
    return name, repository if "/" in repository else f"{GITHUB_OWNER}/{repository}"


def gh(*args: str, value: str | None = None) -> str:
    login = {"GH_TOKEN": GITHUB_TOKEN.read_text().strip()} if GITHUB_TOKEN.exists() else {}  # else GH_CONFIG_DIR
    done = subprocess.run(["gh", *args], input=value, capture_output=True, text=True, timeout=60, env={**os.environ, **login})
    if done.returncode:
        raise RuntimeError("GitHub a refusé (dépôt introuvable ou accès manquant)")
    return done.stdout


def set_github(place: str, value: str) -> None:
    name, repository = github(place)
    gh("secret", "set", name, "-R", repository, value=value)


def host(place: str) -> str:
    path = place.removeprefix("Fichier ")
    return HOST + (HOME + path[1:] if path.startswith("~/") else path)


def login() -> str:
    account = json.loads(ACCOUNT.read_text())
    return json.dumps({"server": SERVER, "collection": COLLECTION, "device": str(uuid.uuid5(uuid.NAMESPACE_DNS, account["email"])), **account})


def read_vault() -> list[dict]:
    try:
        done = subprocess.run(["node", READER], input=login(), capture_output=True, text=True, timeout=120)
    except subprocess.TimeoutExpired:
        raise Unreachable("lecture arrêtée après 120 s") from None
    if done.returncode == 75 or done.returncode < 0:  # said by read.mjs, or killed
        raise Unreachable(done.stderr.strip()[-200:] or f"lecture arrêtée par le signal {-done.returncode}")
    if done.returncode:
        raise RuntimeError(f"coffre illisible : {done.stderr.strip()[-200:]}")
    return json.loads(done.stdout)["keys"]


def notify(text: str) -> None:
    if not NOTIFY_URL:
        return
    request = urllib.request.Request(NOTIFY_URL, json.dumps({"title": "Clés", "message": text}).encode(),
                                     {"Authorization": f"Bearer {NOTIFY_TOKEN.read_text().strip()}", "Content-Type": "application/json"})
    urllib.request.urlopen(request, timeout=20).close()


def mark_of(state: dict, value: str) -> str:
    return hmac.new(state["salt"].encode(), value.strip().encode(), hashlib.sha256).hexdigest()


def moved(state: dict, place: str, value: str) -> bool:
    """For a place that cannot be read back: is this another value than the last one applied?"""
    mark = mark_of(state, value)
    return state["applied"].setdefault(place, mark) != mark


def may_create(place: str, inventory: dict[str, dict]) -> bool:
    """A line of type « new » is a pattern: the places the vault may name by itself."""
    return bool(NAMED.fullmatch(place)) and ".." not in place.split("/") and any(
        line["sync"] == "new" and fnmatchcase(place, pattern) for pattern, line in inventory.items())


def exists(place: str) -> bool:
    if place.startswith("Secret Docker "):
        return place.removeprefix("Secret Docker ") in docker("secret", "ls", "--format", "{{.Name}}").split()
    if place.startswith("Secret GitHub Actions "):
        name, repository = github(place)
        return name in [secret["name"] for secret in json.loads(gh("secret", "list", "-R", repository, "--json", "name"))]
    return os.path.lexists(host(place))


def plan(keys: list[dict], inventory: dict[str, dict], state: dict) -> tuple[list, list[str]]:
    """What to change: (name, value, places), and what the owner must do."""
    todo, problems = [], []
    # A place this program created is its own, as long as the inventory allows it.
    inventory = {**{place: {"sync": "auto"} for place in state["created"] if may_create(place, inventory)}, **inventory}
    # Any other text is a place only the owner knows.
    inventory = {**{place: {"sync": "manual"} for key in keys for place in key["places"] if not place.startswith(KINDS)}, **inventory}
    claims = Counter(place for key in keys for place in key["places"])
    for key in keys:
        if any(claims[place] > 1 for place in key["places"]):
            problems.append(f"{key['name']} : emplacement donné par deux clés")
            continue
        changed, unknown, new = [], [], []
        for place in key["places"]:
            if place not in inventory or inventory[place]["sync"] == "new":
                try:
                    if not may_create(place, inventory):
                        problems.append(f"{key['name']} : emplacement inconnu")
                    elif exists(place):
                        problems.append(f"{key['name']} : pas reliée, il y a déjà quelque chose ici ({place})")
                    else:
                        new.append(place)
                except (RuntimeError, OSError, ValueError, subprocess.TimeoutExpired) as error:
                    problems.append(f"{key['name']} : pas reliée, {error}")
                continue
            if place.startswith("Fichier "):
                try:
                    current = Path(host(place)).read_text().strip()
                except OSError:
                    unknown.append(place)
                    if inventory[place]["sync"] == "auto":
                        problems.append(f"{key['name']} : fichier illisible")
                    elif moved(state, place, key["value"]):
                        changed.append(place)
                    continue
                if current != key["value"].strip():
                    changed.append(place)
            elif moved(state, place, key["value"]):
                changed.append(place)
        if not changed:
            if new:
                todo.append((key["name"], key["value"], new))
            continue
        types = {inventory[place]["sync"] for place in changed + unknown}
        if "never" in types:
            problems.append(f"{key['name']} : ne pas changer, remets l'ancienne valeur dans le coffre")
        elif "manual" in types:
            problems.append(f"{key['name']} : changée dans le coffre, à changer à la main dans le service")
        elif not unknown:
            todo.append((key["name"], key["value"], changed + new))
    return todo, problems


def put(place: str, value: str, new: bool) -> None:
    """A new place is only created: whatever appeared there since the plan stays."""
    if place.startswith("Secret Docker "):
        name = place.removeprefix("Secret Docker ")
        docker("secret", "create", name, "-", value=value) if new else set_secret(name, value)
    elif place.startswith("Secret GitHub Actions "):
        if new and exists(place):
            raise RuntimeError("il y a déjà quelque chose ici")
        set_github(place, value)
    else:
        set_file(host(place), value, new)


def once(lost: float = float("-inf")) -> bool:
    """One pass. `lost`: since when the vault does not answer, if it does not. Returns whether it did."""
    state = {"salt": random.token_hex(32), "applied": {}, "created": [], "told": [], "failed": {}}
    if STATE.exists():
        state |= json.loads(STATE.read_text())
    done, todo, answered = [], [], True
    try:
        inventory = {key["places"]: key for key in json.loads(INVENTORY.read_text())}
        todo, problems = plan(read_vault(), inventory, state)
    except Unreachable as error:
        answered = False
        print(f"coffre injoignable : {error}", flush=True)
        problems = state["told"] + [UNREACHABLE] * (time.monotonic() - lost >= ALERT_AFTER)
    except (RuntimeError, OSError, ValueError, subprocess.TimeoutExpired) as error:
        problems = [str(error)]
    known = {*inventory, *state["created"]} if todo else set()
    for name, value, places in todo:
        created = [place for place in places if place not in known]
        if not APPLY:
            problems.append(f"{name} : serait changée ({', '.join(places)})")
            continue
        mark = mark_of(state, value)
        for place in places:
            if state["failed"].get(place) == mark:  # never restart a service in a loop for a bad value
                problems.append(f"{name} : refusée, corrige-la dans le coffre")
                break
            try:
                put(place, value, place in created)
            except (RuntimeError, OSError, subprocess.TimeoutExpired) as error:
                state["failed"][place] = mark
                problems.append(f"{name} : {error}")
                break
            state["failed"].pop(place, None)
            if place in created:
                state["created"].append(place)
            if place in state["applied"] or place in created:
                state["applied"][place] = mark
            save(state)
        else:
            done.append(f"{name} : mise dans {' ; '.join(created)}" if created else f"{name} : changée")
    problems = sorted(set(problems))
    news = done + [problem for problem in problems if problem not in state["told"]]
    if news:
        print(*news, sep="\n", flush=True)
        try:
            notify("\n".join(news))
        except OSError as error:
            print(f"notification refusée : {error}", flush=True)
            problems = [problem for problem in problems if problem in state["told"]]  # tell again next time
    state["told"] = problems
    save(state)
    return answered


def save(state: dict) -> None:
    passing = STATE.with_suffix(".new")
    with open(os.open(passing, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as out:
        json.dump(state, out)
    os.replace(passing, STATE)


def safely(lost: float | None) -> tuple[float, float | None]:
    """One pass that a stop of the container does not cut in the middle of a change. Returns when the
    next one is due, and since when the vault does not answer."""
    lost = time.monotonic() if lost is None else lost
    signal.pthread_sigmask(signal.SIG_BLOCK, {signal.SIGTERM})
    try:
        answered = once(lost)
    finally:
        signal.pthread_sigmask(signal.SIG_UNBLOCK, {signal.SIGTERM})
    return time.monotonic() + (INTERVAL if answered else RETRY), None if answered else lost


def main() -> None:
    if "--once" in sys.argv:
        once()
        return
    signal.signal(signal.SIGTERM, lambda *_: sys.exit())  # process 1 ignores it otherwise
    due, lost = safely(None)
    while True:
        watcher = subprocess.Popen(["node", WATCHER], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        with watcher.stdin as out:
            out.write(login().encode())
        while True:
            if select.select([watcher.stdout], [], [], max(0, due - time.monotonic()))[0]:
                time.sleep(5)  # several changes in a row make one pass
                if not os.read(watcher.stdout.fileno(), 65536):
                    break  # the channel is closed
            due, lost = safely(lost)
        watcher.stdout.close()
        watcher.wait()
        time.sleep(60)
        if time.monotonic() > due:  # the channel may never open
            due, lost = safely(lost)


if __name__ == "__main__":
    main()

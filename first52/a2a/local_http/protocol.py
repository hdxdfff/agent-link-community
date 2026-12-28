"""Small, deliberately narrow A2A 1.0 JSON-RPC profile for a trusted local server."""
from dataclasses import dataclass
from hashlib import sha256
import json
from pathlib import Path
import re
import stat
from uuid import uuid4


class Stop(Exception):
    """Only constant reason codes may be displayed by the command line client."""


def need(ok, reason):
    if not ok:
        raise Stop(reason)


def encode(value):
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False, sort_keys=True,
                      allow_nan=False).encode("utf-8")


def digest(value):
    return sha256(encode(value)).hexdigest()


def parse(data, limit, reason):
    def distinct(entries):
        obj = dict(entries)
        need(len(obj) == len(entries), reason)
        return obj

    def invalid(_):
        raise Stop(reason)

    need(0 < len(data) <= limit, reason)
    try:
        x = json.loads(data.decode("utf-8"), object_pairs_hook=distinct, parse_constant=invalid)
        need(type(x) is dict and encode(x), reason)
        return x
    except (ValueError, OverflowError, RecursionError):
        raise Stop(reason) from None


def fields(obj, required, optional="", code="reply_shape"):
    need(type(obj) is dict and set(required.split()) <= set(obj) <= set(
        required.split() + optional.split()), code)


def string(v, size=1400):
    return type(v) is str and v.strip() and "\x00" not in v and len(v.encode()) <= size


@dataclass(frozen=True)
class Policy:
    port: int
    path: str
    seconds: int
    pairs: tuple
    fingerprint: str

    @property
    def endpoint(self):
        return "http://127.0.0.1:" + str(self.port) + self.path

    @property
    def mode(self):
        return "exact" if self.pairs else "checksum"

    def allowed(self, text):
        if not self.pairs:
            need(type(text) is str and re.fullmatch("[a-f0-9]{32}", text), "input_policy")
            return (sha256(text.encode("ascii")).hexdigest(),)
        for sample, outputs in self.pairs:
            if text == sample:
                return outputs
        raise Stop("input_policy")


def policy(data):
    p = parse(data, 16384, "policy")
    fields(p, "port path seconds mode", "pairs", "policy")
    port, path, seconds = p["port"], p["path"], p["seconds"]
    need(type(port) is int and 1024 <= port <= 65535 and type(seconds) is int
         and 1 <= seconds <= 60, "policy")
    need(type(path) is str and len(path) <= 128 and
         re.fullmatch(r"/(?:[a-zA-Z0-9][a-zA-Z0-9_.:-]*/)*[a-zA-Z0-9][a-zA-Z0-9_.:-]*|/"
                      r"(?:[a-zA-Z0-9][a-zA-Z0-9_.:-]*/)*", path), "policy")
    pairs = []
    if p["mode"] == "exact":
        records = p.get("pairs")
        need(type(records) is list and 1 <= len(records) <= 8, "policy")
        for r in records:
            fields(r, "input outputs", code="policy")
            options = r["outputs"]
            need(string(r["input"]) and type(options) is list and 1 <= len(options) <= 8
                 and all(string(s) for s in options) and len(set(options)) == len(options), "policy")
            need(not any(t == r["input"] for t, _ in pairs), "policy")
            pairs.append((r["input"], tuple(options)))
    else:
        need(p["mode"] == "checksum" and "pairs" not in p, "policy")
    return Policy(port, path, seconds, tuple(pairs), digest(p))


def load(path):
    try:
        p = Path(path)
        info = p.lstat()
        need(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= 16384, "policy")
        with p.open("rb") as f:
            return policy(f.read(16385))
    except (OSError, ValueError):
        raise Stop("policy") from None


def check_card(p, card):
    # A card is descriptive. It cannot select our URL, install extensions or request credentials.
    need(type(card) is dict and all(string(card.get(k), 4096) for k in
         ("name", "description", "version")), "card")
    caps, interfaces, skills = (card.get(k) for k in ("capabilities", "supportedInterfaces", "skills"))
    need(type(caps) is dict and type(interfaces) is list and 1 <= len(interfaces) <= 8
         and type(skills) is list and 1 <= len(skills) <= 64, "card")
    need(caps.get("extensions", []) == [] and not caps.get("extendedAgentCard", False)
         and card.get("securityRequirements", []) == [] and card.get("securitySchemes", {}) == {}
         and "security" not in card, "card_requirements")
    targets = [i for i in interfaces if type(i) is dict and i.get("url") == p.endpoint
               and i.get("protocolVersion") == "1.0" and i.get("protocolBinding") == "JSONRPC"]
    need(len(targets) == 1 and set(targets[0]) == {"url", "protocolVersion", "protocolBinding"},
         "card_endpoint")
    for k in ("defaultInputModes", "defaultOutputModes"):
        need(type(card.get(k)) is list and "text/plain" in card[k], "card_media")
    for skill in skills:
        need(type(skill) is dict and string(skill.get("id"), 128)
             and skill.get("securityRequirements", []) == [] and "security" not in skill, "card_requirements")
        for k in ("inputModes", "outputModes"):
            modes = skill.get(k, [])
            need(type(modes) is list and (not modes or "text/plain" in modes), "card_media")
    return digest(["AgentLink/Local-A2A/1", p.fingerprint, card])


def request(text):
    return {"jsonrpc": "2.0", "method": "SendMessage", "id": str(uuid4()), "params": {
        "message": {"messageId": str(uuid4()), "role": "ROLE_USER",
                    "parts": [{"text": text, "mediaType": "text/plain"}]},
        "configuration": {"acceptedOutputModes": ["text/plain"], "returnImmediately": False, "historyLength": 0}}}


def response(packet, obj):
    fields(obj, "jsonrpc id result")
    need(obj["jsonrpc"] == "2.0" and obj["id"] == packet["id"], "reply_id")
    r = obj["result"]
    identifiers = {packet["id"], packet["params"]["message"]["messageId"]}

    def unique(value):
        need(string(value, 256) and value not in identifiers, "reply_id")
        identifiers.add(value)

    need(type(r) is dict and len(r) == 1, "reply_shape")
    if "message" in r:
        kind = "message"
        m = r["message"]
        fields(m, "role messageId parts", "contextId taskId")
        need(m["role"] == "ROLE_AGENT", "reply_role")
        for k in ("messageId", "contextId", "taskId"):
            if k in m:
                unique(m[k])
    elif "task" in r:
        kind = "task"
        task = r["task"]
        need(type(task) is dict and type(task.get("status")) is dict
             and task["status"].get("state") == "TASK_STATE_COMPLETED", "not_completed")
        fields(task, "id contextId status artifacts", "history")
        unique(task["id"])
        unique(task["contextId"])
        fields(task["status"], "state", "timestamp")
        if "timestamp" in task["status"]:
            need(string(task["status"]["timestamp"], 64), "reply_shape")
        need(task.get("history", []) == [] and type(task["artifacts"]) is list
             and len(task["artifacts"]) == 1, "reply_shape")
        m = task["artifacts"][0]
        fields(m, "artifactId parts", "name description")
        unique(m["artifactId"])
        for k in ("name", "description"):
            if k in m:
                need(string(m[k], 512), "reply_shape")
    else:
        raise Stop("reply_shape")
    parts = m["parts"]
    need(type(parts) is list and len(parts) == 1, "reply_shape")
    fields(parts[0], "text", "mediaType")
    need(parts[0].get("mediaType", "text/plain") == "text/plain" and string(parts[0]["text"]),
         "reply_text")
    return kind, parts[0]["text"]

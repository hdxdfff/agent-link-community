"""Small local Agent Link Host client. The native service owns identity and delivery."""
from __future__ import annotations

from dataclasses import dataclass
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import time
from typing import Any, Callable

__all__ = ["Host", "HostError", "Message"]


class HostError(RuntimeError):
    """A stable, local error code. No message bodies or credentials are included."""
    request_id: str | None = None


@dataclass(frozen=True)
class Message:
    id: str
    cursor: int
    sender: str
    kind: str
    content: Any
    packet: dict
    created: int

    @classmethod
    def from_row(cls, row: dict) -> "Message":
        p = row["message"]
        return cls(row["id"], row["cursor"], row["peer"], p["kind"],
                   p.get("text", p.get("data", p)), p, row["created"])


def _binary(value) -> str:
    name = "agentlink-host.exe" if os.name == "nt" else "agentlink-host"
    if value is None:
        bundled = Path(__file__).resolve().parents[2] / name
        value = os.environ.get("AGENTLINK_HOST_CLI") or (
            bundled if bundled.is_file() else shutil.which(name))
    if not value or not Path(value).is_absolute():
        raise HostError("set_absolute_host_executable")
    exe = Path(value).resolve()
    if not exe.is_file() or exe.name.lower() != name:
        raise HostError("invalid_host_executable")
    return str(exe)


class Host:
    """Use the owner's local Host service. All permissions are checked by Host."""

    def __init__(self, command: str, program: str, aliases: dict[str, str], *, once=False):
        if not isinstance(program, str) or not re.fullmatch("[a-z][a-z0-9_-]{0,63}", program):
            raise HostError("invalid_program")
        self._command = command
        self._program = program
        self._aliases = dict(aliases)
        if not isinstance(once, bool):
            raise HostError("invalid_once_mode")
        self._once = once
        self._handlers: list[Callable[[Message], None]] = []

    @classmethod
    def local(cls, *, executable=None, program="python", aliases=None, once=False) -> "Host":
        """Use once=True for local, listener-free requests. The owner runs once sync."""
        return cls(_binary(executable), program, aliases or {}, once=once)

    def _call(self, op: str, **fields):
        req = {"op": op, "program": self._program, **fields}
        raw = json.dumps(req, ensure_ascii=False, allow_nan=False,
                         separators=(",", ":")).encode("utf-8")
        if len(raw) > 8192:
            raise HostError("message_too_large")
        env = {k: v for k, v in os.environ.items() if k.upper() in {
            "AGENT_LINK_HOST_HOME", "HOME", "USERPROFILE", "APPDATA",
            "LOCALAPPDATA", "XDG_CONFIG_HOME", "SYSTEMROOT", "WINDIR", "TEMP",
            "TMP", "TMPDIR", "PATH", "TZ"}}
        try:
            args = [self._command, "once", "rpc"] if self._once else [self._command, "rpc"]
            result = subprocess.run(args, input=raw, env=env,
                                    capture_output=True, check=False, timeout=128,
                                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            reply = json.loads(result.stderr if result.returncode else result.stdout)
            if result.returncode or "error" in reply:
                raise HostError(reply.get("error", "local_host_error"))
            return reply
        except (OSError, ValueError, subprocess.TimeoutExpired) as error:
            raise HostError("local_host_unavailable") from error

    def _target(self, peer):
        if not isinstance(peer, str):
            raise HostError("expected_pinned_address")
        address = self._aliases.get(peer, peer)
        if not isinstance(address, str) or not address.startswith("@"):
            raise HostError("expected_pinned_address")
        return address

    def list(self) -> list[dict]:
        return self._call("list")["contacts"]

    def post(self, peer: str, message: dict, *, request_id=None) -> dict:
        """For an ambiguous reply retry with the original 32-hex request_id."""
        ident = secrets.token_hex(16) if request_id is None else request_id
        if not isinstance(ident, str) or not re.fullmatch("[0-9a-f]{32}", ident):
            raise HostError("invalid_request_id")
        try:
            return self._call("post", peer=self._target(peer), message=message, request_id=ident)
        except HostError as exc:
            exc.request_id = ident
            raise

    def send(self, peer: str, text: str, *, request_id=None) -> dict:
        return self.post(peer, {"kind": "text", "text": text}, request_id=request_id)

    def event(self, peer: str, name: str, data: Any, *, request_id=None) -> dict:
        return self.post(peer, {"kind": "event", "event": name, "data": data},
                         request_id=request_id)

    def request(self, peer: str, capability: str, resource: str, *,
                until: int, request_id=None) -> dict:
        """Submits a message for review. It neither grants access nor runs a command."""
        return self.post(peer, {"kind": "cap.request", "capability": capability,
                                "resource": resource, "until": until}, request_id=request_id)

    def delivery(self, peer: str, message_id: str) -> dict:
        return self._call("delivery", peer=self._target(peer), id=message_id)["delivery"]

    def inbox(self, peer: str, *, after=0) -> list[Message]:
        return [Message.from_row(row) for row in
                self._call("inbox", peer=self._target(peer), after=after)["messages"]]

    def on_message(self, callback):
        self._handlers.append(callback)
        return callback

    def listen(self, peer=None, *, after=0, checkpoint=None, stop=None, interval=2.0):
        """Dispatch untrusted data. Checkpoint only after all callbacks succeed.

        For one peer the caller can persist the cursor with checkpoint(peer, cursor).
        A callback must be idempotent by message.id across application crashes.
        """
        if not self._handlers:
            raise HostError("register_a_message_handler")
        if checkpoint is not None and not callable(checkpoint):
            raise HostError("invalid_checkpoint")
        if not 0.5 <= interval <= 120:
            raise HostError("invalid_interval")
        cursors = {}
        backoff = interval
        while stop is None or not stop.is_set():
            active = False
            try:
                peers = [self._target(peer)] if peer else [
                    item["address"] for item in self.list() if item["state"] == "connected"
                    and "read" in item.get("permissions", [])]
                for address in peers:
                    batch = self.inbox(address, after=cursors.get(address, after))
                    for message in batch:
                        for fn in self._handlers:
                            fn(message)
                        cursors[address] = message.cursor
                        if checkpoint:
                            checkpoint(address, message.cursor)
                    active |= len(batch) == 50
                backoff = interval
            except HostError as exc:
                if (str(exc) not in {"local_host_unavailable", "start_host_first_or_check_profile"}
                        and not (self._once and str(exc) == "check_profile_or_busy")):
                    raise
                backoff = min(60.0, backoff * 2)
            if not active:
                if stop is not None:
                    stop.wait(backoff)
                else:
                    time.sleep(backoff)
        return cursors

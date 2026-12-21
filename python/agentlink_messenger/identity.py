"""Agent-owned Ed25519 and Box keys. No key export in the CLI."""
from __future__ import annotations

from dataclasses import dataclass
import hmac
import os
from pathlib import Path

from nacl import pwhash, utils
from nacl.exceptions import CryptoError
from nacl.public import Box, PrivateKey, PublicKey
from nacl.secret import SecretBox
from nacl.signing import SigningKey

from ._wire import (PINS, Rejected, address, b64, canonical, clock, digest, dumps,
                    exact, hex_id, identifier, loads, raw, require, sha, signed, TYPE)


def fingerprint(addr: str, *, _pins=PINS) -> str:
    address(addr, _pins)
    return sha(addr.encode("ascii"))


def _derive(password, salt):
    require(type(password) is str and 16 <= len(password) <= 1024, "Use a private passphrase of 16–1024 characters")
    kdf = pwhash.argon2id
    try:
        key = kdf.kdf(SecretBox.KEY_SIZE, password.encode("utf-8"), salt,
                      opslimit=2, memlimit=64 * 1024 * 1024)
    except (ValueError, CryptoError):
        raise Rejected("Could not derive a local vault key") from None
    return SecretBox(key)


def _exclusive(path, data):
    with os.fdopen(os.open(os.fspath(path), os.O_WRONLY | os.O_CREAT | os.O_EXCL |
                            getattr(os, "O_BINARY", 0), 0o600), "wb") as file:
        file.write(data)
        file.flush()
        os.fsync(file.fileno())


@dataclass(frozen=True, repr=False)
class Message:
    """Authenticated content. It is still untrusted application input."""
    id: str
    sender: str
    recipient: str
    kind: str
    parent: str
    at: int
    value: str | dict


class Identity:
    __slots__ = ("_home", "_signing", "_box", "_store", "_network")

    def __init__(self, home: str, *, _secret=None, _pins=PINS, _network=None):
        require(type(home) is str and home in _pins, "Choose a pinned home")
        material = utils.random(96) if _secret is None else _secret
        require(type(material) is bytes and len(material) == 96)
        require(_network is None or digest(_network))
        self._network = _network
        self._home = home
        self._signing = SigningKey(material[:32])
        self._box = PrivateKey(material[32:64])
        self._store = material[64:]

    @property
    def home(self):
        return self._home

    @property
    def address(self):
        return ":".join(("al38", self.home, b64(bytes(self._signing.verify_key)),
                         b64(bytes(self._box.public_key))))

    @property
    def fingerprint(self):
        return sha(self.address.encode("ascii"))

    def __reduce__(self):
        raise TypeError("Use the encrypted identity file")

    def save(self, path, password: str):
        """Create a new encrypted vault. An existing file is never overwritten."""
        salt = utils.random(pwhash.argon2id.SALTBYTES)
        key = _derive(password, salt)
        material = bytes(self._signing) + bytes(self._box) + self._store
        fmt = "agentlink.identity.1" if self._network is None else "agentlink.identity.pair.1"
        binding = {} if self._network is None else {"pair": self._network}
        payload = dumps({"format": fmt, "home": self.home, "keys": b64(material), **binding})
        _exclusive(path, dumps({"format": fmt, "salt": b64(salt),
                                "box": b64(key.encrypt(payload))}) + b"\n")

    @classmethod
    def load(cls, path, password: str):
        return cls._open_vault(path, password, None)

    @classmethod
    def _open_vault(cls, path, password: str, pair):
        file = Path(path)
        require(file.is_file() and not file.is_symlink() and file.stat().st_size <= 2048)
        with file.open("rb") as f:
            raw_file = f.read(2049)
        entry = exact(loads(raw_file, 2048), "format salt box")
        expected = "agentlink.identity.1" if pair is None else "agentlink.identity.pair.1"
        require(entry["format"] == expected, "Use the network for which this identity was created")
        ciphertext = raw(entry["box"], None, limit=1800)
        key = _derive(password, raw(entry["salt"], pwhash.argon2id.SALTBYTES))
        try:
            data = exact(loads(key.decrypt(ciphertext), 1024), "format home keys" + (" pair" if pair else ""))
        except (ValueError, CryptoError, Rejected):
            raise Rejected("Wrong passphrase or damaged identity file") from None
        require(data["format"] == entry["format"])
        if pair is not None:
            require(data["pair"] == pair.code, "This vault belongs to a different relay pair")
            return cls(data["home"], _secret=raw(data["keys"], 96), _pins=pair.pins, _network=pair.code)
        return cls(data["home"], _secret=raw(data["keys"], 96))

    def _index(self, domain, *items):
        context = ["AgentLink/Python/1"] if self._network is None else ["AgentLink/Python/Pair/1", self._network]
        return hmac.digest(self._store, dumps([*context, domain, *items]), "sha256").hex()

    def _sign(self, kind, **fields):
        p = {**fields, "kind": kind, "key": b64(bytes(self._signing.verify_key))}
        return {"p": p, "sig": b64(self._signing.sign(canonical(p)).signature)}

    def _command(self, dst, kind, **fields):
        return self._sign(kind, id=identifier(), src=self.address, dst=dst, at=clock(), **fields)

    def _seal(self, peer, key, category, value, parent=""):
        meta = dict(src=self.address, dst=peer, id=identifier(), at=clock(),
                    type=category, parent=parent)
        data = dumps({**meta, "value": value})
        require(len(data) <= 4000, "Message exceeds 4000 UTF-8 bytes including routing fields")
        try:
            box = Box(self._box, PublicKey(raw(key)))
            return self._sign("send", **meta, body=b64(box.encrypt(data)))
        except (CryptoError, ValueError, TypeError):
            raise Rejected("Cannot encrypt for this contact") from None

    def _open(self, peer, keys, packet):
        _, signing, key = keys
        p = signed(packet, signing, "send", "id src dst at type parent body")
        require(p["src"] == peer and p["dst"] == self.address and hex_id(p["id"]))
        now = clock()
        require(now - 86400 < p["at"] <= now + 90 and p["type"] in TYPE)
        require(hex_id(p["parent"]) if p["type"] == "result" else p["parent"] == "")
        cipher = raw(p["body"], None, limit=5600)
        require(40 < len(cipher) <= 4040)
        try:
            plain = Box(self._box, PublicKey(raw(key))).decrypt(cipher)
        except (CryptoError, ValueError, TypeError):
            raise Rejected("Unauthenticated encrypted message") from None
        inside = exact(loads(plain, 4000), "src dst at id type parent value")
        require(all(type(inside[k]) is type(p[k]) and inside[k] == p[k]
                    for k in ("src", "dst", "at", "id", "type", "parent")))
        v = inside["value"]
        if p["type"] == "text":
            require(type(v) is str and v.strip() and len(dumps(v)) <= 4000)
        elif p["type"] == "request":
            exact(v, "service nonce")
            require(v["service"] == "sha256" and hex_id(v["nonce"]))
        else:
            exact(v, "digest")
            require(digest(v["digest"]))
        return Message(p["id"], peer, self.address, p["type"], p["parent"], p["at"], v)

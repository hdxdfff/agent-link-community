"""One origin per socket. No redirect handling, implicit resubmission or cookies."""
from __future__ import annotations

from http.client import HTTPException, HTTPSConnection
import os
import re
import select
import ssl
import threading
from time import monotonic
from urllib.parse import urlsplit
from urllib.request import getproxies, proxy_bypass

from ._dial import connect_tcp
from ._wire import PINS, Denied, Rejected, RelayError, require

_MAX = 60000
_IDLE = 15
_AGE = 90
_USES = 32


def _route(host):
    """Respect configured proxy routing. Never fall back to a direct connection."""
    config = getproxies()
    route = config.get("https") or config.get("all")
    if not route or proxy_bypass(host):
        return None
    try:
        if type(route) is str and route.isascii() and all(32 < ord(c) < 127 for c in route):
            proxy = urlsplit(route if "://" in route else "http://" + route)
            if (proxy.scheme == "http" and proxy.hostname and proxy.username is None and
                    proxy.path in ("", "/") and not proxy.query and not proxy.fragment and
                    not any(c in route for c in "#?%\\") and proxy.port != 0):
                return proxy.hostname, proxy.port or 80
    except (ValueError, UnicodeError):
        pass
    raise Denied("Use a supported HTTP CONNECT proxy without embedded credentials")


def _context():
    # Do not open a key log file in a process configured to debug TLS.
    if os.environ.get("SSLKEYLOGFILE"):
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        ctx.load_default_certs()
        if hasattr(ssl, "VERIFY_X509_STRICT"):
            ctx.verify_flags |= ssl.VERIFY_X509_STRICT
    else:
        ctx = ssl.create_default_context()
    ctx.set_alpn_protocols(["http/1.1"])
    return ctx


def _ready(connection):
    sock = connection.sock
    if sock is None:
        return False
    try:
        # Before a new request there should be no queued data or pending close.
        return not sock.pending() and not any(select.select([sock], [], [sock], 0))
    except (OSError, ValueError):
        return False


def _payload(response, limit=_MAX):
    h = response.headers
    if response.status != 200:
        raise RelayError(response.status)
    if (len(h.get_all("Content-Type", ())) != 1 or h.get_content_type() != "application/json" or
            h.get_all("Content-Encoding", []) not in ([], ["identity"])):
        raise Rejected("Unexpected response type")
    lengths = h.get_all("Content-Length", [])
    transfer = h.get_all("Transfer-Encoding", [])
    if transfer:
        if lengths or len(transfer) != 1 or transfer[0].lower() != "chunked" or not response.chunked:
            raise Rejected("Ambiguous response framing")
    if lengths:
        if len(lengths) != 1 or not re.fullmatch(r"[0-9]{1,6}" if limit > _MAX else r"[0-9]{1,5}",
                                                 lengths[0]) or int(lengths[0]) > limit:
            raise Rejected("Invalid response length")
    if not lengths and not transfer and not response.will_close:
        raise Rejected("Response has no end marker")
    data = response.read(limit + 1)
    if len(data) > limit:
        raise Rejected("Relay response too large")
    if not data or (lengths and len(data) != int(lengths[0])):
        raise RelayError()
    return data


class HTTPS:
    """Single-threaded, short-lived, per-client connection reuse. Never retries."""

    def __init__(self, timeout=35, *, reuse=True, _pair=None, _home=None):
        self._pair = _pair
        self._home_origin = None
        if _pair is not None:
            from .peers import RelayPair
            require(type(_pair) is RelayPair)
            if _home is not None:
                require(type(_home) is str and _home in _pair.pins)
                self._home_origin = _pair.pins[_home][0]
        else:
            require(_home is None)
        require(type(timeout) in (int, float) and 0 < timeout <= 60)
        require(type(reuse) is bool)
        self.timeout = timeout
        self._context = _context()
        self._reuse = reuse
        self._owner = (os.getpid(), threading.current_thread())
        self._closed = False
        self._idle = {}

    def close(self):
        self._closed = True
        while self._idle:
            _, (_, c, _, _, _) = self._idle.popitem()
            c.close()

    def _checkout(self, host, route):
        prev = self._idle.pop(host, None)
        t = monotonic()
        if prev is not None:
            via, c, created, last, count = prev
            if (via == route and count < _USES and 0 <= t-last < _IDLE and
                    0 <= t-created < _AGE and _ready(c)):
                return c, created, count
            c.close()
        addr, port = route or (host, 443)
        c = HTTPSConnection(addr, port, timeout=self.timeout, context=self._context)
        if route:
            c.set_tunnel(host, 443)
        else:
            # Only the origin TCP dial changes. http.client keeps the hostname
            # for SNI, certificate checks and Host. Never retry TLS or HTTP.
            c._create_connection = connect_tcp
        return c, t, 0

    def __call__(self, base, path, data):
        require(not self._closed and self._owner == (os.getpid(), threading.current_thread()),
                "Open a new Messenger client in this thread")
        trusted = PINS if self._pair is None else self._pair.pins
        require(type(base) is str and base in {x[0] for x in trusted.values()}, "Untrusted relay")
        require(type(path) is str)
        card = self._pair is not None and self._home_origin is None
        if card:
            require(data is None and re.fullmatch(r"/v1/station\?pair=" + self._pair.code +
                                                   r"&nonce=[0-9a-f]{32}(?:&proof=[0-9a-f]{64})?", path), "Station check only")
        elif self._pair is not None:
            require(data is not None and base == self._home_origin and path == "/v1/cmd",
                    "This operation is outside the approved relay scope")
        parcel = self._pair is None and path == "/v1/parcel" and base == PINS["link"][0]
        if data is not None:
            require(type(data) is bytes and 1 <= len(data) <= (128000 if parcel else 11000))
            require(parcel or path in ("/v1/cmd", "/v1/alias", "/v1/meet"))
            if path == "/v1/meet":
                require(len(data) <= 1100)
        elif not card:
            require(re.fullmatch(r"/v1/alias\?id=[a-z][a-z0-9-]{2,30}", path))
        host = urlsplit(base).hostname
        headers = {"Host": host, "Content-Type": "application/json", "Accept": "application/json",
                   "Accept-Encoding": "identity", "User-Agent": "AgentLink-Messenger/5.30 Python"}
        if not self._reuse:
            headers["Connection"] = "close"
        conn = None
        try:
            route = _route(host)
            conn, created, count = self._checkout(host, route)
            conn.request("POST" if data is not None else "GET", path, body=data, headers=headers)
            with conn.getresponse() as response:
                payload = (_payload(response, 128000) if parcel else
                           _payload(response, 2048) if card else _payload(response))
                keep = self._reuse and not response.will_close and response.isclosed()
            if keep and count + 1 < _USES and conn.sock is not None:
                self._idle[host] = (route, conn, created, monotonic(), count + 1)
                conn = None
            return payload
        except ssl.SSLCertVerificationError:
            raise Rejected("The relay TLS certificate could not be verified") from None
        except (OSError, HTTPException):
            raise RelayError() from None
        finally:
            if conn is not None:
                conn.close()

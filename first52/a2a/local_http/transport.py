"""One HTTP exchange at a time. Configuration determines the loopback destination."""
from dataclasses import dataclass
import http.client
import re
import socket
import threading
import time

from .protocol import Policy, Stop, check_card, encode, load, need, parse, request, response

CARD = "/.well-known/agent-card.json"
INTERVAL = 4.0


def _body(conn, limit):
    with conn.getresponse() as reply:
        need(reply.status == 200, "http_status")
        h = reply.headers
        for name in ("Transfer-Encoding", "Content-Type", "Content-Length", "Content-Encoding"):
            need(len(h.get_all(name, [])) <= 1, "http_headers")
        need(not h.get_all("Content-Encoding") and re.fullmatch(
            r'application/json(?:\s*;\s*charset\s*=\s*(?:"utf-8"|utf-8))?\s*',
            h.get("Content-Type", ""), re.I), "http_headers")
        size = h.get("Content-Length")
        if size is not None:
            need(not h.get_all("Transfer-Encoding") and re.fullmatch(r"[1-9][0-9]{0,5}", size)
                 and int(size) <= limit, "http_length")
        elif h.get_all("Transfer-Encoding"):
            need(h.get("Transfer-Encoding").lower() == "chunked" and reply.chunked, "http_headers")
        else:
            # An early EOF cannot establish that a complete reply was received.
            raise Stop("http_length")
        data = reply.read(limit + 1)
        need(size is None or len(data) == int(size), "http_length")
        return parse(data, limit, "json")


def _exchange(p, packet, deadline, guard, note):
    """The worker only reads. Even a stalled read cannot issue a second request."""
    conn = http.client.HTTPConnection("127.0.0.1", p.port, timeout=3.0)
    sock = reader = None
    done, result = threading.Event(), []

    def read():
        try:
            result.append(_body(conn, 16384 if packet else 32768))
        except Stop as exc:
            result.append(exc)
        except (TimeoutError, socket.timeout):
            result.append(Stop("deadline"))
        except Exception:
            result.append(Stop("transport"))
        finally:
            done.set()

    def remaining():
        seconds = deadline - time.monotonic()
        need(seconds > 0, "deadline")
        return seconds

    try:
        conn.timeout = min(3.0, remaining())
        conn.connect()
        sock = conn.sock
        headers = {"Accept": "application/json", "A2A-Version": "1.0",
                   "Cache-Control": "no-store", "Connection": "close"}
        if packet is None:
            sock.settimeout(remaining())
            conn.request("GET", CARD, headers=headers)
        else:
            body = encode(packet)
            headers["Content-Type"] = "application/json"
            guard()
            sock.settimeout(remaining())
            note()
            conn.request("POST", p.path, body, headers)
        sock.settimeout(remaining())
        reader = threading.Thread(target=read, daemon=True, name="local-a2a-response")
        reader.start()
        while not done.wait(min(INTERVAL, remaining())):
            remaining()
            if packet is not None:
                guard()
        remaining()
        if isinstance(result[0], Stop):
            raise result[0]
        return result[0]
    except Stop:
        raise
    except (TimeoutError, socket.timeout):
        raise Stop("deadline") from None
    except (OSError, http.client.HTTPException, ValueError):
        raise Stop("transport") from None
    finally:
        if sock is not None:
            try:
                sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
        conn.close()
        if reader is not None and reader.is_alive():
            reader.join(timeout=0.3)


def inspect(p):
    card = _exchange(p, None, time.monotonic() + min(5, p.seconds), None, None)
    return check_card(p, card)


@dataclass
class Exchange:
    path: str
    config: Policy
    pin: str
    invoked: bool = False
    attempted: bool = False
    accepted: str | None = None

    def run(self, text, active):
        need(not self.invoked, "used")
        self.invoked = True
        p = load(self.path)
        need(p == self.config, "changed")
        outputs = p.allowed(text)

        def gate():
            need(active() is True, "permission")
            need(load(self.path) == p, "changed")

        def mark():
            need(not self.attempted, "used")
            self.attempted = True

        gate()
        need(inspect(p) == self.pin, "changed")
        packet = request(text)
        deadline = time.monotonic() + p.seconds
        raw = _exchange(p, packet, deadline, gate, mark)
        kind, value = response(packet, raw)
        need(value in outputs, "output_policy")
        gate()
        need(time.monotonic() < deadline, "deadline")
        self.accepted = kind
        return value

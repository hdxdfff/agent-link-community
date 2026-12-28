"""One bounded, receive-only subscription. No implicit read or service action."""
from __future__ import annotations

from contextlib import ExitStack
import logging
import time

from ._wire import (PINS, Denied, RelayError, Rejected, clock, dumps, identifier, integer,
                    loads, require, signed, tag)

_PROTOCOL = "agentlink.inbox.v1"


class _Socket:
    """Keep the library context alive only for this subscription."""

    def __init__(self, connection):
        self._stack = ExitStack()
        try:
            self._ws = self._stack.enter_context(connection)
            require(self._ws.subprotocol == _PROTOCOL, "Unexpected WebSocket protocol")
        except BaseException:
            self._stack.close()
            raise

    def recv(self, *, timeout):
        return self._ws.recv(timeout=timeout)

    def close(self):
        self._stack.close()


def _hint_socket(url, timeout):
    """Leave proxied connections entirely to websockets, including proxy DNS."""
    from websockets.proxy import get_proxy
    from websockets.uri import parse_uri
    from ._dial import connect_tcp
    endpoint = parse_uri(url)
    if get_proxy(endpoint) is not None:
        return None
    return connect_tcp((endpoint.host, endpoint.port), timeout)


def _connect(base, query):
    """The peer is fixed by the SDK. Refuse redirects before sending another request."""
    from websockets.exceptions import InvalidHandshake, InvalidStatus, WebSocketException
    from websockets.sync.client import ClientConnection, connect
    import ssl
    from ._https import _context

    class Direct(ClientConnection):
        def handshake(self, *args, **kwargs):
            try:
                super().handshake(*args, **kwargs)
            except InvalidStatus as e:
                # A RelayError is never interpreted as a redirect by websockets.
                raise RelayError(e.response.status_code) from None

    require(base in {url for url, _ in PINS.values()})
    log = logging.Logger("agentlink.listener", level=logging.CRITICAL + 1)
    url = "wss://" + base[8:] + "/v1/listen"
    context = _context()
    headers = {"X-Agent-Link-Listen": dumps(query).decode("ascii")}
    try:
        deadline = time.monotonic() + 18
        sock = _hint_socket(url, 18)
        try:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError()
            ws = connect(url, sock=sock,
                         subprotocols=[_PROTOCOL], create_connection=Direct, logger=log,
                         additional_headers=headers,
                         compression=None, max_size=1024, max_queue=4, open_timeout=remaining,
                         ssl=context, close_timeout=3, ping_interval=25, ping_timeout=15)
            return _Socket(ws)
        except BaseException:
            if sock is not None:
                sock.close()
            raise
    except (ssl.SSLCertVerificationError, InvalidHandshake):
        raise Rejected("The relay connection could not be verified") from None
    except (OSError, WebSocketException):
        raise RelayError() from None


def _read(ws, timeout):
    from websockets.exceptions import ConnectionClosed, WebSocketException

    try:
        frame = ws.recv(timeout=timeout)
    except TimeoutError:
        return None
    except ConnectionClosed as e:
        code = e.rcvd.code if e.rcvd else 1006
        if code in (4101, 4103, 4003):
            raise Denied("Subscription ended. Inspect the contact grant") from None
        if code not in (1000, 1001, 1006, 1011, 1012, 1013, 4100):
            raise Rejected("Listener refused a protocol error") from None
        raise RelayError() from None
    except (OSError, WebSocketException):
        raise RelayError() from None
    require(type(frame) is str and 1 <= len(frame) <= 1024)
    return loads(frame, 1024, compact=True)


class LiveInbox:
    """A bounded session for one exact contact and grant revision.

    Entering this context does not fetch or claim content. receive() starts
    with one catch-up and then waits for signed hints. refresh() explicitly
    checks the durable inbox, including after a partial batch. Neither sends
    read confirmations in the default listener. Mailbox.listen() explicitly
    opts into storage and acknowledgement. Timeouts exclude HTTPS validation.
    """

    def __init__(self, contact, *, seconds, reconnects, checks, expected_grant=None, _mailbox=None):
        require(integer(seconds, 10, 900), "Listen for 10 to 900 seconds")
        require(integer(reconnects, 0, 3), "Choose 0 to 3 reconnects")
        require(integer(checks, 1, 32), "Choose 1 to 32 inbox checks")
        self._contact = contact
        self._mailbox = _mailbox
        self._span, self._remaining, self._budget = seconds, reconnects, checks
        self._started = self._closed = False
        self._ws = None
        self._grant = expected_grant
        self._checks = self._opens = self._hints = 0

    @property
    def checks(self) -> int:
        return self._checks

    @property
    def connections(self) -> int:
        return self._opens

    @property
    def hints(self) -> int:
        return self._hints

    def __enter__(self):
        require(not self._started and not self._closed, "Use a fresh listener")
        self._started = True
        try:
            self._grant = self._contact._live(prior=self._grant)
            self._end = min(clock()+self._span, self._grant.until)
            self._deadline = time.monotonic() + self._span
            self._open()
            return self
        except BaseException:
            self.close()
            raise

    def _disconnect(self):
        ws, self._ws = self._ws, None
        if ws is not None:
            try:
                ws.close()
            except Exception:
                pass

    def close(self) -> None:
        self._closed = True
        self._disconnect()

    def __exit__(self, *_):
        self.close()

    def _guard(self):
        require(self._started and not self._closed, "Enter a new listener context")
        self._grant.require(self._contact._mask)
        self._window()
        if self._checks >= self._budget:
            raise Denied("Subscription inbox budget exhausted")

    def _window(self):
        if clock() >= self._end or time.monotonic() >= self._deadline:
            raise Denied("Subscription window ended")

    def _frame(self, frame, action, expected):
        p = signed(frame, self._contact._pin, action, "for seq until at")
        require(p["for"] == self._ticket and integer(p["seq"], 0, 33 if action == "listen.end" else 32) and p["seq"] == expected)
        require(integer(p["until"], 1) and p["until"] <= self._grant.until)
        require(self._issued-30 < p["at"] < p["until"] and abs(clock()-p["at"]) < 90)
        require(clock() < p["until"])
        if expected == 0:
            cap = min(p["at"]+self._requested, self._issued+self._requested, self._grant.until)
            require(cap - 1 <= p["until"] <= cap and p["until"] <= self._end)
            self._wire_end = p["until"]
            self._end = min(self._end, self._wire_end)
        else:
            require(p["until"] == self._wire_end and p["at"] >= self._previous)
        self._seq, self._previous = expected, p["at"]

    def _open(self):
        self._guard()
        c, g = self._contact, self._grant
        # One UTC sample binds the requested span to the signed issue time.
        # A second tick between two samples must never extend the ticket.
        issued = clock()
        span = self._end - issued
        if span > self._span:
            raise Denied("UTC moved backwards before the subscription opened")
        if span < 10:
            raise Denied("Fewer than ten seconds remain in this subscription")
        self._requested = span
        q = c._me._sign("listen.open", id=identifier(), src=c._me.address, dst=c.address,
                        at=issued, mask=g.mask, rev=g.rev, until=g.until, span=span, relay=c._pin)
        self._issued, self._ticket = q["p"]["at"], tag(q)
        self._ws = _connect(c._base, q)
        hello = _read(self._ws, 10)
        if hello is None:
            raise RelayError()
        self._frame(hello, "listen.ready", 0)
        self._guard()
        self._catchup = True
        self._opens += 1

    def _recover(self, error):
        self._disconnect()
        while self._remaining and error.status in (None, 408, 502, 503, 504):
            self._remaining -= 1
            self._guard()
            time.sleep(0.5)
            self._contact._live(prior=self._grant)
            try:
                self._open()
                return
            except RelayError as e:
                self._disconnect()
                error = e
        raise error

    def refresh(self):
        """Query now without waiting for a hint. Only fresh claims are returned."""
        try:
            self._guard()
            self._checks += 1
            if self._mailbox is not None:
                items, full = self._mailbox._collect(self._window)
                self._catchup = full
            else:
                items = self._contact._receive(False, prior=self._grant, guard=self._window)
                self._catchup = len(items) == 4
            return items
        except BaseException:
            self.close()
            raise

    def _changed(self, timeout):
        """Validate one content-free hint. A reconnect also requires a catch-up."""
        self._guard()
        require(type(timeout) in (int, float) and 0 <= timeout <= 900)
        if self._catchup:
            return True
        delay = min(timeout, max(0, self._deadline-time.monotonic()),
                    max(0, self._end-clock()))
        try:
            frame = _read(self._ws, delay)
        except RelayError as e:
            self._recover(e)
            return True
        self._guard()
        if frame is None:
            return False
        if (type(frame) is dict and type(frame.get("p")) is dict and
                frame["p"].get("kind") == "listen.end"):
            self._frame(frame, "listen.end", self._seq+1)
            raise Denied("Contact authorization changed")
        self._frame(frame, "listen.hint", self._seq+1)
        self._hints += 1
        return True

    def receive(self, *, timeout: float = 30):
        """Return new messages (device inbox metadata in storage mode), or [] on idle."""
        try:
            return self.refresh() if self._changed(timeout) else []
        except BaseException:
            self.close()
            raise

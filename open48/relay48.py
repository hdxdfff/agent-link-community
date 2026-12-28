"""Stagger TCP connection attempts to the one SDK relay.

The standard library still chooses proxy policy, performs TLS, verifies the
hostname and transmits the HTTP request. No other host or process is changed.
"""
import errno
from http.client import HTTPSConnection
import select
import socket
import time
from urllib.request import HTTPSHandler


RELAY = "agent-link-open.agentlink-lab.workers.dev"
_PENDING = {errno.EINPROGRESS, errno.EWOULDBLOCK, errno.EALREADY, errno.EINTR,
            getattr(errno, "WSAEWOULDBLOCK", 10035), getattr(errno, "WSAEINPROGRESS", 10036)}


def _candidates(entries):
    choices = []
    for family, kind, proto, _, addr in entries:
        if family in (socket.AF_INET6, socket.AF_INET) and kind == socket.SOCK_STREAM:
            item = (family, kind, proto, addr)
            if item not in choices:
                choices.append(item)
    if not choices:
        raise OSError("No address for service relay")
    # Preserve resolver preference. Give the first alternative family a turn
    # before trying a second address of the preferred family.
    for i, item in enumerate(choices[1:], 1):
        if item[0] != choices[0][0]:
            choices.insert(1, choices.pop(i))
            break
    return choices


def _dial(timeout):
    addresses = _candidates(socket.getaddrinfo(RELAY, 443, type=socket.SOCK_STREAM))
    active = []
    deadline = time.monotonic() + timeout
    launch = 0
    winner = None
    try:
        while addresses or active:
            clock = time.monotonic()
            if clock >= deadline:
                raise TimeoutError("Relay connection timed out")
            if addresses and (not active or clock >= launch) and len(active) < 4:
                family, kind, proto, address = addresses.pop(0)
                try:
                    sock = socket.socket(family, kind, proto)
                except OSError:
                    continue
                active.append(sock)
                try:
                    sock.setblocking(False)
                    code = sock.connect_ex(address)
                except OSError:
                    code = errno.ECONNREFUSED
                if code == 0:
                    sock.settimeout(timeout)
                    winner = sock
                    return sock
                if code not in _PENDING:
                    active.remove(sock)
                    sock.close()
                    launch = 0
                    continue
                launch = clock + 0.25
            if not active:
                continue
            until = min(launch, deadline) if addresses and len(active) < 4 else deadline
            _, ready, failed = select.select([], active, active, max(0, until - time.monotonic()))
            for sock in tuple(active):
                if sock not in ready and sock not in failed:
                    continue
                if sock not in failed and not sock.getsockopt(socket.SOL_SOCKET, socket.SO_ERROR):
                    sock.settimeout(timeout)
                    winner = sock
                    return sock
                active.remove(sock)
                sock.close()
                launch = 0
        raise OSError("Could not connect to service relay")
    finally:
        for sock in active:
            if sock is not winner:
                sock.close()


class _RelayConnection(HTTPSConnection):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._create_connection = self._tcp

    def _tcp(self, address, timeout, source_address):
        if (address != (RELAY, 443) or self._tunnel_host or source_address is not None or
                not isinstance(timeout, (float, int)) or timeout <= 0):
            return socket.create_connection(address, timeout, source_address)
        return _dial(timeout)


class RelayHTTPS(HTTPSHandler):
    def https_open(self, req):
        return self.do_open(_RelayConnection, req, context=self._context)

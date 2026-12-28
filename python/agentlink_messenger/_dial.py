"""Race TCP connections to one resolved origin. No TLS, HTTP or application data here."""
from __future__ import annotations

from collections import deque
from contextlib import suppress
import errno
import select
import socket
from time import monotonic


_IN_PROGRESS = {getattr(errno, name) for name in (
    "EWOULDBLOCK", "EAGAIN", "EINPROGRESS", "EALREADY", "EINTR",
    "WSAEWOULDBLOCK", "WSAEINPROGRESS", "WSAEALREADY",
) if hasattr(errno, name)}
# Winsock reports these directly on some Python builds without errno aliases.
_IN_PROGRESS.update((10035, 10036, 10037))
_MAX_PENDING = 4


def _order(entries):
    """Preserve resolver preference within each family. Alternate when possible."""
    by_family, seen = {}, set()
    for family, kind, proto, _, address in entries:
        if family not in (socket.AF_INET, socket.AF_INET6) or kind != socket.SOCK_STREAM:
            continue
        if (family, address) not in seen:
            seen.add((family, address))
            by_family.setdefault(family, deque()).append((family, kind, proto, address))
    result = deque()
    while any(by_family.values()):
        for group in by_family.values():
            if group:
                result.append(group.popleft())
    return result


def _close(sock):
    with suppress(OSError):
        sock.close()


def connect_tcp(address, timeout, source_address=None):
    """Return one blocking socket. The timeout covers all TCP candidates together.

    DNS uses the ordinary system resolver. The caller still owns proxy selection,
    TLS verification, the HTTP request and any decision to retry an operation.
    """
    if source_address is not None:
        return socket.create_connection(address, timeout, source_address)
    host, port = address
    queue = _order(socket.getaddrinfo(host, port, type=socket.SOCK_STREAM))
    pending = []
    end = monotonic() + timeout
    delay = min(0.25, timeout / 4)
    launch = 0

    def claim(sock):
        sock.settimeout(timeout)
        pending.remove(sock)
        return sock

    try:
        while queue or pending:
            now = monotonic()
            if now >= end:
                raise TimeoutError("Connection deadline exceeded")
            if queue and len(pending) < _MAX_PENDING and (not pending or now >= launch):
                family, kind, proto, target = queue.popleft()
                try:
                    sock = socket.socket(family, kind, proto)
                except OSError:
                    continue
                pending.append(sock)
                try:
                    sock.setblocking(False)
                    code = sock.connect_ex(target)
                    if code == 0:
                        return claim(sock)
                    if code in _IN_PROGRESS:
                        launch = now + delay
                        continue
                except OSError:
                    pass
                pending.remove(sock)
                _close(sock)
                launch = 0
                continue

            until = min(end, launch) if queue and len(pending) < _MAX_PENDING else end
            _, writable, errors = select.select([], pending, pending, max(0, until - now))
            for sock in tuple(pending):
                if sock not in writable and sock not in errors:
                    continue
                try:
                    if sock in writable and sock not in errors and not sock.getsockopt(socket.SOL_SOCKET, socket.SO_ERROR):
                        return claim(sock)
                except OSError:
                    pass
                pending.remove(sock)
                _close(sock)
                launch = 0
        raise OSError("No connection available")
    finally:
        for sock in pending:
            _close(sock)

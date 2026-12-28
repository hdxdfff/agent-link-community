"""No public connections. Socket readiness is driven by a virtual clock."""
from contextlib import ExitStack
import errno
from http.client import HTTPSConnection
import socket
import ssl
from unittest import TestCase, main
from unittest.mock import patch

from relay48 import RELAY, _candidates, _dial, _RelayConnection


V4 = (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", 443))
V6 = (socket.AF_INET6, socket.SOCK_STREAM, 6, "", ("::1", 443, 0, 0))


class Attempt:
    def __init__(self, code, error=0):
        self.code, self.error = code, error
        self.closed = False
        self.timeout = None

    def connect_ex(self, address):
        assert address in [V4[4], V6[4]]
        if isinstance(self.code, OSError):
            raise self.code
        return self.code

    def setblocking(self, value):
        assert value is False

    def settimeout(self, timeout):
        self.timeout = timeout

    def getsockopt(self, level, opt):
        assert level == socket.SOL_SOCKET and opt == socket.SO_ERROR
        return self.error

    def close(self):
        self.closed = True


class RelayTest(TestCase):
    def setUp(self):
        self.stack = ExitStack()
        self.addCleanup(self.stack.close)
        self.clock = 4.0
        self.delays = []
        self.sockets = []
        self.waits = []

    def simulate(self, candidates, sockets, waits):
        self.sockets = sockets
        self.waits = list(waits)
        self.resolve = self.stack.enter_context(patch("relay48.socket.getaddrinfo", return_value=candidates))
        self.factory = self.stack.enter_context(patch("relay48.socket.socket", side_effect=sockets))
        self.stack.enter_context(patch("relay48.time.monotonic", side_effect=lambda: self.clock))
        self.stack.enter_context(patch("relay48.select.select", side_effect=self.wait))

    def wait(self, reads, writes, failed, delay):
        self.assertFalse(reads)
        self.assertEqual(writes, failed)
        self.delays.append(delay)
        action = self.waits.pop(0)
        if action is None:
            self.clock += delay
            return [], [], []
        if isinstance(action, Exception):
            raise action
        return [], [writes[k] for k in action[0]], [writes[k] for k in action[1]]

    def test_healthy_first_family_wins_without_extra_dial(self):
        first = Attempt(errno.EINPROGRESS)
        self.simulate([V6, V4], [first], [([0], [])])
        self.assertIs(_dial(18), first)
        self.resolve.assert_called_once_with(RELAY, 443, type=socket.SOCK_STREAM)
        self.assertEqual(self.factory.call_count, 1)
        self.assertEqual(first.timeout, 18)
        self.assertFalse(first.closed)

    def test_windows_pending_v6_allows_v4_after_quarter_second(self):
        slow, fast = Attempt(10035), Attempt(10035)
        self.simulate([V6, V4], [slow, fast], [None, ([1], [])])
        self.assertIs(_dial(18), fast)
        self.assertEqual(self.delays[0], 0.25)
        self.assertTrue(slow.closed)
        self.assertFalse(fast.closed)
        self.assertEqual(fast.timeout, 18)

    def test_one_deadline_for_both_families(self):
        a, b = Attempt(errno.EINPROGRESS), Attempt(errno.EINPROGRESS)
        self.simulate([V4, V6], [a, b], [None, None])
        with self.assertRaises(TimeoutError):
            _dial(18)
        self.assertEqual(sum(self.delays), 18)
        self.assertTrue(a.closed and b.closed)

    def test_failed_first_address_does_not_delay_next_one(self):
        a, b = Attempt(errno.EINPROGRESS), Attempt(0)
        self.simulate([V6, V4], [a, b], [([], [0])])
        self.assertIs(_dial(18), b)
        self.assertEqual(self.clock, 4)
        self.assertTrue(a.closed)

    def test_failed_writable_socket_is_not_a_connection(self):
        a = Attempt(errno.EINPROGRESS, errno.ECONNREFUSED)
        self.simulate([V6], [a], [([0], [])])
        with self.assertRaises(OSError):
            _dial(18)
        self.assertTrue(a.closed)

    def test_simultaneous_winners_return_only_one_socket(self):
        a, b = Attempt(errno.EINPROGRESS), Attempt(errno.EINPROGRESS)
        self.simulate([V4, V6], [a, b], [None, ([1, 0], [])])
        self.assertIs(_dial(18), a)
        self.assertTrue(b.closed)

    def test_interrupt_closes_all_pending_sockets(self):
        a, b = Attempt(errno.EINPROGRESS), Attempt(errno.EINPROGRESS)
        self.simulate([V4, V6], [a, b], [None, InterruptedError()])
        with self.assertRaises(InterruptedError):
            _dial(18)
        self.assertTrue(a.closed and b.closed)

    def test_resolver_order_deduplicated_and_interleaved(self):
        other = (*V6[:4], ("::1", 443, 0, 1))
        self.assertEqual([v[-1] for v in _candidates([V6, V6, other, V4, V4])], [V6[4], V4[4], other[4]])
        with self.assertRaises(OSError):
            _candidates([])

    def test_proxy_and_non_relay_follow_standard_library(self):
        conn = _RelayConnection(RELAY, timeout=18)
        self.assertIs(_RelayConnection.connect, HTTPSConnection.connect)
        self.assertTrue(conn._context.check_hostname)
        self.assertEqual(conn._context.verify_mode, ssl.CERT_REQUIRED)
        with patch("relay48.socket.create_connection") as system, patch("relay48._dial") as dial:
            conn._tcp(("localhost", 443), 18, None)
            conn._tcp((RELAY, 80), 18, None)
            conn._tcp((RELAY, 443), 18, ("127.0.0.1", 0))
            conn.set_tunnel(RELAY)
            conn._tcp((RELAY, 443), 18, None)
            self.assertEqual(system.call_count, 4)
            dial.assert_not_called()

    def test_tls_failure_never_resubmits_http(self):
        conn = _RelayConnection(RELAY, timeout=18)
        with patch("relay48._dial") as dial, patch.object(
                conn._context, "wrap_socket", side_effect=ssl.SSLCertVerificationError()
        ) as wrap:
            with self.assertRaises(ssl.SSLCertVerificationError):
                conn.request("POST", "/practice/v1/call", body=b"{}")
            dial.assert_called_once_with(18)
            self.assertEqual(wrap.call_args.kwargs["server_hostname"], RELAY)
            dial.return_value.sendall.assert_not_called()
            conn.close()


if __name__ == "__main__":
    main()

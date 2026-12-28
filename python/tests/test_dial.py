"""Only socket doubles and an ephemeral loopback listener. No external calls."""
from __future__ import annotations

from contextlib import ExitStack
import errno
import socket
import ssl
import unittest
from unittest.mock import Mock, patch

from agentlink_messenger import Rejected
from agentlink_messenger import _dial, _https, live
from agentlink_messenger._wire import PINS

V4, V6 = socket.AF_INET, socket.AF_INET6
HOME = PINS["link"][0]


def address(family, n=1):
    target = ("192.0.2."+str(n), 443) if family == V4 else ("2001:db8::"+str(n), 443, 0, 3)
    return family, socket.SOCK_STREAM, socket.IPPROTO_TCP, "", target


class Candidate:
    def __init__(self, outcome, ready=0):
        self.outcome = outcome
        self.ready = ready
        self.closed = 0

    def setblocking(self, value):
        self.blocking = value

    def connect_ex(self, value):
        self.destination = value
        if isinstance(self.outcome, BaseException):
            raise self.outcome
        return self.outcome

    def getsockopt(self, level, name):
        assert (level, name) == (socket.SOL_SOCKET, socket.SO_ERROR)
        return self.ready

    def settimeout(self, seconds):
        self.timeout = seconds

    def close(self):
        self.closed += 1


class Dial(unittest.TestCase):
    def fake(self, answers, sockets, *, pick=None):
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.clock = 0
        self.peak = 0
        self.lookups = stack.enter_context(patch.object(socket, "getaddrinfo", return_value=answers))
        self.created = stack.enter_context(patch.object(socket, "socket", side_effect=sockets))
        stack.enter_context(patch.object(_dial, "monotonic", side_effect=lambda: self.clock))

        def wait(read, write, exceptional, seconds):
            self.assertFalse(read)
            self.assertEqual(write, exceptional)
            self.peak = max(self.peak, len(write))
            if pick:
                return pick(write)
            self.clock += seconds
            return [], [], []
        stack.enter_context(patch.object(_dial.select, "select", side_effect=wait))

    def connect(self, seconds=16):
        return _dial.connect_tcp(("relay.invalid", 443), seconds)

    def test_slow_ipv6_moves_to_ipv4_without_waiting_for_os_timeout(self):
        stalled, success = Candidate(10035), Candidate(0)
        self.fake([address(V6), address(V6, 2), address(V4)], [stalled, success])
        self.assertIs(self.connect(), success)
        self.assertEqual(self.clock, .25)
        self.assertEqual((stalled.closed, success.closed, success.timeout), (1, 0, 16))
        self.assertFalse(stalled.blocking)
        self.assertEqual(stalled.destination, address(V6)[4])
        self.assertEqual(success.destination, address(V4)[4])
        self.lookups.assert_called_once_with("relay.invalid", 443, type=socket.SOCK_STREAM)

    def test_slow_ipv4_moves_to_ipv6_under_the_remaining_budget(self):
        stalled, success = Candidate(errno.EINPROGRESS), Candidate(0)
        self.fake([address(V4), address(V6)], [stalled, success])
        self.assertIs(self.connect(.4), success)
        self.assertLess(self.clock, .4)
        self.assertEqual((stalled.closed, success.closed), (1, 0))

    def test_only_one_address_connected_when_first_is_healthy(self):
        success = Candidate(0)
        self.fake([address(V4), address(V6)], [success])
        self.assertIs(self.connect(), success)
        self.assertEqual(self.created.call_count, 1)

    def test_fast_refusal_moves_on_immediately_and_does_not_reuse_duplicates(self):
        refused, success = Candidate(errno.ECONNREFUSED), Candidate(0)
        self.fake([address(V4), address(V4), address(V6)], [refused, success])
        self.assertIs(self.connect(), success)
        self.assertEqual(self.clock, 0)
        self.assertEqual(refused.closed, 1)
        self.assertEqual(success.destination, address(V6)[4])

    def test_completion_error_and_exceptional_socket_are_not_winners(self):
        cases = [Candidate(errno.EINPROGRESS,errno.ECONNREFUSED), Candidate(10035), Candidate(0)]
        def choose(sockets):
            return [], list(sockets), [v for v in sockets if v is cases[1]]
        self.fake([address(V4), address(V6), address(V6, 2)], cases, pick=choose)
        self.assertIs(self.connect(), cases[2])
        self.assertEqual([v.closed for v in cases], [1,1,0])

    def test_both_ready_connects_release_the_other_candidate(self):
        a, b = Candidate(10035), Candidate(10035)
        def choose(sockets):
            if len(sockets) == 1:
                self.clock += .25
                return [], [], []
            return [], list(sockets), []
        self.fake([address(V4), address(V6)], [a,b], pick=choose)
        self.assertIs(self.connect(), a)
        self.assertEqual((a.closed,b.closed), (0,1))

    def test_all_stalls_are_bounded_by_one_deadline_and_socket_limit(self):
        sockets = [Candidate(errno.EINPROGRESS) for _ in range(9)]
        self.fake([address(V6, i+1) for i in range(9)], sockets)
        with self.assertRaises(TimeoutError):
            self.connect()
        self.assertEqual((self.peak,self.clock), (4,16))
        self.assertEqual(sum(s.closed for s in sockets), self.created.call_count)

    def test_unusable_family_and_connect_exception_close_safely(self):
        bad = Candidate(OSError())
        self.fake([address(V6),address(V4)], [OSError(),bad])
        with self.assertRaises(OSError):
            self.connect()
        self.assertEqual(bad.closed, 1)

    def test_selector_failure_closes_inflight_socket(self):
        candidate = Candidate(errno.EINPROGRESS)
        self.fake([address(V4)], [candidate], pick=Mock(side_effect=KeyboardInterrupt))
        with self.assertRaises(KeyboardInterrupt):
            self.connect()
        self.assertEqual(candidate.closed, 1)

    def test_explicit_source_stays_with_original_socket_api(self):
        with patch.object(socket, "create_connection") as old:
            _dial.connect_tcp(("example.invalid", 443), 8, ("127.0.0.1", 0))
            old.assert_called_once_with(("example.invalid",443),8,("127.0.0.1",0))

    def test_real_loopback_sends_no_initial_data_and_preserves_timeout(self):
        with socket.socket() as server:
            server.bind(("127.0.0.1",0))
            server.listen(1)
            server.settimeout(2)
            with _dial.connect_tcp(server.getsockname(), 2) as connected:
                self.assertEqual(connected.gettimeout(),2)
                with server.accept()[0] as remote:
                    remote.settimeout(.03)
                    with self.assertRaises(TimeoutError):
                        remote.recv(1)
                    connected.sendall(b"one")
                    self.assertEqual(remote.recv(3),b"one")


class Routes(unittest.TestCase):
    def test_connect_proxy_retains_original_dial_and_tunnel(self):
        api = _https.HTTPS()
        self.addCleanup(api.close)
        direct=api._checkout("example.invalid",None)[0]
        proxy=api._checkout("example.invalid",("proxy.invalid",8123))[0]
        self.assertIs(direct._create_connection,_dial.connect_tcp)
        self.assertIs(proxy._create_connection,socket.create_connection)
        self.assertEqual((proxy.host,proxy.port,proxy._tunnel_host),("proxy.invalid",8123,"example.invalid"))
        self.assertTrue(direct._context.check_hostname and proxy._context.check_hostname)
        self.assertEqual(direct._context.verify_mode,ssl.CERT_REQUIRED)

    def test_ws_proxy_keeps_resolver_and_original_routing(self):
        with patch("websockets.proxy.get_proxy",return_value="http://proxy.invalid:8123"), \
             patch.object(_dial,"connect_tcp",side_effect=AssertionError):
            self.assertIsNone(live._hint_socket("wss://example.invalid/v1/listen",18))

    def test_ws_connects_only_once_with_original_hostname_and_tls_context(self):
        s = Mock()
        with patch("websockets.proxy.get_proxy",return_value=None), \
             patch.object(_dial,"connect_tcp",return_value=s) as dial, \
             patch("websockets.sync.client.connect",side_effect=ssl.SSLCertVerificationError()) as handshake:
            with self.assertRaises(Rejected):
                live._connect(HOME, {"opaque": "sample"})
            dial.assert_called_once_with((HOME[8:],443),18)
            self.assertEqual(handshake.call_count,1)
            self.assertIs(handshake.call_args.kwargs["sock"],s)
            self.assertTrue(handshake.call_args.kwargs["ssl"].check_hostname)
            self.assertEqual(handshake.call_args.args,("wss://"+HOME[8:]+"/v1/listen",))
            s.close.assert_called_once()

    def test_https_certificate_rejection_does_not_race_another_request(self):
        api = _https.HTTPS()
        self.addCleanup(api.close)
        with patch.object(_https,"_route",return_value=None), \
             patch.object(_https,"connect_tcp",side_effect=ssl.SSLCertVerificationError()) as dial:
            with self.assertRaises(Rejected):
                api(HOME,"/v1/cmd",b"{}")
            self.assertEqual(dial.call_count,1)

"""Connection reuse never changes authority, trust roots or retry policy."""
from __future__ import annotations

import concurrent.futures
from email.message import Message
import http.client as http
import ssl
import unittest
from unittest.mock import patch

from agentlink_messenger import Identity, Messenger, Denied, Rejected, RelayError
from agentlink_messenger._https import HTTPS, _route
from agentlink_messenger._wire import PINS

A = PINS["link"][0]
B = PINS["summit"][0]
X = "agentlink_messenger._https."


class Response:
    def __init__(self, status=200, body=b'{"v":1}', framing=None, close=False):
        self.status, self.data, self.will_close = status, body, close
        self.headers = Message()
        self.headers["Content-Type"] = "application/json; charset=UTF-8"
        if framing is None:
            framing = [("Content-length", str(len(body)))]
        for k, v in framing:
            self.headers[k] = v
        self.chunked = self.headers.get("Transfer-Encoding") == "chunked"
        self.reads, self.exited = [], False

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.exited = True

    def read(self, amount):
        self.reads.append(amount)
        return self.data[:amount]

    def isclosed(self):
        return self.reads and len(self.data) <= self.reads[0]


class Channel:
    def __init__(self, data, args, opts):
        self.args, self.opts, self.responses = args, opts, data
        self.tunnel = None
        self.calls = []
        self.closed = False
        self.sock = self

    def pending(self):
        return 0

    def set_tunnel(self, host, port):
        self.tunnel = (host, port)

    def request(self, method, path, body, headers):
        assert not self.closed
        self.calls.append((method, path, body, headers))

    def getresponse(self):
        v = self.responses.pop(0)
        if isinstance(v, BaseException):
            raise v
        return v

    def close(self):
        self.closed = True
        self.sock = None


class Pool(unittest.TestCase):
    def setUp(self):
        self.all = []
        self.pending = []
        self.proxies = {}

        def new(*args, **kwargs):
            c = Channel(self.pending, args, kwargs)
            self.all.append(c)
            return c
        for name, mock in [("HTTPSConnection", new), ("getproxies", lambda: self.proxies),
                           ("proxy_bypass", lambda host: False),
                           ("select.select", lambda *args: ([], [], []))]:
            p = patch(X+name, mock)
            p.start()
            self.addCleanup(p.stop)
        self.pool = HTTPS()
        self.addCleanup(self.pool.close)

    def test_proof_relay_only_this_fixed_path_has_the_larger_budget(self):
        for addr, path, size in [(B, "/v1/parcel", 1), (A, "/v1/parcel", 128001),
                                 (A, "/v1/parcel?next=a", 9), (A, "/v1/cmd", 11001),
                                 (A, "/v1/meet", 1101), (B, "/v1/alias", 11001)]:
            with self.assertRaises(Rejected):
                self.pool(addr, path, b"x"*size)
        self.assertEqual(self.all, [])
        response = Response(body=b"y"*128000)
        self.pending.append(response)
        self.assertEqual(len(self.pool(A, "/v1/parcel", b"x"*128000)), 128000)
        self.assertEqual(response.reads, [128001])
        self.assertEqual(len(self.all), 1)
        with self.assertRaises(Rejected):
            self.send(Response(body=b"z"*60001))
        for extra in [None, [("Transfer-Encoding", "chunked")]]:
            self.pending.append(Response(body=b"y"*128001, framing=extra))
            with self.assertRaises(Rejected):
                self.pool(A, "/v1/parcel", b"{}")
        self.assertEqual(sum(len(x.calls) for x in self.all), 4)

    def send(self, result=None, addr=A):
        self.pending.append(result if result is not None else Response())
        return self.pool(addr, "/v1/cmd", b"{}")

    def test_per_host_no_cross_use_and_no_cookie_or_authorization(self):
        first = Response()
        first.headers["Set-Cookie"] = "unused=true"
        self.assertEqual(self.send(first), first.data)
        self.send(addr=B)
        self.send()
        self.assertEqual([len(x.calls) for x in self.all], [2, 1])
        self.assertTrue(first.exited)
        for ch in self.all:
            host, port = ch.args
            self.assertIsNone(ch.tunnel)
            self.assertEqual(port, 443)
            ctx = ch.opts["context"]
            self.assertEqual(ctx.verify_mode, ssl.CERT_REQUIRED)
            self.assertTrue(ctx.check_hostname)
            self.assertIsNone(ctx.keylog_filename)
            for method, _, _, headers in ch.calls:
                self.assertEqual((method, headers["Host"]), ("POST", host))
                self.assertNotIn("Cookie", headers)
                self.assertNotIn("Authorization", headers)
        self.pool.close()
        self.pool.close()
        self.assertTrue(all(x.closed for x in self.all))
        with self.assertRaises(Rejected):
            self.send()

    def test_alias_uses_get_on_the_right_origin(self):
        self.pending.append(Response())
        self.pool(B, "/v1/alias?id=peer", None)
        self.assertEqual(self.all[0].calls[0][:3], ("GET", "/v1/alias?id=peer", None))
        self.assertEqual(self.all[0].args, (B[8:], 443))

    def test_proxy_change_forces_new_channel_and_tunnel(self):
        self.proxies.update(https="http://127.0.0.1:8110")
        self.send()
        self.send()
        a, = self.all
        self.assertEqual(a.args, ("127.0.0.1", 8110))
        self.assertEqual(a.tunnel, (A[8:], 443))
        self.assertEqual(a.calls[0][3]["Host"], A[8:])
        self.proxies["https"] = "http://127.0.0.1:8120"
        self.send()
        self.assertTrue(a.closed)
        self.assertEqual(self.all[-1].args, ("127.0.0.1", 8120))
        with patch(X+"proxy_bypass", return_value=True):
            self.send()
        self.assertIsNone(self.all[-1].tunnel)
        self.assertEqual(len(self.all), 3)

    def test_unsupported_proxy_does_not_fall_back_or_disclose_details(self):
        for url in ["https://example.invalid", "http://test:example@localhost:80",
                    "localhost:no", "http://a/a", "socks5://example.invalid",
                    "proxy.invalid:0", "https:////", "http://localhost:80\n", "http://a#"]:
            self.proxies["https"] = url
            with self.assertRaises(Denied) as e:
                self.pool(A, "/v1/cmd", b"{}")
            self.assertNotIn("example", str(e.exception))
        self.assertFalse(self.all)
        self.proxies.clear()
        self.proxies.update(all="127.0.0.1:9001")
        self.assertEqual(_route("home"), ("127.0.0.1", 9001))

    def test_tls_and_http_refusals_never_retry_a_write(self):
        for failure, error in [(ssl.SSLCertVerificationError(), Rejected), (TimeoutError(), RelayError),
                               (http.RemoteDisconnected(), RelayError), (http.IncompleteRead(b""), RelayError),
                               (KeyboardInterrupt(), KeyboardInterrupt)]:
            self.send()
            channel = self.all[-1]
            with self.assertRaises(error):
                self.send(failure)
            self.assertTrue(channel.closed)
            self.assertEqual(len(channel.calls), 2)
            self.assertEqual(self.pool._idle, {})
        self.assertEqual(len(self.all), 5)

    def test_redirect_error_and_rate_limit_do_not_follow_or_retry(self):
        for n in (301, 302, 307, 308, 401, 403, 409, 429, 503):
            response = Response(status=n)
            response.headers["Location"] = "https://other.invalid/"
            with self.assertRaises(RelayError) as e:
                self.send(response)
            self.assertEqual(e.exception.status, n)
            self.assertFalse(response.reads)
            self.assertTrue(response.exited and self.all[-1].closed)
            self.assertEqual(len(self.all[-1].calls), 1)
        self.assertEqual(len(self.all), 9)

    def test_bad_response_or_partial_read_discards_connection(self):
        cl, te = "Content-Length", "Transfer-Encoding"
        for bad in [[(cl,"7"),(cl,"7")],[(cl,"7"),(te,"chunked")],[(te,"gzip")],
                    [(cl,"-1")],[(cl,"60001")],[(cl,"7,7")],[],[("Content-Type","application/json")],
                    [("Content-Encoding","gzip")]]:
            packet = Response(framing=bad)
            with self.assertRaises(Rejected):
                self.send(packet)
            self.assertTrue(self.all[-1].closed)
            self.assertEqual(packet.reads, [])
        with self.assertRaises(RelayError):
            self.send(Response(body=b"abc", framing=[(cl,"7")]))
        self.assertTrue(self.all[-1].closed)
        large = Response(body=b"x"*60001, framing=[(te,"chunked")])
        with self.assertRaises(Rejected):
            self.send(large)
        self.assertEqual(large.reads, [60001])
        self.assertTrue(self.all[-1].closed)

    def test_eof_chunked_and_valid_full_length(self):
        for _ in range(2):
            self.send(Response(framing=[("Transfer-Encoding","chunked")]))
        self.send(Response(body=b" "*60000))
        self.send(Response(framing=[],close=True))
        self.assertEqual(len(self.all), 1)
        self.assertTrue(self.all[0].closed)
        self.send()
        self.assertEqual(len(self.all), 2)

    def test_rotate_on_idle_connection_lifetime_and_count(self):
        with patch(X+"monotonic") as t:
            for n in range(11):
                t.return_value = n * 10
                self.send()
            self.assertEqual([len(c.calls) for c in self.all], [9, 2])
            t.return_value += 16
            for _ in range(33):
                self.send()
            self.assertEqual([len(c.calls) for c in self.all], [9, 2, 32, 1])
            self.assertTrue(all(c.closed for c in self.all[:-1]))

    def test_explicit_single_use_and_pending_close(self):
        self.send()
        with patch(X+"select.select", return_value=([1], [], [])):
            self.send()
        self.assertTrue(self.all[0].closed)
        c = HTTPS(reuse=False)
        self.addCleanup(c.close)
        for _ in range(2):
            self.pending.append(Response())
            c(A, "/v1/cmd", b"{}")
            self.assertTrue(self.all[-1].closed)
            self.assertEqual(self.all[-1].calls[-1][-1]["Connection"], "close")
        self.assertEqual(len(self.all), 4)

    def test_client_close_and_single_owner(self):
        with Messenger(Identity("link")) as client:
            self.pending.append(Response())
            client._request(A, "/v1/cmd", b"{}")
            self.assertFalse(self.all[0].closed)
        self.assertTrue(self.all[0].closed)
        with self.assertRaises(Rejected):
            Messenger(Identity("link"), reuse_connections=1)
        with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
            with self.assertRaises(Rejected):
                pool.submit(self.pool,A,"/v1/cmd",b"{}").result()
        with patch(X+"os.getpid", return_value=0), self.assertRaises(Rejected):
            self.pool(A, "/v1/cmd", b"{}")
        self.assertEqual(len(self.all), 1)

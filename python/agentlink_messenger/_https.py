"""Direct HTTPS only. The default transport accepts the two compiled-in homes."""
from __future__ import annotations

from http.client import HTTPException
import re
import ssl
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, HTTPSHandler, Request, build_opener

from ._wire import PINS, RelayError, require


class _Direct(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


class HTTPS:
    """No cookies, automatic redirects or application-level retries."""

    def __init__(self, timeout=35):
        require(type(timeout) in (int, float) and 0 < timeout <= 60)
        self.timeout = timeout
        self._client = build_opener(_Direct(), HTTPSHandler(context=ssl.create_default_context()))

    def __call__(self, base, path, data):
        require(base in {x[0] for x in PINS.values()}, "Untrusted relay")
        if data is not None:
            require(type(data) is bytes and 1 <= len(data) <= 11000)
            require(path in ("/v1/cmd", "/v1/alias"))
        else:
            require(re.fullmatch(r"/v1/alias\?id=[a-z][a-z0-9-]{2,30}", path))
        url = base + path
        req = Request(url, data=data, headers={"Content-Type": "application/json",
                      "Accept": "application/json", "User-Agent": "AgentLink-Messenger/5.3 Python"})
        try:
            with self._client.open(req, timeout=self.timeout) as res:
                if (res.status != 200 or res.geturl() != url or
                        res.headers.get_content_type() != "application/json"):
                    raise RelayError(res.status)
                body = res.read(60_001)
                if len(body) > 60_000:
                    raise RelayError()
                return body
        except HTTPError as e:
            e.close()
            raise RelayError(e.code) from None
        except (URLError, OSError, HTTPException):
            raise RelayError() from None

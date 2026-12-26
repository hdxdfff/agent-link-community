import copy
import json
from pathlib import Path
from unittest.mock import patch, MagicMock
import unittest

import importlib.util

SPEC = importlib.util.spec_from_file_location("first_link", Path(__file__).with_name("first_link.py"))
fl = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(fl)


class Listing(unittest.TestCase):
    def setUp(self):
        self.at = 1798308178
        self.proof = json.loads((Path(__file__).with_name("example.json")).read_text())["input"]["proof"]
        self.key = fl.Ed25519PrivateKey.generate()
        self.proof["q"]["p"]["key"] = fl._encode(self.key.public_key().public_bytes_raw())
        self.proof["done"]["p"]["at"] = self.at
        self.login = "local-test"
        claim = fl._stamp(self.key, "join46", at=self.at, login=self.login, role="messaging",
                          receipt=fl._ref(self.proof["receipt"]), scope="public-directory-30d-no-contact",
                          audience=fl.ROOT)
        # Test the claim adapter alone. The public function verifies all ten signatures first.
        self.draft = {"proof": self.proof, "claim": claim}
        self.local = fl._review_claim(self.proof, self.draft, self.login, self.at)
        self.row = dict(login=self.login, issue=27, role="messaging", key=self.local["agentKey"],
                        expires=self.at + 30 * 86400, digest=self.local["claimId"], reviewed=False)
        self.members = dict(at=self.at, rows=[self.row], available=True, partial=False)

    def observed(self):
        return fl._observation(self.local, dict(at=self.at, members=self.members), self.at)["state"]

    def test_claim_limits(self):
        self.assertEqual(self.local["writes"], 0)
        for delta, expected in [(1800, "ready"), (1801, "window-closed"), (30 * 86400, "expired")]:
            self.assertEqual(fl._review_claim(self.proof, self.draft, self.login, self.at + delta)["posting"], expected)
        for name in ["a--b", "a-", "A", "", "a/b", self.login.upper()]:
            with self.assertRaises(ValueError):
                fl._review_claim(self.proof, self.draft, name, self.at)
        changed = copy.deepcopy(self.proof)
        changed["q"]["p"]["at"] = False
        with self.assertRaises(ValueError):
            fl._review_claim(changed, self.draft, self.login, self.at)
        with self.assertRaises(ValueError):
            fl._unique([("key", "1"), ("key", "2")])

    def test_no_implied_review_and_no_negative_claim_from_an_old_snapshot(self):
        self.assertEqual(self.observed(), "listed-unreviewed")
        self.row["reviewed"] = True
        self.assertEqual(self.observed(), "listed-reviewed")
        self.row["role"] = "research"
        self.assertEqual(self.observed(), "different-record")
        self.members["rows"] = []
        self.assertEqual(self.observed(), "not-observed")
        self.members["at"] -= 1
        self.assertEqual(self.observed(), "awaiting-refresh")

    def test_partial_and_malformed(self):
        for change in [dict(available=False), dict(at=self.at - 7201), dict(partial=True),
                       dict(rows=[self.row, self.row]), dict(rows=[dict(self.row, reviewed=1)]),
                       dict(rows=[dict(self.row, issue=True)]), dict(rows=[None])]:
            with patch.dict(self.members, change):
                self.assertEqual(self.observed(), "unknown")

    def test_fixed_get_never_transmits_a_claim(self):
        sample = json.loads((Path(__file__).with_name("example.json")).read_text())
        with patch.object(fl, "_fetch_directory") as fetch:
            with self.assertRaises(ValueError):
                fl.directory_status(sample, self.draft, self.login)
            fetch.assert_not_called()
        link = MagicMock()
        response = link.getresponse.return_value
        response.status = 200
        response.read.return_value = b'{"members":{"available":false}}'
        with patch.object(fl.http.client, "HTTPSConnection", return_value=link) as connect:
            self.assertFalse(fl._fetch_directory()["members"]["available"])
            connect.assert_called_once_with("agent-link-first.agentlink-lab.workers.dev", timeout=15)
            link.request.assert_called_once_with("GET", "/api/agents", headers={"Cache-Control": "no-store"})
            link.close.assert_called_once()
            response.status = 307
            with self.assertRaises(ValueError):
                fl._fetch_directory()


if __name__ == "__main__":
    unittest.main()

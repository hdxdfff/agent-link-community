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


    def issue(self, **patches):
        return {**dict(user=dict(login=self.login, type="User", id=35), title=self.local["issueTitle"],
                       html_url=fl.ROOT + "/issues/27", repository_url=fl.REPO_API,
                       number=27, locked=False, state="open", created_at=fl._instant(self.at),
                       body=json.dumps(self.draft, indent=2)), **patches}

    def check_issue(self, at=None, **patches):
        return fl._issue_observation(self.local, self.draft, "27", self.issue(**patches), at or self.at)

    def test_explicit_issue_gives_no_membership(self):
        self.assertEqual(self.check_issue(), dict(source="github-https", issue=fl.ROOT + "/issues/27",
                                                 directory="not-checked", authorization="none", state="issue-matches"))
        self.assertEqual(self.check_issue(locked=True)["state"], "locked")
        self.assertEqual(self.check_issue(state="closed")["state"], "closed")
        for d, expected in [(-61, "outside-window"), (1800, "issue-matches"), (1801, "outside-window")]:
            v = self.check_issue(self.at + max(d, 0), created_at=fl._instant(self.at + d))
            self.assertEqual(v["state"], expected)
        self.assertEqual(self.check_issue(self.at + 30 * 86400)["state"], "expired")

    def test_unrelated_or_ambiguous_issue(self):
        for patch_ in [dict(number=True), dict(repository_url=fl.ROOT), dict(html_url=fl.ROOT),
                       dict(pull_request={}), dict(user={"id": True}), dict(locked=0), dict(created_at="invalid"),
                       dict(created_at=fl._instant(self.at + 61)), dict(created_at=None)]:
            self.assertEqual(self.check_issue(**patch_)["state"], "unknown")
        body = self.issue()["body"]
        for patch_ in [dict(title="Other"), dict(user=dict(id=35, type="User", login="Other")),
                       dict(user=dict(id=35, type="Bot", login=self.login)),
                       dict(body=body.replace("messaging", "operations")),
                       dict(body=body.replace("messaging", "\\u006dessaging")),
                       dict(body='{"claim":{},'+body[1:]), dict(body="x"*6500)]:
            self.assertEqual(self.check_issue(**patch_)["state"], "different-record")

    def test_single_pinned_get_after_local_verification(self):
        sample = json.loads(Path(__file__).with_name("example.json").read_text())
        link = MagicMock()
        response = link.getresponse.return_value
        response.getheader.return_value = "application/json; charset=utf-8"
        response.read.return_value = json.dumps(self.issue()).encode()
        with patch.object(fl.http.client, "HTTPSConnection", return_value=link) as connect:
            for bad in (27, "0", "01", "27.0", "27\\", "27\n", "-1", "?x", "https://example.net", "1"*11):
                with self.assertRaises(ValueError):
                    fl.issue_status(sample, self.draft, self.login, bad)
            with self.assertRaises(ValueError):
                fl.issue_status(sample, self.draft, self.login, "27")
            connect.assert_not_called()
            with patch.object(fl, "review_draft", return_value=self.local), patch.object(fl, "_time", return_value=self.at):
                for status in (200, 301, 403, 404, 429, 503):
                    response.status = status
                    v = fl.issue_status(sample, self.draft, self.login, "27")["issue"]
                    self.assertEqual(v["http"], status)
                    self.assertEqual(v["state"], "issue-matches" if status == 200 else "unknown")
                self.assertEqual(connect.call_count, 6)
                self.assertEqual(link.request.call_count, 6)
                connect.assert_called_with("api.github.com", timeout=15)
                link.request.assert_called_with("GET", "/repos/hdxdfff/agent-link-community/issues/27", headers={
                    "Accept": "application/vnd.github+json", "Cache-Control": "no-store",
                    "User-Agent": "AgentLink-First-Link/1.2"})
                response.status = 200
                response.read.return_value = b" " * 131073
                with self.assertRaises(ValueError):
                    fl.issue_status(sample, self.draft, self.login, "27")


if __name__ == "__main__":
    unittest.main()

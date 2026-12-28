"""Check the offline service summary and the exact input offered to the local model."""
from pathlib import Path
from types import SimpleNamespace
import tempfile
import unittest
from unittest.mock import patch

import local_check as app


def sample(conflict=False):
    s = dict(accepted=1, disputed=0, cancellationSeen=0, conflicting=0)
    first = {**s, "accepted": 0, "conflicting": 1} if conflict else s.copy()
    return dict(scope="desktop-services", state="review_required" if conflict else "verified",
                outcome="review_required" if conflict else "accepted_both_ways", verified=not conflict,
                signaturesVerified=True, signatures=11 if conflict else 10, codeMatched=True,
                selectedFiles=3 if conflict else 2, distinctRecords=3 if conflict else 2, duplicates=0,
                requests=2, firstCaller=first, otherCaller=s, reusedJobs=0, grantConflicts=0,
                acceptedBothWays=None if conflict else True, historyOnly=True, authorization="none",
                inferenceChecked=False, independentOperators=None, currentRelationship=None,
                executionStopped=None, costStopped=None)


class ServiceReadbackTests(unittest.TestCase):
    def test_only_exact_counts_may_be_offered(self):
        for example in (sample(), sample(True)):
            n = example["selectedFiles"]
            self.assertEqual(app.service_report(example, n), example)
            prompt, answer = app.question(example)
            self.assertNotIn(example["outcome"], prompt)
            self.assertEqual(answer, "CHECK {outcome} {signatures} {state} {authorization}".format(**example))
            for k in example:
                with self.subTest(missing=k), self.assertRaises(app.Rejected):
                    app.service_report({key: value for key, value in example.items() if key != k}, n)
            for k, v in (("peer", "owner"), ("independentOperators", 2), ("executionStopped", True),
                         ("historyOnly", 1), ("verified", int(example["verified"])), ("raw", "content"),
                         ("currentRelationship", True), ("inferenceChecked", True), ("codeMatched", False),
                         ("costStopped", False), ("signatures", 2), ("signatures", 10.0),
                         ("signatures", 810), ("grantConflicts", 12), ("reusedJobs", 5),
                         ("distinctRecords", 0), ("selectedFiles", True), ("acceptedBothWays", False),
                         ("outcome", "other"), ("authorization", "send"), ("state", "ok"),
                         ("firstCaller", {**example["firstCaller"], "id": "label"}),
                         ("otherCaller", {**example["otherCaller"], "accepted": True})):
                with self.subTest(field=k), self.assertRaises(app.Rejected):
                    app.service_report({**example, k: v}, n)

    def test_conflicts_and_unresolved_withdrawals_cannot_appear_as_bilateral_acceptance(self):
        s = sample()
        for key in ("grantConflicts", "reusedJobs"):
            with self.assertRaises(app.Rejected):
                app.service_report({**s, key: 1}, 2)
        for key in ("cancellationSeen", "disputed"):
            other = {**s["otherCaller"], "accepted": 0, key: 1}
            with self.assertRaises(app.Rejected):
                app.service_report({**s, "otherCaller": other}, 2)

    def test_selection_is_fixed_before_inference(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            base, run = root / "base", root / "run"
            base.mkdir()
            run.mkdir()
            mcp = base / app.MCP_FILE
            mcp.write_bytes(b"local fixture only")
            inputs = [base / f"private-{i}" for i in range(6)]
            for i, p in enumerate(inputs):
                p.write_bytes(str(i).encode())
            cfg = dict(mode="services", receipt=inputs[0], result=inputs[1], cancel=inputs[2],
                       code=None, live=True, more=inputs[3:])
            with patch.object(app, "ROOT", base), patch.object(app, "executable", return_value="node"), \
                    patch.object(app, "MCP_SHA", app.sha256(mcp.read_bytes()).hexdigest()):
                argv = app.files(SimpleNamespace(**cfg), run)
                self.assertEqual(argv[2], "services")
                self.assertEqual(len(argv), 9)
                self.assertFalse(any("private-" in v for v in argv))
                inputs[-1].write_bytes(b"changed")
                self.assertEqual(Path(argv[-1]).read_bytes(), b"5")
                with patch.object(app, "verify") as verify, patch.object(app, "model_check") as model:
                    for change in ({"code": "x"*64}, {"result": None}, {"mode": "tasks"},
                                   {"more": [inputs[0]] * 95}, {"cancel": None}):
                        with self.subTest(change=change), self.assertRaises(app.Rejected):
                            app.execute(SimpleNamespace(**{**cfg, **change}), {})
                    verify.assert_not_called()
                    model.assert_not_called()


if __name__ == "__main__":
    unittest.main()

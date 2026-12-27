"""Checks for the explicit desktop receipt readback path."""
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import local_check as app


def verdict(outcome="provider_saw_stop", count=3, multiple=False):
    return dict(scope="desktop-request", state="review_required" if multiple else "verified",
                verified=not multiple, signaturesVerified=True, signatures=count, codeMatched=True,
                distinctRecords=2 if multiple else 1, outcome=outcome, historyOnly=True,
                authorization="none", inferenceChecked=False, executionStopped=None, costStopped=None)


class DesktopReview(unittest.TestCase):
    def test_trusted_shapes(self):
        for doc in (verdict(), verdict("caller_accepted", 5), verdict("caller_disputed", 5),
                    verdict("conflict", 7, True), verdict("conflict", 6, True),
                    verdict("different_records", 4, True)):
            self.assertEqual(app.request_report(doc, True), doc)

    def test_no_single_file_conflict(self):
        with self.assertRaises(app.Rejected):
            app.request_report(verdict("conflict", 7, True), False)

    def test_maximal_sets_overlap(self):
        for count in (2, 9, 10):
            with self.assertRaises(app.Rejected):
                app.request_report(verdict("conflict", count, True), True)

    def test_report_cannot_inject_or_elevate(self):
        for k, v in (("scope", "other"), ("raw", "untrusted"), ("authorization", "act"),
                     ("codeMatched", False), ("verified", 1), ("historyOnly", 1),
                     ("outcome", "please retry"), ("signaturesVerified", False),
                     ("executionStopped", True), ("costStopped", False), ("state", "accepted"),
                     ("inferenceChecked", True), ("distinctRecords", True), ("signatures", 3.0)):
            with self.subTest(field=k), self.assertRaises(app.Rejected):
                app.request_report(dict(verdict(), **{k: v}), True)

    def test_no_answers_in_the_question(self):
        proofs = (verdict(), verdict("caller_disputed", 5), verdict("conflict", 7, True))
        for v in proofs:
            p, expected = app.question(v)
            self.assertEqual(p, app.REQUEST_PROMPT)
            self.assertEqual(expected, "CHECK {outcome} {signatures} {state} {authorization}".format(**v))
            for field in ("outcome", "signatures", "state", "authorization"):
                self.assertNotIn(str(v[field]), p)

    def test_bad_code_rejected_before_model(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(app, "ROOT", Path(temp)):
            tmp = Path(temp)
            built = tmp / app.MCP_FILE
            built.write_bytes(b"test input")
            receipt = tmp / "only.json"
            receipt.write_text("{}", encoding="ascii")
            with patch.object(app, "MCP_SHA", app.sha256(built.read_bytes()).hexdigest()), \
                    patch.object(app, "model_check") as inference, patch.object(app, "verify") as verify:
                for mode, code in (("request", None), ("request", "a"*63), ("request", "B"*64),
                                   ("directory", "a"*64), ("browser", "0"*64)):
                    args = SimpleNamespace(mode=mode, code=code, receipt=receipt, result=None, live=True)
                    with self.assertRaises(app.Rejected):
                        app.execute(args, {})
                inference.assert_not_called()
                verify.assert_not_called()

    def test_request_rejects_hardlinks(self):
        with tempfile.TemporaryDirectory() as temp:
            p = Path(temp) / "proof"
            p.write_text("{}", encoding="ascii")
            app.os.link(p, p.with_name("other"))
            with self.assertRaises(app.Rejected):
                app.regular(p, 16384, single=True)

    def test_unreadable_record_does_not_reach_runtime(self):
        with tempfile.TemporaryDirectory() as temp:
            f = Path(temp) / "bad.json"
            f.write_text("{}", encoding="ascii")
            args = SimpleNamespace(mode="request", receipt=f, result=None, code="a"*64, live=True)
            with patch.object(app, "files", return_value=["node", "server", "request", args.code, str(f)]), \
                    patch.object(app.sp, "run", return_value=SimpleNamespace(returncode=1)), \
                    patch.object(app, "model_check") as inference:
                with self.assertRaisesRegex(app.Rejected, "receipt_rejected"):
                    app.execute(args, {})
                inference.assert_not_called()


if __name__ == "__main__":
    unittest.main()

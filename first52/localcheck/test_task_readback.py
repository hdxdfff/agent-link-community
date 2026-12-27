import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
import local_check as app


def record(outcome="completed", n=1):
    return dict(scope="a2a-task", state="verified", outcome=outcome, verified=True,
                signatures=2*n, distinctRecords=n, codeMatched=True, historyOnly=True,
                authorization="none", independentOwnerVerified=False, inferenceChecked=False,
                executionStopped=None, costStopped=None)


class TaskChecks(unittest.TestCase):
    def test_exact_reports_and_answer(self):
        for value, n in (("completed", 1), ("canceled", 1), ("completed_and_canceled", 2)):
            p = record(value, n)
            self.assertEqual(app.task_report(p, n == 2), p)
            prompt, expected = app.question(p)
            self.assertNotIn(value, prompt)
            self.assertEqual(expected, f"CHECK {value} {2*n} verified none")
            with self.assertRaises(app.Rejected):
                app.task_report(p, n != 2)

    def test_no_nonstandard_fields_or_values_reach_the_model(self):
        for p in (record(), record("completed_and_canceled", 2)):
            pair = p["distinctRecords"] == 2
            for k in p:
                with self.subTest(missing=k), self.assertRaises(app.Rejected):
                    app.task_report({a: b for a, b in p.items() if a != k}, pair)
            for k, v in (("verified", 1), ("signatures", 2.0), ("codeMatched", 1),
                         ("scope", "directory-snapshot"), ("outcome", "retry"),
                         ("executionStopped", True), ("costStopped", False),
                         ("independentOwnerVerified", True), ("inferenceChecked", True),
                         ("raw", "unexpected"), ("historyOnly", False), ("authorization", "send"),
                         ("distinctRecords", True), ("state", "pending"), ("outcome", None)):
                with self.subTest(field=k), self.assertRaises(app.Rejected):
                    app.task_report({**p, k: v}, pair)

    def test_bad_selection_stops_before_model_or_verifier(self):
        with tempfile.TemporaryDirectory() as root, patch.object(app, "ROOT", Path(root)):
            p = Path(root)
            built = p / app.MCP_FILE
            built.write_bytes(b"mock")
            paths = [p / (name + ".json") for name in ("original", "complete", "cancel")]
            for file in paths:
                file.write_bytes(b"{}")
            with patch.object(app, "MCP_SHA", app.sha256(built.read_bytes()).hexdigest()), \
                 patch.object(app, "model_check") as infer, patch.object(app, "verify") as verify:
                x, a, b = paths
                for mode, code, second, last in (("tasks", None, a, None), ("tasks", None, None, b),
                                                 ("tasks", "1"*64, a, b), ("task", "a"*64, a, None),
                                                 ("task", None, None, None), ("task", "z"*64, None, None),
                                                 ("request", "f"*64, a, b), ("directory", None, None, b),
                                                 ("browser", None, None, b)):
                    args = SimpleNamespace(mode=mode, receipt=x, result=second, cancel=last,
                                           code=code, live=True)
                    with self.assertRaises(app.Rejected):
                        app.execute(args, {})
                x.write_bytes(b" "*513)
                args = SimpleNamespace(mode="tasks", receipt=x, result=a, cancel=b, code=None, live=True)
                with self.assertRaises(app.Rejected):
                    app.execute(args, {})
                infer.assert_not_called()
                verify.assert_not_called()

    def test_rejected_or_inflated_proof_cannot_start_inference(self):
        for code, value in [(1, record()), (0, record("completed_and_canceled", 2)),
                            (0, dict(record(), authorization="send")), (0, dict(record(), path="input"))]:
            with patch.object(app, "files", return_value=["node", "server", "task", "a"*64, "selected"]), \
                 patch.object(app.sp, "run", return_value=SimpleNamespace(returncode=code, stdout=app.dump(value))), \
                 patch.object(app, "model_check") as infer, self.assertRaises(app.Rejected):
                try:
                    app.execute(SimpleNamespace(live=True), {})
                finally:
                    infer.assert_not_called()

    def test_internal_names_only(self):
        with tempfile.TemporaryDirectory() as root, patch.object(app, "ROOT", Path(root)):
            p = Path(root)
            (p / app.MCP_FILE).write_bytes(b"mock")
            files = [p / ("owner private " + str(n)) for n in range(3)]
            for i, file in enumerate(files):
                file.write_bytes(bytes([65 + i]))
            tmp = p / "isolated"
            tmp.mkdir()
            args = SimpleNamespace(mode="tasks", code=None, receipt=files[0], result=files[1], cancel=files[2])
            with patch.object(app, "MCP_SHA", app.sha256(b"mock").hexdigest()), \
                    patch.object(app, "executable", return_value="node"):
                argv = app.files(args, tmp)
            self.assertEqual(argv[2], "tasks")
            self.assertEqual([Path(x).read_bytes() for x in argv[3:]], [b"A", b"B", b"C"])
            self.assertNotIn("owner private", str(argv))


if __name__ == "__main__":
    unittest.main()

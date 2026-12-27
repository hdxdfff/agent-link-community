from pathlib import Path
import json
import unittest

from cryptography.exceptions import InvalidSignature
from verify_trial import verify_trial

TRIAL = (Path(__file__).parent / "sample-trial.ndjson").read_bytes()


class ArchivedTrial(unittest.TestCase):
    def test_both_signatures_no_authorization(self):
        item = verify_trial(TRIAL)
        self.assertEqual(item["mode"], "archived")
        self.assertEqual(item["signatures"], 2)
        self.assertEqual(item["authorization"], "none")
        self.assertFalse(item["transportAttested"])
        self.assertFalse(item["callerAuthenticated"])
        self.assertEqual(item, verify_trial(TRIAL.replace(b"\n", b"\r\n")))

    def test_wrong_original_or_borrowed_signature(self):
        for index in (0, 1):
            for field in ("inputId", "marker", "receipt", "result"):
                with self.subTest(index=index, field=field):
                    lines = TRIAL.splitlines()
                    row = json.loads(lines[index])
                    row[field] = json.loads(lines[1-index])[field]
                    lines[index] = json.dumps(row).encode()
                    with self.assertRaises((ValueError, InvalidSignature)):
                        verify_trial(b"\n".join(lines))

    def test_no_inference_from_a_partial_or_duplicated_exchange(self):
        a, b, c = TRIAL.splitlines()
        for value in (
            b"\n".join([b, a, c]), TRIAL + b"\n", a+b"\n"+b, TRIAL + c, b"x"*65537,
            b"\n".join([a, a.replace(b"false", b"true"), c]), TRIAL[:-6],
            TRIAL.replace(b'"id":', b'"id": null,"id":'), TRIAL.replace(b'"pageSize":3', b'"pageSize":3.0'),
            TRIAL.replace(b'"verified":true', b'"verified":1'), TRIAL.replace(b'"op":', b'"x":2,"op":'),
            TRIAL.replace(b'"stream":false', b'"stream":0'),
            TRIAL.replace(b'"empty"', b'"tasks"'), TRIAL.replace(b'"marker":', b'"other":')
        ):
            with self.subTest(length=len(value)), self.assertRaises((ValueError, InvalidSignature)):
                verify_trial(value)


if __name__ == "__main__":
    unittest.main()

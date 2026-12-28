"""AL-R1 scorer controls. Each test runs offline against the three pinned ZIPs."""
from base64 import b64encode
import sys
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from importlib.util import module_from_spec, spec_from_file_location

spec = spec_from_file_location("al_r1_score",Path(__file__).resolve().with_name("score.py"))
score = module_from_spec(spec)
spec.loader.exec_module(score)
folder = None


class Retained(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if folder is None:
            raise unittest.SkipTest("Run test_records.py with the three release ZIPs.")
        cls.samples, cls.controls=score.inputs(folder)
        raw=score.HERE/"raw"/"ubuntu"/"processes.ndjson"
        cls.raw=raw.read_bytes()
        cls.rows=[score.load(line) for line in cls.raw.splitlines()]

    def test_retained_run(self):
        result=score.score(folder)
        self.assertTrue(score.supports(result))
        self.assertEqual({"SA":{"A":4,"S":5},"SD":{"D":4,"S":5},"AD":{"A":1,"D":1}},
                         result["ordersByFirstTerminal"])
        self.assertIsNone(result["liveEffects"])
        self.assertIsNone(result["externalAdmission"])
        self.assertEqual([6,6,5],[len(cases) for cases in result["negativeBaselines"].values()])

    def test_missing_row_stays_unknown(self):
        data={k:k.encode() for k in score.NORMAL if k!="SA"}
        self.assertEqual(score.compare_pairs(data)["unscored"],11)
        result=score.score(folder)
        result["counts"].update(missing=1,valid=143)
        self.assertFalse(score.supports(result))

    def test_changed_archive_is_never_opened(self):
        with tempfile.TemporaryDirectory() as temp:
            sample=next(iter(score.load((score.HERE/"sources.json").read_bytes())["releases"].values()))
            (Path(temp)/sample["filename"]).write_bytes(b"unrelated input")
            with patch.object(score,"ZipFile") as z,self.assertRaises(ValueError):
                score.inputs(Path(temp))
            z.assert_not_called()

    def test_refusal_requires_exact_output(self):
        row=next(x for x in self.rows if x["case"]=="X" and x["release"]=="IDX")
        err=score.decoded(row["stderr"])
        def check(r,s,e):
            return score.decision(r,s,e,"ubuntu",self.samples)
        self.assertEqual(check(row,b"",err),"pass")
        self.assertEqual(check({**row,"status":"timeout"},b"",err),"missing")
        self.assertEqual(check({**row,"status":"spawn_failed"},b"",err),"missing")
        self.assertEqual(check({**row,"exit":True},b"",err),"missing")
        self.assertEqual(check(row,b"{}",err),"failed")
        self.assertEqual(check(row,b"",b"something went wrong\n"),"failed")

    def test_duplicate_keys_and_unproved_claims(self):
        row=next(x for x in self.rows if x["case"]=="AS" and x["release"]=="IDX")
        original=score.decoded(row["stdout"])
        parsed=score.load(original)
        for extra in [dict(verified=True),dict(codeMatched=1),dict(executionStopped=True),
                      dict(terminalOrder="first"),dict(independentOperators=True),
                      dict(signatures=7.0),dict(referenceViewSha256="0"*64),
                      dict(observations=["caller_disputed","provider_saw_stop"])]:
            altered=score.canonical({**parsed,**extra})+b"\n"
            self.assertEqual(score.decision(row,altered,b"","ubuntu",self.samples),"failed")
        dup=b'{"verified":true,'+original[1:]
        self.assertEqual(score.decision(row,dup,b"","ubuntu",self.samples),"failed")

    def test_first_record_or_report_hash_cannot_recover_the_other_decision(self):
        for label in ("M13","M14"):
            rows={r["case"]:score.decoded(r["stdout"]) for r in self.rows
                  if r["reader"]=="node" and r["case"] in score.NORMAL and r["release"]==label}
            intact=score.compare_pairs(rows)
            self.assertEqual(4,intact["distinctTogether"])
            self.assertEqual(intact,score.compare_pairs({k:score.sha(v) for k,v in rows.items()}))
            first=score.compare_pairs({k:rows[k[0]] for k in rows})
            self.assertGreater(first["equivalentSplit"],0)
            self.assertGreater(first["distinctTogether"],4)

    def test_reencoded_tampering_detected(self):
        original=self.rows[0]["stdout"]
        other={**original,"base64":b64encode(b"{}").decode("ascii")}
        with self.assertRaises(ValueError):
            score.decoded(other)
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/"processes.ndjson"
            path.write_bytes(self.raw.replace(b"\n",b"\r\n"))
            with self.assertRaises(ValueError):
                score.checked_file(path,score.pin(self.raw,"application/x-ndjson"),"application/x-ndjson")


if __name__=="__main__":
    if len(sys.argv)!=2:
        sys.exit("Use python -IB test_records.py ARCHIVE_FOLDER")
    folder=Path(sys.argv.pop())
    unittest.main()

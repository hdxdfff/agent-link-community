"""Boundary checks for the local, opt-in receipt comparison."""
from itertools import combinations
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from cryptography.exceptions import InvalidSignature

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
import compare as lab
import receipt_index as reader


class IndexChecks(unittest.TestCase):
    def setUp(self):
        context=TemporaryDirectory()
        self.addCleanup(context.cleanup)
        self.d=Path(context.name)
        self.saved,_=lab.stage(self.d)
        self.pin=self.d/"code.txt"

    def report(self,key):
        return reader.compare(self.pin,*(self.d/(lab.LABELS[s]+".json") for s in key))

    def test_all_arrangements_match_independent_projection(self):
        rows={k:self.report(k) for k in lab.arrangements()}
        self.assertEqual(12,len(rows))
        old_equal=equal=same=0
        for k,r in rows.items():
            self.assertEqual(lab.expected(self.d,k)[1],r)
            self.assertNotIn(self.saved,json.dumps(r))
            self.assertIsNone(r["executionStopped"])
            self.assertIsNone(r["costStopped"])
            self.assertIsNone(r["terminalOrder"])
            self.assertIsNone(r["independentOperators"])
            self.assertEqual(r["authorization"],"none")
        for a,b in combinations(rows,2):
            before=lab.expected(self.d,a)[0]==lab.expected(self.d,b)[0]
            after=rows[a]==rows[b]
            self.assertEqual(after,set(a)==set(b))
            self.assertEqual(after,rows[a]["referenceViewSha256"]==rows[b]["referenceViewSha256"])
            old_equal+=before
            equal+=after
            same+=set(a)==set(b)
        self.assertEqual((10,6,6),(old_equal,equal,same))

    def test_stop_does_not_include_signed_call(self):
        self.assertFalse(self.report("SS")["signedCallIncluded"])
        self.assertTrue(self.report("SD")["signedCallIncluded"])
        self.assertEqual(3,self.report("S")["signatures"])
        self.assertEqual(6,self.report("DA")["signatures"])
        self.assertEqual(7,self.report("DS")["signatures"])

    def test_no_priority_from_record_order(self):
        for key,counts in [("SA",{"S":5,"A":4}),("SD",{"S":5,"D":4}),("AD",{"A":1,"D":1})]:
            for variant in [key,key[::-1]]:
                digest,records,ends=lab.reference_case(self.d,variant)
                self.assertEqual(counts,lab.orders(records,ends))
                checked=self.report(variant)
                self.assertEqual(digest,checked["referenceViewSha256"])
                self.assertIsNone(checked["terminalOrder"])
                self.assertFalse(checked["verified"])

    def test_bad_record_in_either_position_is_silent(self):
        for args in [("changed",),("changed","accept"),("accept","changed")]:
            cmd=[sys.executable,"-IB",str(HERE/"receipt_index.py"),str(self.pin)]
            p=subprocess.run(cmd+[str(self.d/(x+".json")) for x in args],capture_output=True,timeout=12)
            self.assertEqual(1,p.returncode)
            self.assertEqual(b"",p.stdout)
            self.assertNotIn(self.saved.encode(),p.stderr)
            self.assertNotIn(str(self.d).encode(),p.stderr)

    def test_one_code_and_bounded_regular_files(self):
        good=self.report("SA")
        self.pin.write_bytes(b"\xef\xbb\xbf"+self.saved.encode()+b"\r\n")
        self.assertEqual(good,self.report("AS"))
        for invalid in (self.saved+"\n\n","",self.saved.upper(),self.saved+"\x00","-"*128):
            self.pin.write_bytes(invalid.encode())
            with self.assertRaises(ValueError):
                self.report("SA")
        self.pin.write_bytes(self.saved.encode())
        other=self.d/"second-name"
        os.link(self.pin,other)
        with self.assertRaises(ValueError):
            self.report("SA")
        other.unlink()
        self.assertEqual(good,self.report("SA"))
        with self.assertRaises(ValueError):
            self.report("SAD")

    def test_duplicate_properties_and_different_files(self):
        for filename in ("stop.json","accept.json"):
            p=self.d/filename
            raw=p.read_bytes()
            data=json.loads(raw)
            key=next(iter(data))
            duplicate=b"{"+lab.encode(key)+b":"+lab.encode(data[key])+b","+raw[1:]
            p.write_bytes(duplicate)
            with self.assertRaises(ValueError):
                self.report("AS")
            p.write_bytes(raw)
        with self.assertRaises(ValueError):
            reader.compare(self.d/"wrong.txt",self.d/"dispute.json")

    def test_changed_request_must_be_verified_before_hashing(self):
        with self.assertRaises(InvalidSignature):
            reader.compare(self.pin,self.d/"changed.json")
        with self.assertRaises(ValueError):
            reader.compare(self.pin)


if __name__=="__main__":
    unittest.main()

"""Real signed Node.js fixture and offline Python SDK, with no external network."""
import copy
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
from unittest.mock import patch
import unittest

from cryptography.exceptions import InvalidSignature
import first_link as fl


@unittest.skipUnless(shutil.which("node"), "Node.js 22+ is required by this interop fixture")
class Interop(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        fixture = Path(__file__).with_name("directory-fixture.mjs")
        cls.record = json.loads(subprocess.check_output(["node", str(fixture)], timeout=12))

    def setUp(self):
        d = self.record
        self.login, self.draft = d["login"], d["draft"]
        self.at, self.packet = d["at"], d["examples"][0]["packet"]
        with self.assertRaises(ValueError):
            fl.check_directory(self.packet)
        pins = patch.multiple(fl, **d["pins"])
        pins.start()
        self.addCleanup(pins.stop)
        clock = patch.object(fl, "_time", return_value=self.at)
        self.clock = clock.start()
        self.addCleanup(clock.stop)

    def test_all_five_observations_match_the_js_sdk(self):
        with patch("http.client.HTTPSConnection", side_effect=AssertionError):
            for case in self.record["examples"]:
                result = fl.check_directory(case["packet"], self.draft, self.login)
                self.assertEqual(result, case["expected"])
                self.assertTrue(result["historyOnly"])
                self.assertFalse(result["currentGrantChecked"])
                self.assertEqual(result["authorization"], "none")
        self.assertEqual([x["expected"]["stateAtObservation"] for x in self.record["examples"]],
                         ["listed-reviewed", "listed-unreviewed", "listed-unreviewed", "not-observed", "awaiting-refresh"])

    def test_no_review_inference_from_a_modified_or_unsigned_row(self):
        for index, value in enumerate(("b"*64, 33, self.at+300, False)):
            bad = copy.deepcopy(self.packet)
            bad["rows"][0][index] = value
            with self.assertRaises(ValueError):
                fl.check_directory(bad)
        with self.assertRaises(ValueError):
            fl.check_directory(dict(self.packet, extra=[]))
        bad = copy.deepcopy(self.packet)
        bad["seal"]["p"]["at"] += 1
        with self.assertRaises(InvalidSignature):
            fl.check_directory(bad)

    def test_stale_capture_retains_history_without_live_review(self):
        self.clock.return_value = self.at+10
        self.assertTrue(fl.check_directory(self.packet)["historyOnly"])
        with self.assertRaises(ValueError):
            fl._read_directory(self.packet, None, True)
        self.clock.return_value = self.at-21
        with self.assertRaises(ValueError):
            fl.check_directory(self.packet)

    def test_one_get_no_credentials_or_user_selected_input(self):
        with patch("http.client.HTTPSConnection") as net:
            for d,login in ((self.draft,self.login.upper()), ({},self.login), (None,self.login)):
                with self.assertRaises((ValueError,KeyError)):
                    fl.capture_directory(d, login)
            net.assert_not_called()
            conn = net.return_value
            res = conn.getresponse.return_value
            res.status = 200
            res.getheader.return_value = "application/json; charset=utf-8"
            res.read.return_value = fl._json(self.packet).encode()
            checked = fl.capture_directory(self.draft,self.login)
            self.assertEqual(checked["summary"]["stateAtObservation"],"listed-reviewed")
            self.assertFalse(checked["summary"]["historyOnly"])
            self.assertNotIn(self.login, fl._json(checked))
            net.assert_called_once_with("agent-link-first.agentlink-lab.workers.dev",timeout=15)
            conn.request.assert_called_once_with("GET","/api/directory-receipt",headers={"Cache-Control":"no-store"})
            conn.close.assert_called_once()

    def test_no_overwrite_no_partial_output_on_failure(self):
        with tempfile.TemporaryDirectory() as d, patch("http.client.HTTPSConnection") as net:
            path = Path(d)/"new.json"
            path.write_bytes(b"original")
            with self.assertRaises(FileExistsError):
                fl._capture_to(path,None,None)
            self.assertEqual(path.read_bytes(),b"original")
            net.assert_not_called()
            res = net.return_value.getresponse.return_value
            res.status = 200
            res.getheader.return_value = "application/json"
            bad = fl._json(self.packet).replace('{"rows":', '{"rows":[],"rows":').encode()
            other = path.with_name("copy.json")
            for data in [b"!"*32769,b"{}",bad]:
                res.read.return_value = data
                with self.assertRaises(ValueError):
                    fl._capture_to(other,None,None)
                self.assertFalse(other.exists())
            res.status = 503
            with self.assertRaises(ValueError):
                fl._capture_to(other,None,None)
            self.assertFalse(other.exists())
            res.status = 200
            res.read.return_value = fl._json(self.packet).encode()
            self.assertTrue(fl._capture_to(other,None,None)["verified"])
            self.assertEqual(fl._read(other),self.packet)

    def test_local_proofs_are_bounded_ordinary_files(self):
        import os
        with tempfile.TemporaryDirectory() as d:
            file = Path(d)/"saved"
            file.write_text('{"one":1}')
            self.assertEqual(fl._read(file),{"one":1})
            with self.assertRaises(ValueError):
                fl._read(file,5)
            with self.assertRaises(ValueError):
                fl._read(Path(d))
            if os.name == "posix":
                link = Path(d)/"alias"
                link.symlink_to(file)
                with self.assertRaises(ValueError):
                    fl._read(link)
                pipe = Path(d)/"unused-pipe"
                os.mkfifo(pipe)
                with self.assertRaises(ValueError):
                    fl._read(pipe)

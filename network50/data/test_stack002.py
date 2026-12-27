"""Public fixture interpreter tests. No downloads, tools, keys or live traffic."""
from dataclasses import replace
import importlib.util
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("stack002_public_test",Path(__file__).with_name("stack002.py"))
review = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = review
spec.loader.exec_module(review)


class Recording(unittest.TestCase):
    def setUp(self):
        pieces=[(b"x",b"X"),(b"y",b"Y"),(b"z",b"Z")]
        self.view=dict(pieces=pieces,sender=2,retry=2,final_marker=(b"p",b"P"))
        self.observed=[]

        def add(label,part,kind,via):
            message,subject=pieces[part-1]
            for leg in (0,1):
                self.observed.append(review.Hop(len(self.observed)+1,kind,leg,via,2 if kind==5 else 1,
                                        message,subject,label,review.digest(label)))

        add(b"1",1,5,3)
        add(b"2",1,6,3)
        add(b"3",2,5,3)
        add(b"4",2,5,4)
        add(b"5",2,6,4)
        add(b"6",3,5,4)
        add(b"7",3,6,4)
        self.observed.append(review.Hop(15,5,0,4,2,b"p",b"P",b"8",review.digest(b"8")))

    def read(self,complete=True):
        return review.observe_packets(self.observed,**self.view,complete=complete)

    def test_forwarding_and_retry_have_distinct_units(self):
        r=self.read()
        self.assertEqual(r["status"],"consistent")
        self.assertEqual(r["expectedPieces"],3)
        self.assertEqual(r["dataPacketsBothLegs"],4)
        self.assertEqual(r["receiptPacketsBothLegs"],3)
        self.assertEqual(r["pieceChainsBothLegs"],3)
        self.assertEqual(r["finalProbeObservedLegs"],1)

    def test_b_observations_alone_remain_inconclusive(self):
        r=review.visibility(self.observed,self.view)
        self.assertEqual(r["endpointB"]["receiptPacketIds"],3)
        self.assertEqual(r["endpointB"]["twoLegReceiptPairs"],0)
        self.assertEqual(r["primaryRouter"]["receiptFrames"],2)
        self.assertEqual(r["primaryRouter"]["receiptPacketIds"],1)
        self.assertEqual(r["alternateRouter"]["completePieceChains"],1)
        self.assertEqual({k['wholeRun'] for k in r.values()},{"inconclusive"})

    def test_unknown_capture_coverage_never_claims_complete(self):
        self.assertEqual(self.read(False)["status"],"inconclusive")

    def test_counts_alone_do_not_agree_on_packet_identity(self):
        def read_digest():
            return review.observations_digest(self.observed, self.view["pieces"], self.view["final_marker"])
        counters = self.read()
        prior = read_digest()
        for i in [6, 7]:
            self.observed[i] = replace(self.observed[i], packet=b"fresh")
        self.assertEqual(self.read(), counters)
        self.assertNotEqual(read_digest(), prior)

    def test_one_leg_missing_under_both_assumptions(self):
        self.observed.pop(2)
        self.assertEqual(self.read()["status"],"mismatch")
        partial=self.read(False)
        self.assertEqual(partial["status"],"inconclusive")
        self.assertEqual(partial["unpairedPackets"],1)
        self.assertEqual(partial["pieceChainsBothLegs"],2)

    def test_any_local_coverage_gap_is_inconclusive(self):
        all_records=list(self.observed)
        for i in range(len(all_records)):
            self.observed=all_records[:i]+all_records[i+1:]
            self.assertEqual(self.read(False)["status"],"inconclusive",i)
            self.assertEqual(self.read(True)["status"],"mismatch",i)

    def test_no_frames_is_not_a_success(self):
        self.observed=[]
        self.assertEqual(self.read(False)["status"],"inconclusive")
        self.assertEqual(self.read()["status"],"mismatch")

    def test_disagreement_survives_unrelated_gaps(self):
        self.observed.pop(8)
        self.observed[1]=replace(self.observed[1],forwarded_digest=b"other")
        self.assertEqual(self.read(False)["status"],"mismatch")
        self.assertIn("forwarded-fields",self.read(False)["issues"])

    def test_marker_has_no_forward_in_this_fixture(self):
        self.observed.append(replace(self.observed[-1],index=16,leg=1))
        self.assertIn("unexpected-final-leg",self.read()["issues"])

    def test_receipt_cannot_precede_retried_data(self):
        self.observed[8]=replace(self.observed[8],index=7)
        self.observed[6]=replace(self.observed[6],index=9)
        self.assertIn("piece-order",self.read()["issues"])

    def test_same_message_retry_needs_new_packet_identity(self):
        for k in [6,7]:
            self.observed[k]=replace(self.observed[k],packet=self.observed[4].packet)
        self.assertIn("repeated-leg",self.read()["issues"])

    def test_wrong_relay_receipt_not_creditable(self):
        for k in [8,9]:
            self.observed[k]=replace(self.observed[k],via=3)
        self.assertIn("unexpected-via",self.read()["issues"])

    def test_receipt_digest_and_sender_both_matter(self):
        for mutation in ({"source":2},{"content_id":b"X"}):
            saved=self.observed.copy()
            for k in [8,9]:
                self.observed[k]=replace(self.observed[k],**mutation)
            self.assertIn("direction-or-digest",self.read(False)["issues"])
            self.observed=saved

    def test_repeated_observation_is_not_a_second_good_receipt(self):
        self.observed.insert(3,self.observed[3])
        for complete in [True,False]:
            self.assertIn("duplicate-position",self.read(complete)["issues"])
            self.assertEqual(self.read(complete)["status"],"mismatch")

    def test_every_gap_including_final_marker(self):
        self.assertEqual(review.check_coverage(self.observed, self.view), {
            "oneObservationRemoved": 15, "unknownCoverageInconclusive": 15,
            "claimedCompleteRejected": 15, "lostOnePieceChain": 14,
            "allPiecesVisibleButMarkerAbsent": 1,
        })

    def test_same_original_positions_regardless_of_collection_order(self):
        self.observed.reverse()
        self.assertEqual(self.read()["status"], "consistent")

    def test_incorrect_coverage_flag_rejected(self):
        with self.assertRaises(review.EvidenceError):
            self.read("false")

    def test_contradiction_withholds_piece_credit(self):
        self.observed[5] = replace(self.observed[5], forwarded_digest=b"disagreement")
        self.assertIsNone(self.read(False)["pieceChainsBothLegs"])

    def test_unobserved_message_not_in_plan(self):
        self.observed[2]=replace(self.observed[2],message=b"unknown")
        self.assertIn("foreign-piece",self.read()["issues"])

    def test_modified_fixture_never_reaches_decoding(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(review,"endpoint_review") as decide:
            for k in review.PINS:
                Path(temp,k).write_bytes(b"not the historical fixture")
            with self.assertRaises(review.EvidenceError):
                review.audit(Path(temp))
            decide.assert_not_called()

    def test_only_regular_files_allowed(self):
        with tempfile.TemporaryDirectory() as temp:
            folder=Path(temp)
            name=next(iter(review.PINS))
            (folder/name).mkdir()
            with self.assertRaises(review.EvidenceError):
                review.pinned(folder,name)

    def test_fixed_public_payload_boundaries(self):
        total=8193
        h=review.digest(bytes(i%251 for i in range(total)))
        a=review.public_chunk(total,h,b"1"*16,1)
        b=review.public_chunk(total,h,b"1"*16,65)
        self.assertNotEqual(a,b)
        self.assertTrue(all(len(item)==32 for item in a+b))
        for n in [0,66]:
            with self.assertRaises(review.EvidenceError):
                review.public_chunk(total,h,b"1"*16,n)

    def test_missing_or_duplicate_counter(self):
        from collections import Counter
        active,seen={(1,3):b"q"*32},Counter()
        one=b"q"*32+(1).to_bytes(8,"big")
        review.check_session(1,3,one,active,seen)
        with self.assertRaises(review.EvidenceError):
            review.check_session(1,3,one,active,seen)
        with self.assertRaises(review.EvidenceError):
            review.check_session(3,1,one,active,seen)


if __name__=="__main__":
    unittest.main()

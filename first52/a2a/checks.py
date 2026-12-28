"""Offline tests for one approved challenge and the attempt boundary."""
import hashlib
import tempfile
from pathlib import Path
from unittest import TestCase, main as test_main
from unittest.mock import patch

from click49.sdk.agentlink_a2a import CountBytes
from first52.a2a.quickstart import ChecksumExecutor, answer_once, main, trial


class Starter(TestCase):
    seed = "81" * 16

    def test_no_arguments_never_use_network(self):
        with patch("first52.first_link._post") as post:
            self.assertIn("offline", main([]))
            self.assertFalse(main(["check"])["publicExchange"])
            self.assertEqual(main(["--help"]), main([]))
            post.assert_not_called()

    def test_seed_once(self):
        respond = answer_once(ChecksumExecutor())
        self.assertEqual(respond(self.seed), hashlib.sha256(self.seed.encode()).hexdigest())
        with self.assertRaises(ValueError):
            respond(self.seed)

    def test_invalid_seed(self):
        for x in [None, {}, "x", self.seed + "\n", "a"*31, "A"*32, "ignored", "0"*33]:
            with self.subTest(x=x), self.assertRaises(ValueError):
                answer_once(ChecksumExecutor())(x)

    def test_wrong_executor_never_signs(self):
        respond = answer_once(CountBytes())
        with self.assertRaises(ValueError):
            respond(self.seed)
        with self.assertRaises(ValueError):
            respond(self.seed)

    def test_bad_enrollment_parameters(self):
        with tempfile.TemporaryDirectory() as d, patch("first52.first_link._post") as post:
            directory = str(Path(d)/"trial")
            for value in [{}, "x", {"login":"bad--login","role":"research"},
                          {"login":"valid","role":"admin"},{"login":"good","role":"research","extra":True}]:
                with self.subTest(value=value), self.assertRaises(ValueError):
                    trial(ChecksumExecutor(), directory, value)
            self.assertFalse(Path(directory).exists())
            post.assert_not_called()

    def test_malformed_reply_never_reaches_executor(self):
        with tempfile.TemporaryDirectory() as d, \
                patch("first52.first_link._post", return_value={"q":{},"r":{},"f":{},"w":{}}) as post, \
                patch.object(ChecksumExecutor, "execute") as execute:
            target = Path(d)/"first"
            with self.assertRaises((KeyError, ValueError)):
                trial(ChecksumExecutor(), str(target))
            self.assertEqual(list(target.iterdir()), [])
            with self.assertRaises(FileExistsError):
                trial(ChecksumExecutor(), str(target))
            post.assert_called_once()
            execute.assert_not_called()

    def test_existing_target_untouched(self):
        with tempfile.TemporaryDirectory() as d, patch("first52.first_link._post") as post:
            p = Path(d)/"proof.json"
            p.write_bytes(b'keep')
            with self.assertRaises(FileExistsError):
                trial(ChecksumExecutor(), d)
            self.assertEqual(p.read_bytes(), b'keep')
            post.assert_not_called()

    def test_listener_uses_explicit_limits_and_never_infers_acceptance(self):
        with patch('first52.a2a.quickstart.serve_executor_session', return_value=dict(
                limit=1, answered=1, offlineWaits=0, recoveredPolls=0, reason='limit')) as listen:
            for args in ([], ['1'], ['1', '0'], ['01', '30'], ['4', '30'], ['1', '3601'], ['2', '30', '1']):
                with self.assertRaises(ValueError):
                    main(['listen', *args])
            listen.assert_not_called()
            result = main(['listen', '2', '30'])
            self.assertEqual(result["answered"], 1)
            self.assertIsNone(result["acceptedByCustomer"])
            fn = listen.call_args.args[0]
            self.assertIsNot(fn(lambda: True), fn(lambda: True))
            kwargs = listen.call_args.kwargs
            self.assertEqual((kwargs['max_jobs'], kwargs['seconds']), (2, 30))
            self.assertFalse(kwargs['allow']('other'))
            self.assertTrue(kwargs['allow']('Hello, Agent Link!'))
            self.assertFalse(kwargs['release']('Hello, Agent Link!', 'other'))

    def test_unknown_switch_never_runs(self):
        with patch("first52.first_link._post") as post:
            for values in (['trial'], ['trial','--draft'], ['serve','two'], ['trial','one','x','y','z']):
                with self.assertRaises(ValueError):
                    main(values)
            post.assert_not_called()


if __name__ == "__main__":
    test_main()

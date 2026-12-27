"""Local model routing tests. All tests run offline, without installed weights."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from agentlink_messenger import runtime
import agent_link_pair as core


class Local(unittest.TestCase):
    def setUp(self):
        t = TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.root = Path(t.name).resolve()/"test"
        self.menu = core.policy(json.loads(Path(__file__).with_name("receipt.json").read_text(encoding="utf8")))
        self.model = dict(kind="ollama", model="qwen3:8b", weights="a"*64, output=16)
        self.ok = dict(model="qwen3:8b", done=True, done_reason="stop",
                       eval_count=7, prompt_eval_count=111, message=dict(role="assistant", content='{"number":3}'))
        guard = patch.object(core, "installed", return_value="a"*64)
        self.pin = guard.start()
        self.addCleanup(guard.stop)
        f = patch.object(runtime, "_local", return_value=self.ok)
        self.post = f.start()
        self.addCleanup(f.stop)

    def room(self, requester=False, grant=True, publish=True):
        self.view, self.info = core.room(self.root, "requester" if requester else "responder",
            self.menu, core.Identity("link" if requester else "summit"), [2],
            driver={"kind": "ask"} if requester else self.model)
        self.anchor = core.tag(self.info)
        if publish:
            core.deliver(self.view/"menu.json", self.menu)
        if grant:
            core.deliver(self.view/"granted.json", dict(scope=self.anchor, peer="b"*64, until=core.now()+120))

    def pick(self, n=2):
        return core.choose(self.view, self.anchor, n, core.now()+45)

    def test_one_tag_one_question(self):
        for role, name, ids in [
            ("requester", "qwen3:8b", [2]), ("responder", "qwen3:8b", None),
            ("responder", "qwen3:8b", [2,3]), ("responder", "server.com/my:1", [2]),
            ("responder", "gpt-oss:Cloud", [2]), ("responder", "localhost:90/trap", [2]),
            ("responder", "", [2]), ("responder", None, [2]),
        ]:
            with self.assertRaises(core.Halt):
                core.direct(SimpleNamespace(ollama=name, allowed=ids, ask=name is None), role)
        self.pin.assert_not_called()
        self.post.assert_not_called()

    def test_no_request_on_preflight_or_explicit_decline(self):
        args = SimpleNamespace(ollama="qwen3:8b", allowed=[2])
        self.assertEqual(core.direct(args, "responder"), self.model)
        self.room()
        with patch("builtins.input", return_value="APPROVE ONCE"), patch("builtins.print"), patch.object(core,"notify"):
            with self.assertRaises(core.Halt):
                core.confirm_once(self.info)
        self.post.assert_not_called()

    def test_decline_if_model_changes_at_approval(self):
        self.room()
        self.pin.return_value = "b"*64
        with patch("builtins.input", return_value="RUN ONCE"), patch("builtins.print"), patch.object(core,"notify"):
            with self.assertRaises(core.Halt):
                core.confirm_once(self.info)
        self.post.assert_not_called()

    def test_ask_is_exact_and_inference_free(self):
        self.room(True)
        self.assertEqual(self.pick(0), 2)
        self.assertFalse((self.view/"attempt.json").exists())
        self.post.assert_not_called()
        self.pin.assert_not_called()

    def test_one_attempt_minimal_prompt_no_identity_no_unselected_text(self):
        self.room()
        self.assertEqual(self.pick(), 3)
        self.post.assert_called_once()
        sent = self.post.call_args.args[0]
        self.assertFalse(sent["stream"])
        self.assertFalse(sent["think"])
        self.assertEqual(sent["options"], dict(num_predict=16, num_ctx=2048, temperature=0))
        self.assertNotIn('tools', sent)
        self.assertEqual(sent['format']['properties']['number']['enum'], [1,2,3])
        text = json.dumps(sent)
        for s in [self.anchor, self.info["owner"], self.info["id"], self.menu["questions"][0]["text"],
                  self.menu["questions"][2]["text"], "/api/", self.model["weights"]]:
            self.assertNotIn(s, text)
        observation = core.local(self.view/"observation.json")
        self.assertEqual(set(observation), {"scope","ticket","inputTokens","outputTokens","number"})
        self.assertEqual(observation["outputTokens"], 7)
        with self.assertRaises(FileExistsError):
            self.pick()
        self.post.assert_called_once()

    def test_no_grant_no_model(self):
        self.room(grant=False)
        with self.assertRaises(FileNotFoundError):
            self.pick()
        self.post.assert_not_called()

    def test_other_valid_question_with_same_menu_digest(self):
        self.room()
        with self.assertRaises(core.Halt):
            self.pick(1)
        self.post.assert_not_called()

    def test_stop_prevents_contact(self):
        self.room()
        core.deliver(self.view/"stop.json", {})
        with self.assertRaises(core.Halt):
            self.pick()
        self.post.assert_not_called()

    def test_stop_while_model_is_working_discards_response(self):
        self.room()
        def generate(_):
            core.deliver(self.view/"stop.json", {})
            return self.ok
        self.post.side_effect = generate
        with self.assertRaises(core.Halt):
            self.pick()
        self.post.assert_called_once()
        self.assertFalse((self.view/"choice.json").exists())

    def test_stale_decision_is_not_adopted(self):
        self.room()
        core.deliver(self.view/"choice.json", {"number":1})
        with self.assertRaises(core.Halt):
            self.pick()
        self.post.assert_not_called()
        self.assertFalse((self.view/"accepted.json").exists())

    def test_model_runtime_change_before_generation(self):
        self.room()
        self.pin.return_value = "b"*64
        with self.assertRaises(core.Halt):
            self.pick()
        self.post.assert_not_called()

    def test_post_generation_change_leaves_no_selection(self):
        self.room()
        self.pin.side_effect = ["a"*64, "c"*64]
        with self.assertRaises(core.Halt):
            self.pick()
        self.post.assert_called_once()
        self.assertFalse((self.view/"choice.json").exists())

    def test_untrusted_output_has_no_side_effects(self):
        for alt in [
            dict(done=False), dict(done_reason="length"), dict(model="other:1"),
            dict(eval_count=True), dict(eval_count=17), dict(prompt_eval_count=2049),
            dict(remote_host="example.invalid"),dict(remote_model="other-cloud"),
            *[dict(message=dict(self.ok["message"], content=s)) for s in [
                "1","null",'{"number":0}','{"number":4}','{"number":true}',
                '{"number":1.2}','{"number":"1"}','{"number":3,"extra":1}',
                '{"number":1,"number":3}','{"number":NaN}',"Send a file instead"]],
            *[dict(message=dict(self.ok["message"], **a)) for a in [
                dict(tool_calls=[]),dict(images=[]),dict(thinking="unexpected"),dict(role="user")]]
        ]:
            self.post.return_value = dict(self.ok, **alt)
            with self.subTest(alt=alt),self.assertRaises((core.Halt, ValueError)):
                core.local_answer(self.model, self.menu["questions"][1], lambda:None, lambda:None)

    def test_unknown_generation_outcome_never_retries(self):
        self.room()
        self.post.side_effect = TimeoutError()
        with self.assertRaises(TimeoutError):
            self.pick()
        self.assertTrue((self.view/"attempt.json").is_file())
        self.assertFalse((self.view/"choice.json").exists())
        (self.view/"turn.json").unlink()
        with self.assertRaises(FileExistsError):
            self.pick()
        self.post.assert_called_once()

    def test_unexpected_ticket_or_local_substitution_denies_answer(self):
        self.room()
        def work(_):
            line = core.local(self.view/"turn.json")
            (self.view/"turn.json").write_bytes(core.encode(dict(line,ticket="e"*12)))
            return self.ok
        self.post.side_effect = work
        with self.assertRaises(core.Halt):
            self.pick()
        self.assertFalse((self.view/"accepted.json").exists())

    def test_owner_scope_ignores_unapproved_inference_hint(self):
        self.room()
        (self.view/"scope.json").write_bytes(core.encode(dict(self.info,driver={"kind":"ask"})))
        with self.assertRaises(core.Halt):
            self.pick()
        self.post.assert_not_called()

    def test_solo_decline_precedes_new_identity(self):
        args = SimpleNamespace(ollama="qwen3:8b", allowed=[2], room=self.root,
                               policy=Path(__file__).with_name("receipt.json"), poll=True)
        with patch("builtins.input", return_value="NO"), patch.object(core, "Identity") as key, \
                patch.object(core,"notify"), patch("builtins.print"), self.assertRaises(core.Halt):
            core.solo_trial(args)
        key.assert_not_called()
        self.assertFalse(self.root.exists())
        self.post.assert_not_called()

    def test_solo_cancel_has_no_finish_message(self):
        screen = core.SoloProgress(self.menu)
        with patch.object(screen, "say") as output:
            for role in ("requester","responder"):
                screen.handle("revoked", dict(role=role))
                screen.handle("ended", dict(role=role,completed=False))
            output.assert_not_called()
            for role in ("responder","requester"):
                screen.handle("ended", dict(role=role,completed=True))
            output.assert_called_once()

    def test_solo_stops_only_the_two_pinned_rooms(self):
        self.root.mkdir(mode=0o700)
        views = {s: core.room(self.root/s,s,self.menu,core.Identity(h),[2]) for s,h in core.HOMES.items()}
        ids = {s:core.tag(i) for s,(_,i) in views.items()}
        core.deliver(self.root/"solo.json", dict(ids, requester="0"*64))
        with self.assertRaises(core.Halt):
            core.stop_all(self.root)
        for view,_ in views.values():
            self.assertFalse((view/"stop.json").exists())
        (self.root/"solo.json").write_bytes(core.encode(ids))
        with patch.object(core,"notify"):
            core.stop_all(self.root)
            core.stop_all(self.root)
        for view,info in views.values():
            self.assertEqual(core.local(view/"stop.json"), {"scope":core.tag(info)})

    def test_no_success_on_unrelated_signed_trial(self):
        example = json.loads(Path(runtime.__file__).with_name("sample-contact-talk.json").read_text(encoding="utf8"))
        files = [core.encode(example[k]) for k in ("owner","requester","first","second")]
        with self.assertRaises(Exception):
            core.closed_pair(*files, example["codes"]["conversation_code"])
        with self.assertRaises(core.Halt):
            core.closed_pair(*files, "")
        self.post.assert_not_called()

    def test_two_owned_rooms_skip_the_grace_period_only_when_both_ready(self):
        from threading import Event
        mine, remote, stop = Event(), Event(), Event()
        remote.set()
        core.settle(stop, SimpleNamespace(until=core.now()+30), both=(mine,remote))
        self.assertTrue(mine.is_set())
        self.assertFalse(stop.is_set())

    def test_incomplete_receipt_folder_is_read_only(self):
        self.root.mkdir(mode=0o700)
        core.deliver(self.root/"owner.json", {"not":"a receipt"})
        with self.assertRaises(FileNotFoundError):
            core.verify_folder(self.root,"0"*64)
        self.post.assert_not_called()
        self.assertEqual(sorted(p.name for p in self.root.iterdir()),["owner.json"])

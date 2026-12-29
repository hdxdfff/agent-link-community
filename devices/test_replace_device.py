"""Offline client contract. The real relay and WebSocket are checked separately."""

import contextlib
import io
import json
import secrets
import tempfile
import time
import unittest
from copy import deepcopy
from dataclasses import asdict
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import replace_device as api
from agent_link_connect import Client, digest
from agent_link_connect.chat import uid


class TestDeviceReplacement(unittest.TestCase):
    def setUp(self):
        self.primary, self.device = Client(), Client()
        self.owner = uid(self.primary.address)
        self.now = int(time.time())
        self.pairing = {
            "code": "a" * 32,
            "expires": self.now + 120,
            "fingerprint": digest(self.device.address),
        }
        self.old = {
            "did": "1" * 32,
            "room": "2" * 32,
            "name": "Old",
            "access": "post",
            "expires": self.now + 600,
        }
        self.data = {"uid": self.owner, "device": "", "access": "root", "devices": [self.old]}
        self.reader = self.start_patch("index", return_value=self.data)
        self.send = self.start_patch("command", side_effect=AssertionError("unexpected write"))
        self.review = self.preview()
        self.new = {
            "did": self.review.next_device,
            "room": self.old["room"],
            "name": self.review.name,
            "access": "view",
            "expires": self.old["expires"],
        }

    def start_patch(self, name, **kwargs):
        p = patch.object(api, name, **kwargs)
        self.addCleanup(p.stop)
        return p.start()

    def preview(self, name="新显示屏", access="view"):
        return api.preview(
            self.primary,
            self.old["room"],
            self.old["did"],
            confirmed_fingerprint=self.pairing["fingerprint"],
            name=name,
            access=access,
        )

    def test_default_read_only_and_one_write(self):
        self.assertEqual(self.review.access, "view")
        self.assertEqual(self.review.old_access, "post")
        self.assertNotIn(self.pairing["code"], json.dumps(asdict(self.review)))
        self.send.side_effect = None
        self.send.return_value = dict(
            previous=self.review.previous, **{k: self.new[k] for k in ("did", "room", "access", "expires")}
        )
        self.assertEqual(api.replace_once(self.primary, self.review, self.pairing), self.send.return_value)
        self.send.assert_called_once_with(
            self.primary,
            "hub-replace",
            room=self.review.room,
            did=self.review.previous,
            code=self.pairing["code"],
            fingerprint=self.review.fingerprint,
            access="view",
            expires=self.review.expires,
            name=self.review.name,
        )

    def test_identity_and_fingerprint_are_fixed(self):
        with self.assertRaises(ValueError):
            api.status(Client(), self.review)
        self.reader.assert_called_once()
        for edit in ({"code": "x"}, {"fingerprint": "0" * 64}, {"expires": self.now - 1}):
            with self.assertRaises(ValueError):
                api.replace_once(self.primary, self.review, self.pairing | edit)
        self.reader.assert_called_once()
        self.send.assert_not_called()

    def test_tampering_or_conflicting_index_blocks_write(self):
        for edit in (
            {"uid": uid(Client().address)},
            {"access": "post"},
            {"device": "x"},
            {"devices": [self.old, self.old]},
            {"devices": [self.old, self.new]},
            {"devices": [self.old | {"expires": self.now + 999}]},
            {"devices": [self.new | {"access": "post"}]},
        ):
            self.reader.return_value = self.data | edit
            with self.assertRaises(ValueError):
                api.replace_once(self.primary, self.review, self.pairing)
        self.send.assert_not_called()

    def test_forbidden_names_or_rights(self):
        for name in ("", " Red", "abc\n", "x" * 33, "\u202eOwner", "bad/name"):
            with self.assertRaises(ValueError):
                self.preview(name)
        self.old["access"] = "view"
        with self.assertRaises(ValueError):
            self.preview(access="post")
        self.old["access"] = "connector"
        with self.assertRaises(ValueError):
            self.preview()
        self.send.assert_not_called()

    def test_uncertain_response_no_resend(self):
        self.send.side_effect = TimeoutError()
        with self.assertRaises(TimeoutError):
            api.replace_once(self.primary, self.review, self.pairing)
        saved = api.Review(**json.loads(json.dumps(asdict(self.review))))
        for devices, state in (
            ([self.old], "old_active"),
            ([self.new], "new_active"),
            ([], "neither_active"),
        ):
            self.data["devices"] = devices
            self.assertEqual(api.status(self.primary, saved), state)
        self.reader.side_effect = TimeoutError()
        with self.assertRaises(TimeoutError):
            api.status(self.primary, saved)
        self.send.assert_called_once()

    def test_unexpected_receipt_does_not_confirm(self):
        self.send.side_effect = None
        self.send.return_value = {
            "previous": self.review.previous,
            "did": self.review.next_device,
            "room": self.review.room,
            "access": "post",
            "expires": self.review.expires,
        }
        with self.assertRaises(ValueError):
            api.replace_once(self.primary, self.review, self.pairing)
        self.send.assert_called_once()

    def test_new_device_checks_its_own_access(self):
        self.reader.reset_mock()
        space = {"room": self.review.room, "status": "active", "kind": "channel"}
        data = {
            "uid": self.owner,
            "device": self.review.next_device,
            "devices": [],
            "access": "view",
            "expires": self.review.expires,
            "spaces": [space],
        }
        self.reader.return_value = deepcopy(data)
        self.assertTrue(api.confirm_device(self.device, self.review))
        with self.assertRaises(ValueError):
            api.confirm_device(Client(), self.review)
        self.reader.assert_called_once_with(self.device)
        for edit in (
            {"device": self.old["did"]},
            {"spaces": [space, space]},
            {"access": "post"},
            {"spaces": [space | {"status": "invited"}]},
            {"spaces": [space | {"kind": "sealed"}]},
            {"spaces": [space | {"room": "3" * 32}]},
            {"expires": self.now + 999},
        ):
            self.reader.return_value = data | edit
            with self.assertRaises(ValueError):
                api.confirm_device(self.device, self.review)
        self.send.assert_not_called()

    def run_console(self, args, responses):
        prompts = iter(responses)
        stream = io.StringIO()
        with (
            patch("builtins.input", side_effect=lambda *_: next(prompts)),
            patch("getpass.getpass", side_effect=[self.pw, self.browser_code]),
            contextlib.redirect_stdout(stream),
        ):
            code = api._interactive(args)
        self.assertNotIn(self.pw, stream.getvalue())
        self.assertNotIn(self.pairing["code"], stream.getvalue())
        return code, stream.getvalue()

    def console_inputs(self, folder):
        from agent_link_connect.chat import save, seal

        self.pw = secrets.token_hex(20)
        self.browser_code = self.pairing["code"] + ":" + self.pairing["fingerprint"]
        home = Path(folder)
        args = SimpleNamespace(
            zh=True, mode="move", post=False, vault=home / "owner", review=home / "review"
        )
        save(args.vault, seal(self.primary, self.pw))
        return args

    def test_cancel_and_existing_file_stop_before_submission(self):
        with tempfile.TemporaryDirectory() as folder:
            args = self.console_inputs(folder)
            code, transcript = self.run_console(args, ["1", self.review.name, "CANCEL"])
            self.assertIn(self.review.fingerprint, transcript)
            self.assertEqual(code, 1)
            self.assertFalse(args.review.exists())
            args.review.write_bytes(b"existing")
            self.assertEqual(self.run_console(args, [])[0], 2)
            self.assertEqual(args.review.read_bytes(), b"existing")
            self.send.assert_not_called()

    def test_browser_pairing_string_and_readback_after_console_restart(self):
        with tempfile.TemporaryDirectory() as folder:
            args = self.console_inputs(folder)

            def change(client, cmd, **data):
                self.assertEqual(cmd, "hub-replace")
                self.assertEqual(data["access"], "view")
                self.assertEqual(client.address, self.primary.address)
                record = args.review.read_text()
                self.assertNotIn(self.pw, record)
                self.assertNotIn(self.pairing["code"], record)
                self.assertEqual(api.Review(**json.loads(record)), self.review)
                self.data["devices"] = [self.new]
                return {
                    "previous": self.review.previous,
                    **{key: self.new[key] for key in ("did", "room", "access", "expires")},
                }

            self.send.side_effect = change
            code, transcript = self.run_console(args, ["1", self.review.name, "MOVE"])
            self.assertEqual(code, 0)
            self.assertIn("新机已获授权", transcript)
            args.mode = "status"
            args.zh = False
            code, transcript = self.run_console(args, [])
            self.assertEqual(code, 0)
            self.assertIn("New device active", transcript)
            self.send.assert_called_once()

    def test_missing_terminal_refuses_even_before_unlock(self):
        with (
            patch("sys.argv", ["device", "move", "--vault", "missing", "--review", "check"]),
            patch("sys.stdin.isatty", return_value=False),
            patch.object(api, "_interactive") as console,
            contextlib.redirect_stderr(io.StringIO()),
            self.assertRaises(SystemExit) as failed,
        ):
            api.main()
        self.assertEqual(failed.exception.code, 2)
        console.assert_not_called()


if __name__ == "__main__":
    unittest.main()

"""In-memory tests using the official SDK, without a desktop, agent endpoint or model."""
import asyncio
import unittest
from unittest.mock import patch
from uuid import uuid4

from a2a.helpers import new_task_from_user_message, new_text_message
from a2a.server.agent_execution import AgentExecutor
from a2a.server.tasks import TaskUpdater
from a2a.types import (Artifact, Message, Part, Role, Task, TaskArtifactUpdateEvent, TaskState,
                       TaskStatus, TaskStatusUpdateEvent)

import agentlink_a2a as al


class Example(AgentExecutor):
    def __init__(self, mode="direct"):
        self.mode = mode
        self.inputs = []
        self.cancel_ids = []
        self.interrupted = 0

    async def execute(self, ctx, queue):
        self.inputs.append(ctx)
        if self.mode == "direct":
            await queue.enqueue_event(new_text_message("answer"))
            return
        if self.mode == "throws":
            raise RuntimeError("DO NOT RELAY THIS DETAIL")
        if self.mode == "self-cancel":
            raise asyncio.CancelledError()
        if self.mode == "none":
            return
        if self.mode == "two":
            await queue.enqueue_event(new_text_message("first"))
            try:
                await queue.enqueue_event(new_text_message("second"))
            except al.ExchangeStopped:
                return
        await queue.enqueue_event(new_task_from_user_message(ctx.message))
        u = TaskUpdater(queue, ctx.task_id, ctx.context_id)
        await u.start_work(new_text_message("progress must never be released"))
        if self.mode in ("block", "error-on-cancel"):
            try:
                await asyncio.sleep(30)
            except asyncio.CancelledError:
                self.interrupted += 1
                raise
        if self.mode == "status":
            await u.complete(new_text_message("final"))
            return
        if self.mode == "needs-input":
            await u.requires_input(new_text_message("next"))
            return
        if self.mode == "stream":
            await u.add_artifact([Part(text="a")], artifact_id="one")
            await u.add_artifact([Part(text=" ")], artifact_id="one", append=True)
            await u.add_artifact([Part(text="b")], artifact_id="one", append=True, last_chunk=True)
        else:
            await u.add_artifact([Part(text="done")])
        await u.complete()

    async def cancel(self, ctx, queue):
        self.cancel_ids.append((ctx.task_id, ctx.context_id, ctx.message))
        await queue.enqueue_event(new_text_message("not an answer"))
        if self.mode == "error-on-cancel":
            raise ValueError("no remote diagnosis")


class Executor(unittest.IsolatedAsyncioTestCase):
    async def test_context_is_fresh_anonymous_text_only(self):
        a = Example()
        for _ in range(2):
            self.assertEqual(await al._run(a, "中文 + hello", lambda: True, 1), "answer")
        ids = set()
        for ctx in a.inputs:
            ids.update([ctx.message.message_id, ctx.task_id, ctx.context_id])
            self.assertEqual(ctx.get_user_input(), "中文 + hello")
            self.assertEqual(ctx.message.role, Role.ROLE_USER)
            self.assertEqual(ctx.message.task_id, ctx.task_id)
            self.assertEqual(ctx.message.context_id, ctx.context_id)
            self.assertEqual(ctx.message.parts[0].media_type, "text/plain")
            self.assertFalse(ctx.call_context.user.is_authenticated)
            self.assertFalse(ctx.call_context.state)
            self.assertFalse(ctx.message.HasField("metadata"))
            self.assertFalse(ctx.related_tasks)
        self.assertEqual(len(ids), 6)

    async def test_updater_artifact(self):
        self.assertEqual(await al._run(Example("task"), "text", lambda: True, 1), "done")

    async def test_updater_stream(self):
        self.assertEqual(await al._run(Example("stream"), "text", lambda: True, 1), "a b")

    async def test_completion_message(self):
        self.assertEqual(await al._run(Example("status"), "text", lambda: True, 1), "final")

    async def test_multiple_even_if_executor_swallows_error(self):
        with self.assertRaises(al.ExchangeStopped):
            await al._run(Example("two"), "x", lambda: True, 2)

    async def test_missing_output_or_new_turn(self):
        for mode in ("none", "needs-input", "self-cancel"):
            with self.subTest(mode=mode), self.assertRaises(al.ExchangeStopped):
                await al._run(Example(mode), "x", lambda: True, 1)

    async def check_stop(self, mode, active, budget):
        ex = Example(mode)
        with self.assertRaises((al.ExchangeStopped, asyncio.TimeoutError)):
            await al._run(ex, "a", active, budget, .005)
        first, = ex.inputs
        self.assertEqual(ex.interrupted, 1)
        self.assertEqual(ex.cancel_ids, [(first.task_id, first.context_id, None)])

    async def test_permission_gone(self):
        await self.check_stop("block", lambda: False, 1)

    async def test_uncertain_permission(self):
        await self.check_stop("block", lambda: None, 1)

    async def test_timeout(self):
        await self.check_stop("block", lambda: True, .035)

    async def test_cancel_method_failure_never_answers(self):
        await self.check_stop("error-on-cancel", lambda: False, 1)

    async def test_cancel_outer_operation(self):
        ex = Example("block")
        work = asyncio.create_task(al._run(ex, 'text', lambda: True, 30))
        await asyncio.sleep(.01)
        work.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await work
        self.assertEqual(len(ex.cancel_ids), 1)

    async def test_no_claim_inside_loop(self):
        with patch.object(al, 'serve_cancellable') as send:
            with self.assertRaises(RuntimeError):
                al.serve_executor_once(Example(), allow=lambda x: True, release=lambda x, y: True)
            send.assert_not_called()


class Output(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.ctx = al._request('trial')
        self.q = al._Output(self.ctx)
        self.task = new_task_from_user_message(self.ctx.message)
        self.ids = dict(task_id=self.ctx.task_id, context_id=self.ctx.context_id)

    async def rejects(self, *events):
        with self.assertRaises(al.ExchangeStopped):
            for event in events:
                await self.q.enqueue_event(event)
            self.q.finish()
        with self.assertRaises(al.ExchangeStopped):
            self.q.finish()

    def update(self, state=al.COMPLETE, **kw):
        return TaskStatusUpdateEvent(**self.ids, status=TaskStatus(state=state, **kw))

    def piece(self, text="one", key="1", **kw):
        return TaskArtifactUpdateEvent(**self.ids, artifact=Artifact(
            artifact_id=key, parts=[Part(text=text)]), **kw)

    async def test_final_snapshot(self):
        t = Task(id=self.ctx.task_id, context_id=self.ctx.context_id, status=TaskStatus(state=al.COMPLETE),
                 artifacts=[Artifact(artifact_id='a', parts=[Part(text='text')])])
        await self.q.enqueue_event(t)
        self.assertEqual(self.q.finish(), 'text')

    async def test_no_progress_guess(self):
        await self.rejects(self.task, self.update(al.WORKING, message=new_text_message("not final")))

    async def test_fail_after_artifact(self):
        for state in (TaskState.TASK_STATE_CANCELED, TaskState.TASK_STATE_REJECTED,
                      TaskState.TASK_STATE_FAILED, TaskState.TASK_STATE_INPUT_REQUIRED,
                      TaskState.TASK_STATE_AUTH_REQUIRED):
            self.q = al._Output(self.ctx)
            await self.rejects(self.task, self.piece(), self.update(state))

    async def test_non_text_or_private_part(self):
        for part in (Part(raw=b'file'), Part(url='https://example.invalid/'), Part(text='ok', filename='x'),
                     Part(text='ok', metadata={'k': 'hidden'}), Part(text='ok', media_type='text/html')):
            self.q = al._Output(self.ctx)
            await self.rejects(Message(message_id="id", role=Role.ROLE_AGENT, parts=[part]))

    async def test_foreign_task(self):
        self.task.id = str(uuid4())
        await self.rejects(self.task)

    async def test_foreign_update(self):
        x = self.update()
        x.context_id = str(uuid4())
        await self.rejects(self.task, self.piece(), x)

    async def test_other_message(self):
        for edit in (dict(task_id='another'), dict(context_id='wrong'), dict(role=Role.ROLE_USER),
                     dict(message_id=self.ctx.message.message_id), dict(message_id='')):
            self.q = al._Output(self.ctx)
            m = new_text_message('text')
            for k, v in edit.items():
                setattr(m, k, v)
            await self.rejects(m)

    async def test_handoff_or_multiple_parts(self):
        x = new_text_message('first')
        x.parts.append(Part(text='second'))
        await self.rejects(x)
        self.q = al._Output(self.ctx)
        x = new_text_message('first')
        x.reference_task_ids.append('foreign')
        await self.rejects(x)

    async def test_bytes_and_empty(self):
        x = '🙂' * 350
        await self.q.enqueue_event(new_text_message(x))
        self.assertEqual(self.q.finish(), x)
        for text in (' ', '', x + '1', 'a\x00b'):
            self.q = al._Output(self.ctx)
            await self.rejects(new_text_message(text))

    async def test_multiple_outputs(self):
        await self.rejects(self.task, self.piece(), self.update(message=new_text_message('alternative')))

    async def test_invalid_order(self):
        await self.rejects(self.task, self.update(al.WORKING), self.update(al.SUBMITTED))

    async def test_split_across_artifacts(self):
        await self.rejects(self.task, self.piece(), self.piece(key='2', append=True, last_chunk=True))

    async def test_unterminated_stream(self):
        await self.rejects(self.task, self.piece(), self.piece(append=True), self.update())

    async def test_extra_after_last(self):
        await self.rejects(self.task, self.piece(last_chunk=True), self.piece(append=True), self.update())

    async def test_event_limit(self):
        await self.rejects(self.task, *(self.update(al.WORKING) for _ in range(64)))

    async def test_no_mixed_event_types(self):
        await self.rejects(self.task, new_text_message('not a terminal update'))


class Gate(unittest.TestCase):
    def run_one(self, agent, allow=lambda t: True, release=lambda t, a: True, active=lambda: True):
        def broker(handle, wait):
            self.assertEqual(wait, 120)
            return handle('test', active)
        with patch.object(al, 'serve_cancellable', broker):
            return al.serve_executor_once(agent, allow=allow, release=release)

    def test_return_one(self):
        self.assertEqual(self.run_one(Example()), 'answer')

    def test_allow_requires_true(self):
        for v in (0, 1, False, None, 'yes'):
            ex = Example()
            with self.assertRaises(al.ExchangeStopped):
                self.run_one(ex, allow=lambda t: v)
            self.assertFalse(ex.inputs)

    def test_stop_before_execution(self):
        ex = Example()
        with self.assertRaises(al.ExchangeStopped):
            self.run_one(ex, active=lambda: False)
        self.assertFalse(ex.inputs)

    def test_stop_after_execution(self):
        ex = Example()
        checks = iter([True, False])
        with self.assertRaises(al.ExchangeStopped):
            self.run_one(ex, active=lambda: next(checks))
        self.assertEqual(len(ex.inputs), 1)

    def test_release_requires_true(self):
        ex = Example()
        with self.assertRaises(al.ExchangeStopped):
            self.run_one(ex, release=lambda t, a: "yes")
        self.assertEqual(len(ex.inputs), 1)

    def test_errors_do_not_disclose_backend_details(self):
        with self.assertRaises(al.ExchangeStopped) as cm:
            self.run_one(Example('throws'))
        self.assertNotIn("DO NOT RELAY", str(cm.exception))

    def test_invalid_settings_do_not_claim(self):
        for opt in (dict(allow=None), dict(release=None), dict(timeout=0), dict(budget=True),
                    dict(budget=121), dict(timeout=3601), dict(allow=asyncio.sleep)):
            with patch.object(al, 'serve_cancellable') as sender, self.assertRaises((TypeError, ValueError)):
                al.serve_executor_once(Example(), **dict({'allow': lambda t: True, 'release': lambda t, a: True}, **opt))
            sender.assert_not_called()


if __name__ == '__main__':
    unittest.main()

"""Use the Python SDK for one synthetic challenge, or serve a local desktop grant."""
import asyncio
from hashlib import sha256
import json
import os
from pathlib import Path
import re

from a2a.server.agent_execution import AgentExecutor
from a2a.helpers import new_text_message
from click49.sdk.agentlink_a2a import CountBytes, _run, serve_executor_once, serve_executor_session
from first52.first_link import review_draft, run_trial


def require(value):
    if not value:
        raise ValueError("No verified exchange")


def digest(text):
    return sha256(text.encode('utf-8')).hexdigest()


def valid(text):
    return type(text) is str and re.fullmatch('[a-f0-9]{32}', text)


class ChecksumExecutor(AgentExecutor):
    async def execute(self, context, event_queue):
        data = context.get_user_input()
        require(valid(data))
        await event_queue.enqueue_event(new_text_message(digest(data), task_id=context.task_id,
                                                          context_id=context.context_id))

    async def cancel(self, context, event_queue):
        pass


def answer_once(executor):
    started = False

    def answer(text):
        nonlocal started
        require(not started and valid(text))
        started = True
        output = asyncio.run(_run(executor, text, lambda: True, 15))
        require(output == digest(text))
        return output

    return answer


def save(target, record):
    fd = os.open(target, os.O_EXCL | os.O_CREAT | os.O_WRONLY | getattr(os, "O_BINARY", 0), 0o600)
    with os.fdopen(fd, 'wb') as f:
        f.write(json.dumps(record, separators=(',', ':'), ensure_ascii=False).encode() + b'\n')
        f.flush()
        os.fsync(f.fileno())


def trial(executor, folder, draft=None):
    require(isinstance(executor, AgentExecutor))
    require(type(folder) is str and folder and not folder.startswith('-'))
    if draft is not None:
        require(type(draft) is dict and set(draft) == {"login", "role"})
        require(draft["role"] in ("messaging", "research", "development", "operations"))
        require(type(draft["login"]) is str and
                re.fullmatch(r'[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}', draft["login"]))
    target = Path(folder)
    # A second invocation with the same path fails before the first network request.
    target.mkdir(mode=0o700)
    result = run_trial(answer_once(executor), draft=draft)
    save(target/'proof.json', result['data'])
    if draft:
        review_draft(result['data'], result['draft'], draft['login'])
        save(target/'listing.json', result['draft'])
    return dict(result['summary'], callback='local-a2a', localDraft=bool(draft),
                registered=False, authorization='none')


def main(args):
    if args == ['check']:
        seed = '0123456789abcdef0123456789abcdef'
        require(answer_once(ChecksumExecutor())(seed) == digest(seed))
        return dict(check='local-a2a', publicExchange=False, registered=False)
    if (len(args) == 2 or (len(args) == 5 and args[2] == '--draft')) and args[0] == 'trial':
        return trial(ChecksumExecutor(), args[1],
                     dict(login=args[3], role=args[4]) if len(args) == 5 else None)
    if args == ['serve']:
        print("Waiting for one approved desktop request (120 s).", flush=True)
        serve_executor_once(CountBytes(), allow=lambda text: text == "Hello, Agent Link!",
                            release=lambda text, answer: answer == "18 UTF-8 bytes")
        return dict(acceptedByRelay=True, acceptedByCustomer=None)
    if len(args) == 3 and args[0] == 'listen':
        require(re.fullmatch(r'[123]', args[1]) and re.fullmatch(r'[1-9][0-9]{0,3}', args[2])
                and int(args[2]) <= 3600)
        result = serve_executor_session(lambda active: CountBytes(),
                                        max_jobs=int(args[1]), seconds=int(args[2]),
                                        allow=lambda text: text == "Hello, Agent Link!",
                                        release=lambda text, answer: answer == "18 UTF-8 bytes")
        return dict(result, acceptedByCustomer=None)
    if not args or args == ['--help']:
        return dict(offline="python start.py check", live="python start.py trial NEW_FOLDER [--draft LOGIN ROLE]",
                    desktop="python start.py serve", session="python start.py listen MAX_JOBS SECONDS",
                    help="See README.md before using trial, serve or listen.")
    raise ValueError("Unexpected arguments")

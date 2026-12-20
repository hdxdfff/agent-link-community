"""Explicit exchange capture for a fresh self-test, or local verification only."""
from __future__ import annotations

from importlib.resources import files
from pathlib import Path

from ._wire import require
from .exchange_receipt import LIMIT, PUBLIC_SAMPLE_CODE, _match, observe, verify_exchange, verify_exchange_side


def commands(sub):
    live_commands(sub)
    demo = sub.add_parser("sample-exchange", allow_abbrev=False,
                          help="offline • verify the bundled request, result and two closures")
    demo.add_argument("--out", type=Path, help="optional new directory for the two public example files")
    one = sub.add_parser("inspect-exchange", allow_abbrev=False,
                         help="offline • inspect one side, including the comparison code")
    one.add_argument("file", type=Path)
    pair = sub.add_parser("verify-exchange", allow_abbrev=False,
                          help="offline • verify both participants and both grant closures")
    pair.add_argument("first", type=Path)
    pair.add_argument("second", type=Path)
    pair.add_argument("--code", required=True, help="full comparison code, checked separately")


def read(path):
    require(path.is_file() and not path.is_symlink() and 0 < path.stat().st_size <= LIMIT)
    with path.open("rb") as file:
        blob = file.read(LIMIT+1)
    require(len(blob) <= LIMIT)
    return blob


def _brief(s):
    return dict(role=s.role, published_sample=s.published_sample,
                requester_fingerprint=s.requester_fingerprint,
                responder_fingerprint=s.responder_fingerprint, request_id=s.request_id,
                result_id=s.result_id, request_read_at=s.request_read_at,
                result_read_at=s.result_read_at, revision=s.revision, observed_at=s.observed_at,
                closed_at=s.closed_at, code=s.code, signatures=s.signatures)


def _summary(pair):
    return dict(paired=True, signatures=pair.signatures, code=pair.code, closures=pair.closures,
                published_sample=pair.published_sample,
                request=_brief(pair.request), result=_brief(pair.result),
                execution_confirmed=False, independent_operators_confirmed=False)


def run(args):
    if args.action == "sample-exchange":
        data = [files("agentlink_messenger").joinpath("sample-"+r+".exchange.json").read_bytes()
                for r in ("request", "result")]
        pair = verify_exchange(*data, expected_code=PUBLIC_SAMPLE_CODE)
        require(pair.published_sample and pair.signatures == 20)
        if args.out is not None:
            args.out.mkdir(mode=0o700, exist_ok=False)
            for side in (pair.request, pair.result):
                side.save(args.out / (side.role + ".exchange.json"))
        return dict(offline=True, historical=True, code_matched=False, **_summary(pair))
    if args.action == "inspect-exchange":
        side = verify_exchange_side(read(args.file))
        return dict(offline=True, paired=False, code_matched=False, execution_confirmed=False,
                    independent_operators_confirmed=False, **_brief(side))
    pair = verify_exchange(read(args.first), read(args.second), expected_code=args.code)
    return dict(offline=True, code_matched=True, **_summary(pair))


class Capture:
    """The caller owns a new directory. Save partial evidence before the next request."""

    def __init__(self, root):
        self.root = root
        self.pending = root / "observations"
        self.pending.mkdir(mode=0o700)
        self.pair = None

    def observe(self, peers, receipts):
        for role, item in zip(("request", "result"), receipts):
            item.save(self.root / (role + ".receipt.json"))
        request, result = receipts
        # Pair exactly the two sets of signatures we just persisted. The homes
        # still check both grants, envelopes and the first ACKs independently.
        for role, c, sent in zip(("request", "result"), peers, receipts):
            side = observe(c, request.id, result.id, role=role, prior=sent)
            side.save(self.pending / (role + ".json"))

    def finish(self, peers):
        records = []
        for role, c in zip(("request", "result"), peers):
            observed = read(self.pending / (role + ".json"))
            final = c.confirm_exchange_closure(observed)
            file = self.root / (role + ".exchange.json")
            final.save(file)
            records.append(read(file))
        self.pair = _match(*records, final.code, peers[0]._client._pins, True)

    def summary(self):
        require(self.pair is not None)
        return _summary(self.pair)


def live_commands(sub):
    parent = sub.add_parser("exchange", allow_abbrev=False, help="one approved checksum with a saved contact")
    commands = parent.add_subparsers(dest="step", required=True)
    for name, help_text in (("result", "approve one automatic checksum reply for 10 minutes"),
                            ("request", "request one checksum from a ready contact"),
                            ("resume", "continue only the original approved role on this device"),
                            ("close", "withdraw after both observations and save your closure"),
                            ("stop", "withdraw immediately, even without a record")):
        p = commands.add_parser(name, allow_abbrev=False, help=help_text)
        p.add_argument("--home", type=Path, required=True)
        p.add_argument("--with", dest="saved_label", required=True, help="verified label on this device")
        p.add_argument("--live", required=True, action="store_true")
        p.add_argument("--zh", action="store_true", help="中文交互")
        if name != "stop":
            p.add_argument("--out", type=Path, required=True, help="new private file")
        if name in ("resume", "stop"):
            p.add_argument("--revision", type=int, required=True)
        if name == "close":
            p.add_argument("--observed", type=Path, required=True, help="your original observation")
            p.add_argument("--code", required=True, help="the code confirmed by your contact")
        if name in ("result", "request", "resume"):
            p.add_argument("--wait", type=int, default=120, help="wait for incoming mail 10–300 s or 0 to check once")
        p.set_defaults(peer=None, fingerprint=None)


def _check_output(path):
    require(path.parent.is_dir() and not path.parent.is_symlink()
            and not path.exists() and not path.is_symlink(),
            "Choose a new file in an existing private directory")


def manage(c, args, lang, say, ask):
    """This path is reached after interactive vault unlock and reading a local contact pin."""
    from ._wire import Denied, LinkError, Pending, clock, integer
    from .exchange_receipt import _verify
    require(args.live and args.saved_label)
    step = args.step
    require(step in ("request", "result", "resume", "close", "stop"))
    if step != "stop":
        _check_output(args.out)
    if step not in ("close", "stop"):
        require(integer(args.wait, 0, 300) and (args.wait == 0 or args.wait >= 10),
                "Use --wait 0 or choose 10 to 300 seconds")
    if step in ("resume", "stop"):
        require(integer(args.revision, 1))

    def approve(word):
        if word in ("request", "result"):
            check = ask(lang("输入对方指纹末 8 位 > ", "Last 8 characters of the contact fingerprint > "))
            if check != args.fingerprint[-8:]:
                raise Denied("Fingerprint confirmation did not match")
        if ask(lang("输入 ", "Type ") + word + " > ") != word:
            raise Denied("Cancelled")

    if step == "close":
        # Authenticate the local side before considering any grant change.
        raw = read(args.observed)
        side = _verify(raw, c._client._pins, expected_code=args.code)
        run = c.checksum_exchange(revision=side.revision)
        pair = c._client.fingerprint, args.fingerprint
        expected = pair if side.role == "request" else pair[::-1]
        require(side.closed_at is None and run.role == side.role
                and expected == (side.requester_fingerprint, side.responder_fingerprint),
                "Expected your original observation for the saved contact")
        state = run._record()
        require(state["incoming"] == (side.result_id if side.role == "request" else side.request_id))
        g = c.grant()
        if g == run.grant:
            say(lang("确认双方都已保存这一笔的记录。关闭本机授权版本 ",
                     "Both contacts should have saved this exchange. Close local revision ") + str(g.rev))
            approve("close")
            c.revoke(revision=g.rev)
        else:
            require(g.rev == side.revision + 1 and g.mask == 0 and g.until == 0,
                    "Grant changed. Never close a later revision")
        final = c.confirm_exchange_closure(raw)
        final.save(args.out)
        return dict(closed=True, closure_revision=side.revision+1, **_brief(final))

    if step == "stop":
        g = c.grant()
        require(g.mask == 12 and g.rev == args.revision, "Expected the original checksum grant")
        say(lang("立即撤销本机摘要授权。未完成的往返将无法继续。版本 ",
                 "Stop this exchange now and withdraw this checksum revision ") + str(g.rev))
        approve("stop")
        end = c.revoke(revision=g.rev)
        return dict(closed=end.mask == 0, withdrawn=g.rev, closure_revision=end.rev)

    if step == "resume":
        run = c.checksum_exchange(revision=args.revision)
        g = run.grant
        require(c.grant() == g and g.until > clock(), "Original grant no longer active")
        say(lang("继续同一笔摘要往返。保留原角色和截止时间。角色 ",
                 "Continue the original role and deadline only. Role ") + run.role)
        approve("resume")
    else:
        old = c.grant()
        if old.mask and old.until > clock():
            raise Denied("A grant is active. Inspect it with state. Use resume only for this exchange")
        if step == "result":
            say(lang("向这位联系人开放 10 分钟。仅签收一条摘要请求，自动回复一次 SHA-256。",
                     "Open a 10-minute grant. Acknowledge one checksum request and reply once with SHA-256."))
        else:
            say(lang("请先确认对方已就绪。开放 10 分钟，发送一个随机测试值，校验并签收一次结果。",
                     "The other terminal must be ready. Open a 10-minute grant, send one random test and check its reply."))
        say(lang("中继允许请求和结果。此客户端只处理一次，不调用模型。双方各自撤权。",
                 "The relay permits requests and results. This client handles one pair without a model. Each side closes its grant."))
        approve(step)
        try:
            g = c.allow(seconds=600, expected_grant=old)
        except (LinkError, OSError):
            say(lang("请用 state 检查授权是否已生效。切勿再次授权。",
                     "Check the grant with state before trying again."))
            raise
        say(lang("已开启授权，版本 ", "Grant opened, revision ") + str(g.rev))
        run = c.checksum_exchange(revision=g.rev)
        run.approve(role=step, expected_grant=g)
    say(lang("已就绪。中断后用 resume 继续或 stop 撤权。原版本 ",
             "Ready. If interrupted, use resume or stop. Original revision ") + str(g.rev))
    try:
        result = run.advance(wait=args.wait)
    except Pending:
        say(lang("存在未确认的操作。仅用原版本 resume 核对。切勿新建请求。",
                 "Unconfirmed. Use resume for this revision only. Do not send a new request."))
        raise
    record = result.observation
    summary = dict(role=result.role, revision=g.rev, until=g.until, phase=result.phase,
                   request_id=result.request_id, result_id=result.result_id,
                   approved_pairs=1, model_invoked=False, independent_operators_confirmed=False)
    if record is None:
        say(lang("仍在等待。未生成凭证，可在原授权有效期内用 resume 继续。",
                 "Waiting. No file yet. Use resume while the original grant is active."))
        return summary
    record.save(args.out)
    say(lang("本机凭证已保存。请与对方通过另一个可信渠道比对核对码。双方均已保存后，各自用 close 撤权。",
             "Observation saved. Compare codes on a separate trusted channel. Once both files exist, each side runs close."))
    return dict(**summary, code=record.code, signatures=record.signatures, closed=False)

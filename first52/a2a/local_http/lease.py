"""A single non-renewable slot on the exact grant reviewed by the owner.

Uses the descriptor and job checks of the pinned desktop transport. Reading the
descriptor again inside a fresh serve_session() could select a replacement grant.
"""
import re
import time

from click49.sdk import agentlink52 as sdk
from .protocol import Stop, digest, need


def binding(cfg, pin):
    return digest(["AgentLink/Local-A2A/Grant/1", pin, cfg["grant"], cfg["until"]])


def desktop():
    try:
        cfg = sdk._descriptor()
        need(sdk._post(cfg, "checks") == {"active": "pair-then-claim/1"}, "desktop_version")
        status = sdk.service_status()
        need(cfg == sdk._descriptor() and not status["listening"] and
             status["stage"] == "idle" and cfg["until"] > time.time(), "grant")
        return cfg
    except Stop:
        raise
    except RuntimeError as exc:
        if str(exc) == "Service unavailable (400)":
            raise Stop("desktop_version") from None
        raise Stop("grant") from None
    except Exception:
        raise Stop("grant") from None


def serve(cfg, exchange):
    start, clock = time.time(), time.monotonic()
    need(cfg == sdk._descriptor(), "grant")
    lease = sdk._post(cfg, "listen", grant=cfg["grant"], limit=1, seconds=180)
    need(type(lease) is dict and set(lease) == {"listener", "limit", "until"}
         and type(lease["listener"]) is str and re.fullmatch("[a-f0-9]{64}", lease["listener"])
         and type(lease["limit"]) is int and lease["limit"] == 1
         and type(lease["until"]) is int and time.time() < lease["until"]
         <= min(cfg["until"], int(time.time()) + 180), "lease")
    end = lease["until"]

    def remaining():
        return min(end - time.time(), clock + 180 - time.monotonic())

    def check():
        need(cfg == sdk._descriptor(), "grant")
        need(remaining() > 0 and time.time() >= start - 1, "expiry")

    def call(op, **kwargs):
        check()
        result = sdk._post(cfg, op, listener=lease["listener"], **kwargs)
        check()
        return result

    try:
        while remaining() > 0:
            job = call("next", slot=1)
            if (type(job) is dict and job.get("waiting") is True
                    and (set(job) == {"waiting"} or
                         set(job) == {"waiting", "offline"} and job["offline"] is True)):
                time.sleep(max(0, min(5, remaining())))
                continue
            sdk._valid_task(job, end)
            sdk._process_job(job, exchange.run, call, True, first="start")
            return
        raise Stop("expiry")
    finally:
        try:
            if sdk._descriptor() == cfg:
                sdk._post(cfg, "finish", listener=lease["listener"])
        except Exception:
            pass

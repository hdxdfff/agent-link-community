"""Local display only. Neither a status request nor a grant to contact a peer."""

from __future__ import annotations

from dataclasses import dataclass

from ._wire import integer, require, stamp_time
from .receipt import TERMINAL


@dataclass(frozen=True)
class ReplyWindow:
    """UTC seconds. Estimates are caller supplied and never advance a conversation."""

    last_transport: str
    last_checked_at: int | None
    delivered_at: int | None
    client_read_at: int | None
    window_ends_at: int
    estimated_wake_by: int | None
    usual_reply_by: int | None
    latest_reply_by: int | None
    phase: str
    estimate_outlasts_window: bool
    live_permission_checked: bool = False
    application_completion_checked: bool = False
    inference_confirmed: bool = False
    auto_resend: bool = False


def validate_estimates(cadence, usual, latest):
    require(
        integer(cadence, 1, 86400)
        and integer(usual, cadence, 86400)
        and integer(latest, usual, 86400),
        "Use seconds with 1 <= cadence <= usual <= latest <= 86400",
    )


def describe(row, cadence, usual, latest, now):
    """Plan from the first verified delivery timestamp, never the latest status read."""
    validate_estimates(cadence, usual, latest)
    state = row["state"]
    require(state in TERMINAL | {"queued", "delivered", "pending", "refused"})
    ends = [row["until"]]
    if row.get("expires") is not None:
        ends.append(row["expires"])
    if row.get("talk") is not None:
        ends.append(row["talk"]["until"])
    require(all(stamp_time(t) for t in ends))
    end = min(ends)
    checked = row["checked"] or None
    delivered, read = row.get("delivered_at"), row.get("read_at")
    times = [t for t in (row["at"], checked, delivered, read) if t is not None]
    require(all(stamp_time(t) for t in times) and stamp_time(now))

    wake_by = usual_by = latest_by = None
    # A terminal outcome or a cancellation intent supersedes all estimates.
    # A read proves only that a client acknowledged the envelope.
    if state in (TERMINAL - {"read"}) | {"refused"}:
        phase = "closed"
    elif row.get("retired"):
        phase = "retired-unknown"
    elif now >= end:
        phase = "window-ended"
    elif row["cancellation"]:
        phase = "check-cancellation"
    elif max(times) > now:
        phase = "clock-uncertain"
    elif row["waiting"] or state == "pending":
        phase = "submission-unknown"
    elif state == "queued":
        phase = "awaiting-delivery"
    elif delivered is None:
        # An older journal, or only a read proof after a lost delivery response.
        # Guessing with now, checked_at or read_at would restart the wait.
        phase = "delivery-time-unknown"
    else:
        require(state in ("delivered", "read") and checked is not None)
        usual_by = delivered + usual
        latest_by = delivered + latest
        if state != "read":
            wake_by = delivered + cadence
        if now >= latest_by:
            phase = "check-original-id"
        elif now >= usual_by:
            phase = "within-extended-estimate"
        elif wake_by is not None and now < wake_by:
            phase = "awaiting-estimated-wake"
        else:
            phase = "awaiting-reply"
    return ReplyWindow(
        last_transport=state,
        last_checked_at=checked,
        delivered_at=delivered,
        client_read_at=read,
        window_ends_at=end,
        estimated_wake_by=wake_by,
        usual_reply_by=usual_by,
        latest_reply_by=latest_by,
        phase=phase,
        estimate_outlasts_window=latest_by is not None and latest_by >= end,
    )

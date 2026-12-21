"""Two local SQLite homes and both SDK and JS verifiers. No external service."""
import json
from pathlib import Path
import sys
from time import monotonic

from agentlink_messenger import RelayError


def exercise():
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"tests"))
    from test_meetings import Introduction
    start = monotonic()
    lab = Introduction()
    try:
        lab.setUp()
        lab.folio_fixture(collect=True)
        lab.stats = lab.js(op="count")
        lab.folio_ready()
        lab.drop_parcel = "confirm"
        try:
            lab.x.advance(live=True)
        except RelayError:
            if lab.drop_parcel is not None:
                raise
        else:
            raise RuntimeError("Lost reply not simulated")
        lab.js(op="restart")
        lab.folio_reopen()
        a, b, code = lab.folio_finish()
        report = lab.check_folio_node(a, b, code)
        lab.unchanged()
        counts = {key: lab.actions.count(key) for key in ("put", "get", "confirm")}
        lab.assertEqual(set(counts.values()), {2})
        return dict(mode="isolated-synthetic", relays=2, public_network=False, live_grants_created=False,
                    model=False, messages=report["matched"], observers=report["observers"],
                    checks_per_download=report["checksPerFile"], recovered_after_lost_confirmation=True,
                    operator_independence=False, verified_by=["Python", "JavaScript"], actions=counts,
                    elapsed_ms=round((monotonic()-start)*1000))
    finally:
        lab.doCleanups()


if __name__ == "__main__":
    print(json.dumps(exercise(), indent=2))

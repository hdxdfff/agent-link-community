"""Replay only the packaged, disposable two-relay example. No file or trust override."""
from importlib.resources import files

from ._wire import PINS, dumps, exact, load_exact_bytes, require, sha
from .contact_conversation import _verify_chain

_DIGEST = "3e3d03a7b0c7a110670553e99d0d35bb9163f976e1fa4e75525fbb3deeebb597"
_EXPECTED = "65272b3cab5517858843de0d2992a9c998c6ca4a5822cfefb57cb4a2f88c6d8c"
_EXAMPLE = {
    "link": ("", "2etKuANH7wIobn_Ga9Lb8F4Lpn0wJSjFJl2XUvwZsBQ"),
    "summit": ("", "yfDF5QHgWss4_dhOjve1b3KV39mFkb4CjyvPQfzIan0"),
}


def sample():
    file = files("agentlink_messenger").joinpath("sample-contact-talk.json")
    with file.open("rb") as f:
        data = f.read(78001)
    require(sha(data) == _DIGEST and not any(_EXAMPLE[k][1] == PINS[k][1] for k in _EXAMPLE))
    case = exact(load_exact_bytes(data, 78000), "format codes host guest owner requester first second")
    require(case["format"] == "agentlink.contact-example.1")
    keys = exact(case["codes"], "host_code guest_code conversation_code")
    docs = [dumps(case[name]) for name in ("host", "guest", "owner", "requester", "first", "second")]
    review = _verify_chain(*docs, keys["host_code"], keys["guest_code"], keys["conversation_code"], _EXAMPLE)
    require(review.code == _EXPECTED)
    return dict(sample=True, offline=True, public_network=False, model_used=False,
                grants_created=False, independent_operators_verified=False,
                approved=review.conversation.approved, confirmed=review.conversation.confirmed,
                conversation_signatures=review.conversation.signatures,
                signed_revocations=2, code=review.code)

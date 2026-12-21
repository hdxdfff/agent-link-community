"""Read one or two joint downloads using the installed Agent Link SDK 5.27+."""
import sys
from agentlink_messenger import verify_folio_pair
from agentlink_messenger.__main__ import main


def verify_pair(data, expected=None):
    """5.26 helper name retained for applications that used the kit directly."""
    return verify_folio_pair(data, expected_code=expected)


if __name__ == "__main__":
    sys.exit(main(["folio", "verify", *sys.argv[1:]]))

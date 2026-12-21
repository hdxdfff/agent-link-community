"""Check a complete receipt set with the installed Agent Link SDK 5.27+."""
import sys
from agentlink_messenger import verify_folio as verify_complete
from agentlink_messenger.__main__ import main

__all__ = ["verify_complete"]

if __name__ == "__main__":
    sys.exit(main(["folio", "compare", *sys.argv[1:]]))

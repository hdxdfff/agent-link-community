"""Entry point for a verified ZIP or the source tree."""
from pathlib import Path
import sys

if __name__ == "__main__":
    here = Path(__file__).resolve().parent
    source = here.parts[-3:] == ("first52", "a2a", "local_http")
    sys.path.insert(0, str(here.parents[2] if source else here))
    from first52.a2a.local_http.cli import main
    sys.exit(main(sys.argv[1:]))

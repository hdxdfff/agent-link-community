"""Entry point for the extracted A2A Starter kit."""
import json
import sys
try:
    from first52.a2a.quickstart import main
except ImportError:
    sys.exit("Install requirements.txt in this Python environment. See README.md.")
if __name__ == "__main__":
    try:
        print(json.dumps(main(sys.argv[1:]), separators=(',', ':')))
    except FileExistsError:
        sys.exit("File or directory already exists. Inspect the existing receipt. Nothing was overwritten.")
    except Exception:
        sys.exit("Stopped. Check setup, arguments, network or authorization. Inspect local records before retrying.")

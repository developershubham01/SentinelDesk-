"""Import normalized JSON Lines from stdin. Preserve the source event IDs on retries."""
import json
import os
import sys
from urllib.error import HTTPError
from urllib.request import Request, urlopen


def main():
    for line_number, line in enumerate(sys.stdin, 1):
        if not line.strip():
            continue
        try:
            event = json.loads(line)
            req = Request("http://api:8000/events", data=json.dumps(event).encode(),
                          headers={"X-API-Key": os.environ["API_KEY"], "Content-Type": "application/json"})
            with urlopen(req, timeout=12) as res:
                print(line_number, res.status, event["id"], flush=True)
        except HTTPError as exc:
            raise SystemExit(f"Line {line_number}: HTTP {exc.code}: {exc.read(1024).decode()}")
        except (ValueError, OSError, KeyError) as exc:
            raise SystemExit(f"Line {line_number}: {exc}")


if __name__ == "__main__":
    main()

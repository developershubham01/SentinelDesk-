"""Emit only synthetic events to the local ingestion API."""
import hashlib
import os
import time
from datetime import UTC, datetime, timedelta
from urllib.request import Request, urlopen
from uuid import uuid4
import json


def main():
    start = datetime.now(UTC)
    run = str(uuid4())
    host = 1 + int(hashlib.sha256(run.encode()).hexdigest()[:4], 16) % 250
    for i in range(26):
        burst = i >= 15
        source = "server" if burst else ["network", "application", "server"][i % 3]
        event = dict(id=str(uuid4()), timestamp=(start - timedelta(seconds=26-i)).isoformat(),
                     source=source, action="login" if burst else
                     {"network": "connection", "application": "request", "server": "system"}[source],
                     outcome="failure" if burst else "success",
                     ip=f"203.0.113.{host}" if burst else f"192.0.2.{i+1}",
                     bytes_sent=200 if burst else 1024 + i * 300,
                     message="Authentication rejected for demo account" if burst else "Routine service activity")
        req = Request("http://api:8000/events", data=json.dumps(event).encode(),
                      headers={"Content-Type": "application/json", "X-API-Key": os.environ["API_KEY"]})
        with urlopen(req, timeout=12) as res:
            print(i + 1, res.status, event["ip"], flush=True)
        time.sleep(0.15)
    print("Filter on", f"203.0.113.{host}", "to inspect the burst.")


if __name__ == "__main__":
    main()

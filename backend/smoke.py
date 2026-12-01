"""Exercise the running stack from the API container with isolated synthetic records."""
import os
from datetime import UTC, datetime, timedelta
from time import monotonic, sleep
from uuid import uuid4

import requests

BASE = "http://api:8000"
viewer = {"X-API-Key": os.environ["VIEW_KEY"]}
sensor = {"X-API-Key": os.environ["API_KEY"]}


def main():
    ip = "2001:db8::" + uuid4().hex[:4] + ":" + uuid4().hex[:4]
    assert requests.get(BASE + "/logs", timeout=6).status_code == 401
    start = datetime.now(UTC) - timedelta(seconds=10)
    for n in range(10):
        event = dict(id=str(uuid4()), timestamp=(start + timedelta(seconds=n)).isoformat(),
                     source="server", action="login", outcome="failure", ip=ip,
                     message="Synthetic integration check", bytes_sent=200)
        res = requests.post(BASE + "/events", json=event, headers=sensor, timeout=12)
        assert res.status_code == 202, res.text
    # Replay the final record and check the indexed evidence and unique count.
    requests.post(BASE + "/events", json=event, headers=sensor, timeout=12).raise_for_status()
    deadline = monotonic() + 90
    while monotonic() < deadline:
        res = requests.get(BASE + "/logs", params={"ip": ip}, headers=viewer, timeout=8)
        if res.ok and len(res.json()) == 10:
            break
        sleep(2)
    else:
        raise RuntimeError("Ten records did not reach the search index in 90 seconds")
    last = next(doc for doc in res.json() if doc["id"] == event["id"])
    assert last["severity"] == "critical" and last["failures_5m"] == 10, last
    report = requests.get(BASE + "/reports/" + last["id"], headers=viewer, timeout=8)
    assert report.ok and last["id"] in report.text
    print("PASS: access control, broker ingestion, deduplication, search, critical detection and report")


if __name__ == "__main__":
    main()

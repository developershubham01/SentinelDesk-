import json
import os
from collections import Counter
from datetime import UTC, datetime
from secrets import compare_digest
from threading import Event as Signal
from uuid import UUID

import redis
import requests
from confluent_kafka import Producer
from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.responses import PlainTextResponse

from common import Event, INDEX, LEVELS, TOPIC, connect, initialize

app = FastAPI(title="SentinelDesk", version="1.0")
producer = Producer({"bootstrap.servers": os.environ["KAFKA_HOST"], "enable.idempotence": True,
                     "message.timeout.ms": 8000})
cache = redis.Redis.from_url(os.environ["REDIS_URL"], socket_connect_timeout=1, socket_timeout=1)


def guard(name):
    def check(x_api_key: str = Header(default="")):
        if not compare_digest(x_api_key.encode(), os.environ[name].encode()):
            raise HTTPException(401, "Invalid access key")
    return check


viewer = Depends(guard("VIEW_KEY"))
sensor = Depends(guard("API_KEY"))


@app.on_event("startup")
def startup():
    initialize()


@app.get("/health")
def health():
    return {"api": "running"}


@app.post("/events", status_code=202, dependencies=[sensor])
def ingest(event: Event):
    done = Signal()
    errors = []

    def delivered(error, _message):
        if error:
            errors.append(str(error))
        done.set()

    try:
        producer.produce(TOPIC, key=event.ip, value=event.model_dump_json(), on_delivery=delivered)
    except BufferError:
        raise HTTPException(503, "Ingest buffer full")
    from time import monotonic
    deadline = monotonic() + 10
    while not done.is_set() and monotonic() < deadline:
        producer.poll(0.1)
    if not done.is_set() or errors:
        raise HTTPException(503, "Broker acknowledgement unavailable. Retry with the same event ID.")
    return {"id": event.id, "status": "queued"}


@app.get("/logs", dependencies=[viewer])
def logs(q: str = Query("", max_length=200), severity: str = "", source: str = "",
         ip: str = "", hours: int = Query(24, ge=1, le=720),
         offset: int = Query(0, ge=0, le=9900), limit: int = Query(50, ge=1, le=100)):
    from ipaddress import ip_address
    if severity and severity not in LEVELS:
        raise HTTPException(422, "Unknown severity")
    if ip:
        try:
            ip = str(ip_address(ip))
        except ValueError:
            raise HTTPException(422, "Invalid IP")
    filters = [{"range": {"timestamp": {"gte": f"now-{hours}h"}}}]
    for field, value in (("severity", severity), ("source", source), ("ip", ip)):
        if value:
            filters.append({"term": {field: value}})
    query = {"bool": {"filter": filters, "must": [{"match": {"message": q}}] if q else []}}
    try:
        res = requests.post(INDEX + "/_search", json={"query": query, "size": limit, "from": offset,
                            "sort": [{"timestamp": "desc"}, {"id": "asc"}]}, timeout=4)
        res.raise_for_status()
    except requests.RequestException:
        raise HTTPException(503, "Search index is starting or unavailable")
    return [hit["_source"] for hit in res.json()["hits"]["hits"]]


@app.get("/summary", dependencies=[viewer])
def summary(hours: int = Query(24, ge=1, le=720)):
    key = f"summary:v1:{hours}"
    try:
        cached = cache.get(key)
        if cached:
            return json.loads(cached)
    except redis.RedisError:
        pass
    window = "ts >= now() - %s * interval '1 hour'"
    with connect() as db:
        counts = db.execute(f"SELECT severity,count(*) AS n FROM events WHERE {window} GROUP BY severity",
                            (hours,)).fetchall()
        ips = db.execute(f"""SELECT host(ip) AS ip,count(*) AS n FROM events WHERE {window}
              AND severity IN ('high','critical') GROUP BY ip ORDER BY n DESC, ip LIMIT 5""",
              (hours,)).fetchall()
        trend = db.execute(f"""SELECT date_trunc('hour',ts) AS hour, count(*) AS n,
              count(*) FILTER (WHERE severity <> 'low') AS flagged FROM events WHERE {window}
              GROUP BY hour ORDER BY hour""", (hours,)).fetchall()
    totals = Counter({r["severity"]: r["n"] for r in counts})
    data = dict(total=sum(totals.values()), counts=dict(totals), ips=ips,
                trend=[dict(r, hour=r["hour"].isoformat()) for r in trend])
    try:
        cache.setex(key, 3, json.dumps(data))
    except redis.RedisError:
        pass
    return data


@app.get("/reports/{event_id}", dependencies=[viewer], response_class=PlainTextResponse)
def report(event_id: UUID):
    with connect() as db:
        row = db.execute("SELECT doc FROM events WHERE id=%s", (event_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Unknown event")
    d = row["doc"]
    evidence = ", ".join(d["reasons"]) or "Within demo baseline"
    return "\n".join(["# Incident report", "", f"Event ID: {event_id}",
        f"Generated (UTC): {datetime.now(UTC).isoformat()}", f"Observed: {d['timestamp']}",
        f"Source: {d['source']} | IP: {d['ip']}", f"Activity: {d['action']} / {d['outcome']}",
        f"Severity: {d['severity']}", "", "## Detection evidence", "", evidence,
        f"Five-minute failed login count: {d['failures_5m']}",
        f"Isolation Forest decision score: {d['anomaly_score']}", f"Model: {d['model_version']}",
        "", "## Analyst follow-up", "", "Correlate the event with authentication and application records.",
        "Record the disposition and owner after review.", ""])

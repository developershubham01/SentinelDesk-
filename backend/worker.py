import json
import os
import smtplib
from email.message import EmailMessage
from time import sleep

import requests
from confluent_kafka import Consumer
from psycopg.types.json import Jsonb

from common import Event, INDEX, TOPIC, connect, initialize
from detection import classify, train


def persist(event, models):
    failed = event.action == "login" and event.outcome == "failure"
    with connect() as db:
        db.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (event.ip,))
        prior = db.execute("SELECT doc FROM events WHERE id=%s", (event.id,)).fetchone()
        if prior:
            return prior["doc"]
        count = db.execute("""SELECT count(*) AS n FROM events WHERE ip=%s AND failed
            AND ts BETWEEN %s::timestamptz - interval '5 minutes' AND %s""",
            (event.ip, event.timestamp, event.timestamp)).fetchone()["n"]
        doc = event.model_dump(mode="json")
        doc.update(classify(models, count + int(failed), event.bytes_sent, failed))
        db.execute("INSERT INTO events(id,ts,ip,failed,severity,doc) VALUES (%s,%s,%s,%s,%s,%s)",
                   (event.id, event.timestamp, event.ip, failed, doc["severity"], Jsonb(doc)))
        return doc


def deliver_email(doc):
    if doc["severity"] not in ("high", "critical"):
        return
    with connect() as db:
        row = db.execute("SELECT emailed FROM events WHERE id=%s FOR UPDATE", (doc["id"],)).fetchone()
        if row["emailed"]:
            return
        mail = EmailMessage()
        mail["From"] = "sensor@sentinel.test"
        mail["To"] = "analyst@sentinel.test"
        mail["Subject"] = f'{doc["severity"].upper()} incident from {doc["ip"]}'
        mail["Message-ID"] = f'<{doc["id"]}@sentinel.test>'
        mail.set_content(json.dumps(doc, indent=2))
        with smtplib.SMTP(os.environ["SMTP_HOST"], 1025, timeout=6) as smtp:
            smtp.send_message(mail)
        db.execute("UPDATE events SET emailed=true WHERE id=%s", (doc["id"],))


def main():
    initialize()
    mapping = {k: {"type": "keyword"} for k in
               ("id", "source", "action", "outcome", "severity", "model_version")}
    mapping.update(ip={"type": "ip"}, timestamp={"type": "date"}, message={"type": "text"})
    response = requests.put(INDEX, json={"mappings": {"properties": mapping}}, timeout=8)
    if not response.ok and "resource_already_exists_exception" not in response.text:
        response.raise_for_status()
    models = train()
    consumer = Consumer({"bootstrap.servers": os.environ["KAFKA_HOST"], "group.id": "analysis-v1",
                         "auto.offset.reset": "earliest", "enable.auto.commit": False})
    consumer.subscribe([TOPIC])
    try:
        while True:
            record = consumer.poll(1)
            if record is None:
                continue
            if record.error():
                print(record.error(), flush=True)
                sleep(1)
                continue
            event = Event.model_validate_json(record.value())
            doc = persist(event, models)
            requests.put(INDEX + "/_doc/" + doc["id"], json=doc, timeout=8).raise_for_status()
            deliver_email(doc)
            consumer.commit(message=record, asynchronous=False)
    finally:
        consumer.close()


if __name__ == "__main__":
    main()

import os
from datetime import UTC, datetime, timedelta
from ipaddress import ip_address
from typing import Literal
from uuid import UUID

import psycopg
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator
from psycopg.rows import dict_row

TOPIC = "security-events-v1"
INDEX = os.environ.get("ES_URL", "http://search:9200") + "/events-v1"
LEVELS = ("low", "medium", "high", "critical")


class Event(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID
    timestamp: AwareDatetime
    source: Literal["server", "network", "application"]
    action: Literal["login", "connection", "request", "system"]
    outcome: Literal["success", "failure", "info"]
    ip: str
    bytes_sent: int = Field(default=0, ge=0, le=10**12)
    message: str = Field(min_length=1, max_length=1024)

    @field_validator("ip")
    @classmethod
    def validate_ip(cls, value):
        return str(ip_address(value))

    @field_validator("timestamp")
    @classmethod
    def validate_timestamp(cls, value):
        if value > datetime.now(UTC) + timedelta(minutes=2):
            raise ValueError("timestamp too far in the future")
        return value.astimezone(UTC)


def connect():
    return psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row)


def initialize():
    with connect() as db:
        db.execute("SELECT pg_advisory_xact_lock(48123)")
        db.execute("""CREATE TABLE IF NOT EXISTS events (
            id uuid PRIMARY KEY, ts timestamptz NOT NULL, ip inet NOT NULL,
            failed boolean NOT NULL, severity text NOT NULL, doc jsonb NOT NULL,
            emailed boolean NOT NULL DEFAULT false)""")
        db.execute("CREATE INDEX IF NOT EXISTS events_ip_ts ON events(ip, ts)")
        db.execute("CREATE INDEX IF NOT EXISTS events_ts ON events(ts)")

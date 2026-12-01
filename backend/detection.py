"""Deterministic teaching models trained on synthetic examples."""
import math
from random import Random

from sklearn.ensemble import IsolationForest, RandomForestClassifier

LEVELS = ["low", "medium", "high", "critical"]


def features(failures, size, failed):
    return [min(failures, 30), math.log1p(size), int(failed)]


def train():
    rng = Random(42)
    normal = [features(rng.choice([0, 0, 0, 1, 2]), rng.randint(100, 60000),
                       rng.random() < 0.08) for _ in range(1400)]
    x, y = [], []
    for _ in range(2400):
        count = rng.randint(0, 14)
        size = int(10 ** rng.uniform(2, 8))
        x.append(features(count, size, rng.choice([True, False])))
        y.append(3 if count >= 10 else 2 if count >= 5 else
                 1 if size >= 1_000_000 or count >= 3 else 0)
    isolation = IsolationForest(contamination=0.025, random_state=42).fit(normal)
    forest = RandomForestClassifier(n_estimators=64, random_state=42).fit(x, y)
    return isolation, forest


def classify(models, failures, size, failed):
    vector = [features(failures, size, failed)]
    score = float(models[0].decision_function(vector)[0])
    rank = int(models[1].predict(vector)[0])
    reasons = []
    if score < 0:
        rank = max(rank, 1)
        reasons.append("Outside synthetic baseline")
    if failures >= 5:
        rank = max(rank, 3 if failures >= 10 else 2)
        reasons.append("Repeated login failures from source IP")
    if rank and not reasons:
        reasons.append("Elevated activity profile")
    return dict(severity=LEVELS[rank], anomaly_score=round(score, 5),
                failures_5m=failures, reasons=reasons, model_version="synthetic-v1")

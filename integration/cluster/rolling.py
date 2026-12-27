# /// script
# dependencies = ["pyyaml==6.0.3"]
# ///
"""Verify a real surge and drain against the configured connection budget."""

import time
from pathlib import Path

from lab import apply, get, kubectl
from verify import permissions, sql

apply(
    {
        "apiVersion": "v1",
        "kind": "ConfigMap",
        "metadata": {"name": "probe-witness"},
        "data": {"witness.mjs": Path(__file__).with_name("witness.mjs").read_text()},
    }
)
start = time.monotonic()
old = {p["metadata"]["uid"] for p in get("pod", labels="app=notesense-api")["items"]}
assert len(old) == 2
kubectl("rollout", "restart", "deployment/notesense-api")
peak = 0
connections = 0
while time.monotonic() - start < 160:
    pods = get("pod", labels="app=notesense-api")["items"]
    alive = [p for p in pods if not p["metadata"].get("deletionTimestamp")]
    ready = [
        p
        for p in alive
        if any(
            c["type"] == "Ready" and c["status"] == "True"
            for c in p["status"].get("conditions", [])
        )
    ]
    assert len(ready) >= 2 and len(alive) <= 3 and len(pods) <= 5
    peak = max(peak, len(alive))
    connections = max(
        connections,
        int(sql("SELECT count(*) FROM pg_stat_activity WHERE usename='ns_api'")),
    )
    if len(ready) == 2 and not old.intersection(p["metadata"]["uid"] for p in pods):
        break
    time.sleep(0.7)
else:
    raise RuntimeError("Drain did not finish")
assert peak == 3 and 0 < connections <= 115
print(
    "Rolled both APIs with at least 2 ready, peak",
    peak,
    "pods and",
    connections,
    "observed DB connections",
)
permissions()

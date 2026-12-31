# /// script
# dependencies = ["pyyaml==6.0.3"]
# ///
import json
import secrets
import time

from lab import DIR, PG, apply, get, wait
from verify import sql

name = "rehearsal-" + secrets.token_hex(4)
before = json.loads((DIR / "before.json").read_text())
assert sql("SELECT confirmed FROM repository WHERE position=confirmed") == str(
    before["position"]
)
start = time.monotonic()
apply(
    {
        "apiVersion": "postgresql.cnpg.io/v1",
        "kind": "Backup",
        "metadata": {"name": name},
        "spec": {
            "cluster": {"name": PG},
            "target": "primary",
            "method": "plugin",
            "pluginConfiguration": {"name": "barman-cloud.cloudnative-pg.io"},
        },
    }
)


def finished():
    current = get("backup", name).get("status", {})
    if current.get("phase") == "failed":
        raise RuntimeError("Base backup failed")
    if current.get("phase") == "completed":
        return current


result = wait(finished, "Barman base backup", timeout=1800, delay=4)
assert result["backupId"] and result["endLSN"] and result["endWal"]
assert sql("SELECT confirmed FROM repository WHERE position=confirmed") == str(
    before["position"]
)
record = {
    "name": name,
    "backup": result["backupId"],
    "endLSN": result["endLSN"],
    "position": before["position"],
    "elapsed": round(time.monotonic() - start, 3),
}
(DIR / "backup.json").write_text(json.dumps(record))
print(json.dumps(record))

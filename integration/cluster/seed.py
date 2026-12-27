# /// script
# dependencies = ["pyyaml==6.0.3"]
# ///
"""Seed a quiescent k3d test repository. Never connect to a supplied application URL."""

import base64
import json
import os
import secrets
import subprocess
import sys

from install import job_manifest
from lab import DIR, PG, ROOT, apply, forward, get, key, kubectl, wait, wait_job


def seed():
    kubectl("scale", "deployment/notesense-api", "--replicas=0")
    wait(
        lambda: not get("pod", labels="app=notesense-api")["items"], "no attached APIs"
    )
    ca = DIR / "pg.crt"
    ca.write_bytes(base64.b64decode(get("secret", PG + "-ca")["data"]["ca.crt"]))
    with (
        forward("svc/" + PG + "-rw", 5432) as pg,
        forward("svc/notesense-converter", 443) as port,
    ):
        env = dict(
            os.environ,
            NS_SEED="disposable-k3d",
            NS_PG_PORT=str(pg),
            NS_PG_CA=str(ca),
            NOTESENSE_DATABASE_PASSWORD=key("db-setup"),
            NOTESENSE_EPOCH=key("epoch", 0),
            NOTESENSE_LINEAGE=key("lineage", 0),
            NOTESENSE_CONVERTER_URL=f"https://127.0.0.1:{port}",
            NOTESENSE_CONVERTER_SECRET=key("converter-token"),
            NODE_EXTRA_CA_CERTS=str(DIR / "lab-root.crt"),
        )
        subprocess.run(
            ["node", "integration/cluster/seed.mjs"],
            cwd=ROOT,
            env=env,
            check=True,
            timeout=3600,
        )
    kubectl("scale", "deployment/notesense-api", "--replicas=2")
    print(kubectl("rollout", "status", "deploy/notesense-api", "--timeout=120s"))


if __name__ == "__main__":
    if sys.argv[1:] == ["rebuild"]:
        name = "rebuild-" + secrets.token_hex(3)
        apply(job_manifest("rebuild", name))
        print(json.dumps(wait_job(name, timeout=1800)))
    else:
        seed()

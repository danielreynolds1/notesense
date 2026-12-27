# /// script
# dependencies = ["pyyaml==6.0.3"]
# ///
"""Recover to the end of the older physical base, into a new namespace."""

import base64
import json
import time
from pathlib import Path

import yaml
from database import manifests, status
from install import gateway, policy
from lab import DIR, RESTORED, apply, get, key, run, secret, wait
from verify import sql


def copy_credential(name, target=None):
    original = get("secret", name)
    data = {k: base64.b64decode(v).decode() for k, v in original["data"].items()}
    secret(target or name, data, RESTORED, original["type"])


def provision():
    apply({"apiVersion": "v1", "kind": "Namespace", "metadata": {"name": RESTORED}})
    # Separated credentials for both PG clusters. Restrict the original
    # archive to read-only credentials outside this disposable lab.
    for name in [
        "archive-ca",
        "archive-writer",
        "journal",
        "monitor-journal",
        "setup-journal",
        "recovery-journal",
        "test-trust",
        "installation",
        "preview",
        "activation",
        "converter-secret",
        "converter-tls",
        "converter-ca",
        "entra",
    ]:
        copy_credential(name)
    copy_credential("archive-writer", "archive-reader")
    for role in ["setup", "api", "check", "restore", "monitor"]:
        secret(
            "db-" + role,
            {"username": "ns_" + role, "password": key("candidate-" + role)},
            RESTORED,
            "kubernetes.io/basic-auth",
        )
    gateway(RESTORED)
    policy(RESTORED)
    apply(
        {
            "apiVersion": "v1",
            "kind": "ConfigMap",
            "metadata": {"name": "probe-witness"},
            "data": {
                "witness.mjs": Path(__file__).with_name("witness.mjs").read_text()
            },
        },
        RESTORED,
    )


def recover():
    base = json.loads((DIR / "backup.json").read_text())
    template = run("kubectl", "kustomize", "deploy/recovery").replace(
        "REPLACE_BACKUP_ID", base["backup"]
    )
    template = template.replace("REPLACE_UNIQUE_NEW_PREFIX", "restored-" + base["name"])
    documents = list(yaml.safe_load_all(template))
    archive, cluster, _, _ = manifests()
    original = cluster["spec"]
    for doc in documents:
        spec = doc["spec"]
        if doc["kind"] == "Cluster":
            spec["resources"] = original["resources"]
            spec["storage"] = original["storage"]
            spec["postgresql"]["parameters"] = original["postgresql"]["parameters"]
        if doc["kind"] == "ObjectStore":
            spec["configuration"]["endpointURL"] = archive["spec"]["configuration"][
                "endpointURL"
            ]
    start = time.monotonic()
    apply(documents, RESTORED, dry=True)
    apply(documents, RESTORED)
    primary = wait(
        lambda: status(namespace=RESTORED),
        "isolated physical restore",
        timeout=1800,
        delay=5,
    )
    assert sql("SELECT position FROM repository", primary, RESTORED) == str(
        base["position"]
    )
    assert (
        sql("SELECT count(*) FROM pages WHERE id LIKE 'p%'", primary, RESTORED)
        == "50000"
    )
    assert sql("SELECT count(*)>0 FROM login.sessions", primary, RESTORED) == "t"
    print(
        json.dumps(
            {
                "namespace": RESTORED,
                "position": base["position"],
                "elapsed": round(time.monotonic() - start, 3),
            }
        )
    )


if __name__ == "__main__":
    provision()
    recover()

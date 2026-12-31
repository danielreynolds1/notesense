# /// script
# dependencies = ["pyyaml==6.0.3"]
# ///
"""Exercise the maintenance image against separate original and restored clusters."""

import json
import secrets
import sys
import time
import urllib.request
import uuid
from concurrent.futures import ThreadPoolExecutor
from urllib.error import HTTPError

from database import status
from install import job_manifest, workloads
from lab import (
    DIR,
    NS,
    PG,
    RESTORED,
    TENANT,
    apply,
    forward,
    get,
    key,
    kubectl,
    secret,
    wait,
    wait_job,
)
from verify import sql


def candidate_sql(query):
    return sql(query, status(namespace=RESTORED), RESTORED)


def maintenance(command, namespace, extra=None, success=True):
    assert namespace in (NS, RESTORED)
    name = command + "-" + secrets.token_hex(3)
    manifest = job_manifest(command, name)
    container = manifest["spec"]["template"]["spec"]["containers"][0]
    if command in ["restore", "fence", "activate"]:
        container["envFrom"][1] = {"secretRef": {"name": "recovery-journal"}}
        host = f"{PG}-rw.{namespace}.svc"
        for env in container["env"]:
            if env["name"] == "NOTESENSE_DATABASE":
                env["value"] = (
                    env["value"]
                    .replace("ns_setup", "ns_restore")
                    .replace(PG + "-rw", host)
                )
            if env["name"] == "NOTESENSE_DATABASE_PASSWORD":
                env["valueFrom"]["secretKeyRef"]["name"] = "db-restore"
        container["env"].append(
            {"name": "NOTESENSE_MAINTENANCE_TARGET", "value": host + "/notesense"}
        )
    if extra:
        secret(
            "approval-" + name,
            {"NOTESENSE_" + k: str(v) for k, v in extra.items()},
            namespace,
        )
        container["envFrom"].append({"secretRef": {"name": "approval-" + name}})
    start = time.monotonic()
    apply(manifest, namespace)
    try:
        result = wait_job(name, namespace, timeout=1800, success=success)
    finally:
        if extra:
            kubectl("delete", "secret", "approval-" + name, namespace=namespace)
    print(
        command,
        namespace,
        "passed" if success else "refused",
        round(time.monotonic() - start, 3),
        "s",
        flush=True,
    )
    return result


def protected(name, namespace, extra):
    _, api, *_ = workloads(namespace)
    template = api["spec"]["template"]
    pod = template["spec"]
    pod["containers"] = pod["containers"][:1]
    pod["volumes"] = [v for v in pod["volumes"] if v["name"] != "witness"]
    for volume in pod["volumes"]:
        if volume["name"] == "protection" and namespace == RESTORED:
            volume["secret"]["secretName"] = "preview"
    pod["containers"][0]["env"] += [
        {"name": "NOTESENSE_" + k, "value": v} for k, v in extra.items()
    ]
    template.update(apiVersion="v1", kind="Pod")
    template["metadata"]["name"] = name
    pod["terminationGracePeriodSeconds"] = 8
    apply(template, namespace)
    try:
        kubectl(
            "wait",
            "--for=condition=ContainersReady=false",
            "pod/" + name,
            "--timeout=30s",
            namespace=namespace,
        )

        def refused():
            log = kubectl("logs", name, "-c", "api", namespace=namespace, check=False)
            return log.count("Repository not ready (ProtocolException)") >= 2

        wait(refused, "closed admission " + name, timeout=40)
        with forward("pod/" + name, 8080, namespace) as port:
            for path in ["health/live", "health", "session", "pages"]:
                try:
                    r = urllib.request.urlopen(
                        f"http://127.0.0.1:{port}/api/v2/{path}", timeout=5
                    )
                except HTTPError as error:
                    r = error
                assert r.code == (200 if path == "health/live" else 503)
                if path in ["session", "pages"]:
                    assert json.load(r) == {"code": "unavailable"}
        print(name, "live and unready, protected routes refused", flush=True)
    finally:
        kubectl("delete", "pod/" + name, "--wait=false", namespace=namespace)


def negative():
    wait(lambda: status(namespace=RESTORED), "restored cluster")
    with ThreadPoolExecutor(2) as pool:
        lag = pool.submit(protected, "lagging", RESTORED, {})
        # Never select an extra pod on the public Service.
        foreign = pool.submit(
            protected, "foreign", RESTORED, {"LINEAGE": str(uuid.uuid4())}
        )
        lag.result()
        foreign.result()
    assert candidate_sql("SELECT position FROM repository") != sql(
        "SELECT position FROM repository"
    )


def pin():
    point = maintenance("checkpoint", NS)
    assert point["position"] == json.loads((DIR / "after.json").read_text())["position"]
    return {"TRUST_POSITION": point["position"], "TRUST_DIGEST": point["digest"]}


def restore():
    trusted = pin()
    before = candidate_sql("SELECT position FROM repository")
    # A stale approval and an incorrect seal must leave the live writer usable.
    assert (
        maintenance(
            "restore", RESTORED, {**trusted, "TRUST_POSITION": int(before)}, False
        )
        == "unavailable"
    )
    assert (
        maintenance("fence", NS, {**trusted, "APPROVED_SEAL": "0" * 64}, False)
        == "forbidden"
    )
    assert pin() == trusted
    assert candidate_sql("SELECT position FROM repository") == before
    result = maintenance("restore", RESTORED, trusted)
    assert result["replayed"] == trusted["TRUST_POSITION"] - int(before)
    assert (
        result["position"] == trusted["TRUST_POSITION"] and result["fragments"] > 350000
    )
    assert (
        candidate_sql(
            "SELECT NOT ready AND NOT EXISTS(SELECT FROM login.sessions) AND NOT EXISTS(SELECT FROM login.keys) FROM repository"
        )
        == "t"
    )
    (DIR / "approval.json").write_text(
        json.dumps(
            {
                **trusted,
                "APPROVED_SEAL": result["seal"],
                "NEXT_EPOCH": result["nextEpoch"],
            }
        )
    )
    assert (
        maintenance(
            "activate", RESTORED, json.loads((DIR / "approval.json").read_text()), False
        )
        == "unavailable"
    )
    assert pin() == trusted
    print(
        "Restored",
        result["replayed"],
        "records,",
        result["fragments"],
        "search fragments",
    )


def api(verify):
    service, deployment, budget, *converter = workloads(RESTORED)
    pod = deployment["spec"]["template"]["spec"]
    for v in pod["volumes"]:
        if v["name"] == "protection":
            v["secret"]["secretName"] = "preview" if verify else "activation"
    if verify:
        deployment["spec"]["replicas"] = 1
        container = pod["containers"][0]
        container["env"].append({"name": "NOTESENSE_VERIFY_ONLY", "value": "1"})
        for row in container["env"]:
            if row["name"] == "NOTESENSE_DATABASE":
                row["value"] = row["value"].replace("ns_api", "ns_check")
            if row["name"] == "NOTESENSE_DATABASE_PASSWORD":
                row["valueFrom"]["secretKeyRef"]["name"] = "db-check"
        container["envFrom"][1] = {"secretRef": {"name": "monitor-journal"}}
        apply([service, deployment], RESTORED)
    else:
        apply([service, deployment, budget, *converter], RESTORED)
    for name in ["api"] if verify else ["converter", "api"]:
        print(
            kubectl(
                "rollout",
                "status",
                "deploy/notesense-" + name,
                "--timeout=140s",
                namespace=RESTORED,
            )
        )


def stop(namespace):
    kubectl("scale", "deploy/notesense-api", "--replicas=0", namespace=namespace)
    wait(
        lambda: (
            not get("pod", namespace=namespace, labels="app=notesense-api")["items"]
        ),
        "drain",
        timeout=90,
    )


def activate():
    approval = json.loads((DIR / "approval.json").read_text())
    assert (DIR / "compared.json").exists()
    assert (
        json.loads((DIR / "compared.json").read_text())["position"]
        == approval["TRUST_POSITION"]
    )
    stop(RESTORED)
    stop(NS)
    kubectl(
        "patch",
        "cronjob/notesense-monitor",
        "--type=merge",
        "-p",
        '{"spec":{"suspend":true}}',
    )
    assert pin() == {k: v for k, v in approval.items() if k.startswith("TRUST_")}
    assert maintenance("fence", NS, approval)["seal"] == approval["APPROVED_SEAL"]
    assert maintenance("checkpoint", NS, success=False) == "unavailable"
    activated = maintenance("activate", RESTORED, approval)
    assert activated["epoch"] == approval["NEXT_EPOCH"] and activated["epoch"] != key(
        "epoch", 0
    )
    assert (
        candidate_sql(
            "SELECT ready AND NOT EXISTS(SELECT FROM login.sessions) AND NOT EXISTS(SELECT FROM login.keys) FROM repository"
        )
        == "t"
    )
    secret(
        "installation",
        {
            "NOTESENSE_TENANT": TENANT,
            "NOTESENSE_LINEAGE": key("lineage", 0),
            "NOTESENSE_EPOCH": activated["epoch"],
        },
        RESTORED,
    )
    assert maintenance("checkpoint", RESTORED)["position"] == approval["TRUST_POSITION"]
    api(False)


if __name__ == "__main__":
    for mode in sys.argv[1:]:
        {
            "negative": negative,
            "restore": restore,
            "preview": lambda: api(True),
            "activate": activate,
        }[mode]()

# /// script
# dependencies = ["pyyaml==6.0.3"]
# ///
"""Apply the checked-in operator resources with smaller disposable nodes."""

from lab import NS, PG, apply, get, load, wait


def manifests():
    archive, database, schedule, network = load("database/postgres")
    archive["spec"]["configuration"]["endpointURL"] = "https://archive.ns-fixtures.svc"
    spec = database["spec"]
    spec["resources"] = {
        "requests": {"cpu": "100m", "memory": "192Mi"},
        "limits": {"cpu": "2", "memory": "1Gi"},
    }
    spec["storage"]["size"] = "12Gi"
    spec["postgresql"]["parameters"].update(shared_buffers="128MB", max_wal_size="1GB")
    return archive, database, schedule, network


def status(name=PG, namespace=NS):
    cluster = get("cluster", name, namespace)
    detail = cluster.get("status", {})
    if (
        detail.get("readyInstances") == 3
        and detail.get("phase") == "Cluster in healthy state"
    ):
        return detail.get("currentPrimary")


def start():
    objects = list(manifests())
    apply(objects, dry=True)
    apply(objects)
    primary = wait(status, "healthy synchronous replicas", timeout=540, delay=5)
    print("Primary", primary, "with two replicas", flush=True)
    print(get("failoverquorum", PG).get("status", {}), flush=True)


if __name__ == "__main__":
    start()

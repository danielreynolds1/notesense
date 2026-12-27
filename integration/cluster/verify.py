# /// script
# dependencies = ["pyyaml==6.0.3"]
# ///
"""Probe actual Service routes, SQL privileges, operating limits and quorum."""

import json
import subprocess

from database import status
from install import CONSTRAINED, GATEWAY, PROBE
from lab import FIXTURE, NS, PG, apply, get, kubectl


def sql(query, primary=None, namespace=NS):
    return kubectl(
        "exec",
        primary or status(),
        "-c",
        "postgres",
        "--",
        "psql",
        "-XAtq",
        "-v",
        "ON_ERROR_STOP=1",
        "-d",
        "notesense",
        "-c",
        query,
        namespace=namespace,
    )


def permissions():
    state = get("failoverquorum", PG)["status"]
    assert (
        state["primary"] == status()
        and state["method"] == "ANY"
        and state["standbyNumber"] == 1
    )
    assert len(state["standbyNames"]) == 2
    assert (
        sql(
            "SELECT count(*) FROM pg_stat_replication WHERE state='streaming' AND sync_state='quorum'"
        )
        == "2"
    )
    assert sql("SHOW synchronous_commit") == "on"
    assert sql("SHOW synchronous_standby_names").startswith("ANY 1 (")
    assert (
        sql(
            "SELECT bool_and(ssl) FROM pg_stat_activity JOIN pg_stat_ssl USING(pid) WHERE usename='ns_api'"
        )
        == "t"
    )
    assert (
        sql("""
        SELECT NOT has_database_privilege('ns_api','notesense','CREATE')
          AND NOT has_schema_privilege('ns_api','public','CREATE')
          AND NOT has_column_privilege('ns_api','repository','ready','UPDATE')
          AND NOT has_column_privilege('ns_api','repository','epoch','UPDATE')
          AND NOT has_table_privilege('ns_api','history','UPDATE,DELETE,TRUNCATE')
          AND NOT has_table_privilege('ns_api','reports','UPDATE,DELETE,TRUNCATE')
          AND NOT has_table_privilege('ns_api','audit','UPDATE,DELETE,TRUNCATE')
          AND NOT has_table_privilege('ns_check','items','INSERT,UPDATE,DELETE,TRUNCATE')
          AND NOT has_table_privilege('ns_check','reports','INSERT,UPDATE,DELETE,TRUNCATE')
          AND NOT pg_has_role('ns_api','ns_setup','MEMBER')
          AND NOT pg_has_role('ns_check','ns_setup','MEMBER')
          AND pg_has_role('ns_restore','ns_setup','SET')
          AND NOT pg_has_role('ns_restore','ns_setup','USAGE')
    """)
        == "t"
    )
    dep = get("deployment", "notesense-api")["spec"]
    env = {
        e["name"]: e.get("value")
        for e in dep["template"]["spec"]["containers"][0]["env"]
    }
    capacity = (
        sum(int(env["NOTESENSE_" + p]) for p in ["READERS", "WRITERS", "SESSIONS"]) + 2
    )
    surge = dep["strategy"]["rollingUpdate"]["maxSurge"]
    clients = (2 * dep["replicas"] + surge) * capacity
    cap = int(sql("SELECT rolconnlimit FROM pg_roles WHERE rolname='ns_api'"))
    limit = int(sql("SHOW max_connections"))
    assert clients <= cap <= limit - 30
    print(
        "SQL roles, verified TLS, 2 streaming quorum standbys,",
        capacity,
        "per pod,",
        clients,
        "including drain,",
        limit,
        "server limit",
    )


def network():
    assert get("service", "notesense")["spec"]["sessionAffinity"] == "None"
    assert get("service", "notesense-converter")["spec"]["type"] == "ClusterIP"
    probe = """
        import net from "node:net";
        const flags=await Promise.all(process.argv.slice(1).map(v=>v.split(':')).map(([host,port])=>new Promise((resolve)=>{
          const sock=net.connect({host,port:Number(port)});
          const done=value=>{sock.destroy();resolve(value)};
          sock.on('error',()=>done(false));
          sock.on('connect',()=>done(true));
          sock.setTimeout(3500,()=>done(false));
        })));
        console.log(JSON.stringify(flags));
    """
    targets = [("notesense", 80), ("notesense-converter", 443), (PG + "-rw", 5432)]
    addresses = [
        get("service", name)["spec"]["clusterIP"] + ":" + str(port)
        for name, port in targets
    ]

    def routes(ns, name, container, hosts):
        return json.loads(
            kubectl(
                "exec",
                name,
                "-c",
                container,
                "--",
                "node",
                "--input-type=module",
                "-e",
                probe,
                *hosts,
                namespace=ns,
            )
        )

    assert routes(GATEWAY, "gateway", "gateway", addresses) == [True, False, False]
    apply(
        {
            "apiVersion": "v1",
            "kind": "Pod",
            "metadata": {"name": "outsider"},
            "spec": {
                "automountServiceAccountToken": False,
                "containers": [
                    {
                        "name": "probe",
                        "image": PROBE,
                        "imagePullPolicy": "Never",
                        "command": ["sleep", "180"],
                        "securityContext": CONSTRAINED,
                    }
                ],
            },
        },
        FIXTURE,
    )
    try:
        kubectl(
            "wait",
            "--for=condition=Ready",
            "pod/outsider",
            "--timeout=45s",
            namespace=FIXTURE,
        )
        assert routes(FIXTURE, "outsider", "probe", addresses) == [False, False, False]
    finally:
        kubectl("delete", "pod/outsider", "--wait=false", namespace=FIXTURE)
    assert routes(NS, "deployment/notesense-api", "witness", addresses[1:]) == [
        True,
        True,
    ]
    for pod in get("pods", labels="app=notesense-converter")["items"]:
        name = pod["metadata"]["name"]
        keys = kubectl(
            "exec",
            name,
            "--",
            "sh",
            "-ec",
            "test ! -e /var/run/secrets/kubernetes.io; printenv | cut -d= -f1 | grep NOTESENSE",
        ).splitlines()
        assert set(keys) == {"NOTESENSE_CONVERSION_SLOTS", "NOTESENSE_CONVERTER_SECRET"}
        journal = get("service", "journal", FIXTURE)["spec"]["clusterIP"]
        test = f"exec 3<>/dev/tcp/{journal}/443 && echo reachable"
        try:
            result = kubectl(
                "exec", name, "--", "bash", "-c", test, timeout=4, check=False
            )
        except subprocess.TimeoutExpired:
            result = ""
        assert not result
    print(
        "Only gateway to API and API to database and converter. No converter egress to live storage."
    )


if __name__ == "__main__":
    permissions()
    network()

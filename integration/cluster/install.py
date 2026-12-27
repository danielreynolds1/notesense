# /// script
# dependencies = ["pyyaml==6.0.3"]
# ///
"""Overlay synthetic identity and probe routing on the unmodified release images."""

import base64
import io
import secrets
import sys
import tarfile
from pathlib import Path

from database import status
from lab import (
    FIXTURE,
    NS,
    ROOT,
    apply,
    certificate,
    get,
    key,
    kubectl,
    load,
    secret,
    wait,
    wait_job,
)

GATEWAY = "notesense-ingress"
PROBE = "notesense-probe:test"
CONSTRAINED = {
    "allowPrivilegeEscalation": False,
    "runAsNonRoot": True,
    "runAsUser": 1000,
    "readOnlyRootFilesystem": True,
    "capabilities": {"drop": ["ALL"]},
}


def gateway(namespace=NS):
    ingress = namespace + "-ingress"
    apply({"apiVersion": "v1", "kind": "Namespace", "metadata": {"name": ingress}})
    archive = io.BytesIO()
    with tarfile.open(fileobj=archive, mode="w:gz") as tgz:
        for source in ["cluster/gateway.mjs", "directory.mjs"]:
            tgz.add(ROOT / "integration" / source, arcname=Path(source).name)
        tgz.add(
            (ROOT / "integration/node_modules/jose").resolve(),
            arcname="node_modules/jose",
        )
    apply(
        {
            "apiVersion": "v1",
            "kind": "ConfigMap",
            "metadata": {"name": "synthetic-issuer"},
            "binaryData": {"probe.tgz": base64.b64encode(archive.getvalue()).decode()},
        },
        ingress,
    )
    cert, private = certificate(
        "test-issuer", ["login.microsoftonline.com", "graph.microsoft.com"]
    )
    secret(
        "directory-tls",
        {"tls.crt": cert, "tls.key": private},
        ingress,
        kind="kubernetes.io/tls",
    )
    secret("gateway", {"DRILL_KEY": key("drill")}, ingress)
    selector = {"app": "notesense-gateway"}
    apply(
        [
            {
                "apiVersion": "v1",
                "kind": "Service",
                "metadata": {"name": "issuer"},
                "spec": {
                    "selector": selector,
                    "ports": [{"name": "https", "port": 443, "targetPort": 8443}],
                },
            },
            {
                "apiVersion": "v1",
                "kind": "Pod",
                "metadata": {"name": "gateway", "labels": selector},
                "spec": {
                    "automountServiceAccountToken": False,
                    "containers": [
                        {
                            "name": "gateway",
                            "image": PROBE,
                            "imagePullPolicy": "Never",
                            "securityContext": CONSTRAINED,
                            "command": [
                                "sh",
                                "-ec",
                                "cd /tmp && tar xzf /fixture/probe.tgz && exec node gateway.mjs",
                            ],
                            "env": [
                                {
                                    "name": "DRILL_SERVICE",
                                    "value": "notesense." + namespace + ".svc",
                                }
                            ],
                            "envFrom": [{"secretRef": {"name": "gateway"}}],
                            "readinessProbe": {
                                "tcpSocket": {"port": 8443},
                                "periodSeconds": 2,
                            },
                            "volumeMounts": [
                                {"mountPath": "/tls", "name": "tls", "readOnly": True},
                                {"mountPath": "/tmp", "name": "temp"},
                                {
                                    "mountPath": "/fixture",
                                    "name": "fixture",
                                    "readOnly": True,
                                },
                            ],
                        }
                    ],
                    "volumes": [
                        {"name": "tls", "secret": {"secretName": "directory-tls"}},
                        {"name": "temp", "emptyDir": {}},
                        {"name": "fixture", "configMap": {"name": "synthetic-issuer"}},
                    ],
                },
            },
        ],
        ingress,
    )
    kubectl(
        "wait",
        "--for=condition=Ready",
        "pod/gateway",
        "--timeout=90s",
        namespace=ingress,
    )


def trust(pod):
    main = pod["containers"][0]
    main["env"].append({"name": "SSL_CERT_FILE", "value": "/run/test/ca.crt"})
    main["volumeMounts"].append(
        {"mountPath": "/run/test", "name": "trust", "readOnly": True}
    )
    pod["volumes"].append({"name": "trust", "secret": {"secretName": "test-trust"}})


def policy(namespace=NS):
    converter, api, clients = load("network")
    ingress = namespace + "-ingress"
    api["spec"]["ingress"][0]["from"][0]["namespaceSelector"]["matchLabels"][
        "kubernetes.io/metadata.name"
    ] = ingress
    # The probe binds only this test port. The actual Kestrel listener stays
    # behind the same Service and the converter has its unmodified policy.
    api["spec"]["ingress"][0]["ports"].append({"port": 8081, "protocol": "TCP"})
    # No Internet egress from the test API or maintenance jobs.
    clients["spec"]["egress"][-1] = {
        "to": [
            {
                "namespaceSelector": {
                    "matchLabels": {"kubernetes.io/metadata.name": FIXTURE}
                },
                "podSelector": {"matchLabels": {"app": "journal"}},
            },
            {
                "namespaceSelector": {
                    "matchLabels": {"kubernetes.io/metadata.name": ingress}
                },
                "podSelector": {"matchLabels": {"app": "notesense-gateway"}},
            },
        ],
        "ports": [{"port": p, "protocol": "TCP"} for p in [9000, 8443]],
    }
    apply([api, converter, clients], namespace)


def job_manifest(command, name):
    (job,) = load("setup")
    job["metadata"]["name"] = name
    job["spec"]["backoffLimit"] = 0
    job["spec"]["activeDeadlineSeconds"] = 1800
    pod = job["spec"]["template"]["spec"]
    trust(pod)
    pod["containers"][0]["args"] = [command]
    return job


def setup():
    wait(status, "three database instances", timeout=480, delay=5)
    name = "setup-" + secrets.token_hex(3)
    apply(job_manifest("setup", name))
    result = wait_job(name, timeout=180)
    print("Verified setup at position", result["position"], flush=True)


def workloads(namespace=NS):
    service, api, budget, *converter = load("workloads")
    service["spec"]["ports"][0]["targetPort"] = "witness"
    pod = api["spec"]["template"]["spec"]
    trust(pod)
    pod["hostAliases"] = [
        {
            "ip": get("service", "issuer", namespace + "-ingress")["spec"]["clusterIP"],
            "hostnames": ["login.microsoftonline.com", "graph.microsoft.com"],
        }
    ]
    pod["volumes"].append({"name": "witness", "configMap": {"name": "probe-witness"}})
    pod["containers"].append(
        {
            "name": "witness",
            "lifecycle": {"preStop": {"sleep": {"seconds": 5}}},
            "image": PROBE,
            "imagePullPolicy": "Never",
            "securityContext": CONSTRAINED,
            "command": ["node", "/probe/witness.mjs"],
            "ports": [{"name": "witness", "containerPort": 8081}],
            "readinessProbe": {"tcpSocket": {"port": 8081}, "periodSeconds": 2},
            "volumeMounts": [
                {"name": "witness", "mountPath": "/probe", "readOnly": True}
            ],
        }
    )
    return [service, api, budget, *converter]


def deploy():
    apply(
        {
            "apiVersion": "v1",
            "kind": "ConfigMap",
            "metadata": {"name": "probe-witness"},
            "data": {
                "witness.mjs": Path(__file__).with_name("witness.mjs").read_text()
            },
        }
    )
    apply(workloads())
    for name in ["converter", "api"]:
        print(
            kubectl("rollout", "status", "deploy/notesense-" + name, "--timeout=140s")
        )


if __name__ == "__main__":
    for stage in sys.argv[1:] or ["gateway", "policy", "setup", "deploy"]:
        {"gateway": gateway, "policy": policy, "setup": setup, "deploy": deploy}[
            stage
        ]()

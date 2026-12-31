# /// script
# dependencies = ["boto3==1.45.8", "pyyaml==6.0.3"]
# ///
"""Test-only S3 endpoints and secrets. Everything lives in a throwaway k3d cluster."""

import base64

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
from lab import (
    DIR,
    FIXTURE,
    NS,
    TENANT,
    apply,
    certificate,
    forward,
    get,
    key,
    kubectl,
    secret,
)

RUSTFS = "rustfs/rustfs:1.1.0@sha256:2b7ab5b97481d4670de29826b09999ec809ad94e1825cec39642023477742620"


def storage(name):
    domain = f"{name}.{FIXTURE}.svc"
    cert, private = certificate(name, [domain, domain + ".cluster.local"])
    secret(name + "-tls", {"rustfs_cert.pem": cert, "rustfs_key.pem": private}, FIXTURE)
    secret(
        name,
        {
            "RUSTFS_ACCESS_KEY": key(name + "access", 10),
            "RUSTFS_SECRET_KEY": key(name + "secret"),
        },
        FIXTURE,
    )
    selector = {"app": name}
    apply(
        [
            {
                "apiVersion": "v1",
                "kind": "Service",
                "metadata": {"name": name},
                "spec": {
                    "selector": selector,
                    "ports": [{"name": "https", "port": 443, "targetPort": 9000}],
                },
            },
            {
                "apiVersion": "v1",
                "kind": "Pod",
                "metadata": {"name": name, "labels": selector},
                "spec": {
                    "automountServiceAccountToken": False,
                    "securityContext": {"fsGroup": 10001},
                    "containers": [
                        {
                            "name": "s3",
                            "image": RUSTFS,
                            "envFrom": [{"secretRef": {"name": name}}],
                            "env": [
                                {"name": "RUSTFS_CONSOLE_ENABLE", "value": "false"},
                                {"name": "RUSTFS_TLS_PATH", "value": "/tls"},
                            ],
                            "readinessProbe": {
                                "tcpSocket": {"port": 9000},
                                "periodSeconds": 2,
                            },
                            "volumeMounts": [
                                {"mountPath": "/tls", "name": "tls", "readOnly": True},
                                {"mountPath": "/data", "name": "data"},
                            ],
                        }
                    ],
                    "volumes": [
                        {"name": "tls", "secret": {"secretName": name + "-tls"}},
                        {"name": "data", "emptyDir": {}},
                    ],
                },
            },
        ],
        FIXTURE,
    )


def store(name, port, user=None):
    cred = user or name
    return boto3.client(
        "s3",
        endpoint_url=f"https://127.0.0.1:{port}",
        region_name="us-east-1",
        aws_access_key_id=key(cred + "access", 10),
        aws_secret_access_key=key(cred + "secret"),
        verify=str(DIR / "lab-root.crt"),
        config=Config(s3={"addressing_style": "path"}, retries={"max_attempts": 1}),
    )


def initialise_storage(name, bucket):
    kubectl(
        "wait",
        "--for=condition=Ready",
        "pod/" + name,
        "--timeout=180s",
        namespace=FIXTURE,
    )
    with forward("svc/" + name, 443, FIXTURE) as port:
        client = store(name, port)
        if not any(b["Name"] == bucket for b in client.list_buckets()["Buckets"]):
            client.create_bucket(Bucket=bucket)
        if name == "journal":
            client.put_bucket_versioning(
                Bucket=bucket, VersioningConfiguration={"Status": "Enabled"}
            )
            assert client.get_bucket_versioning(Bucket=bucket)["Status"] == "Enabled"
        forbidden = store(name, port, "journal" if name == "archive" else "archive")
        try:
            forbidden.list_objects_v2(Bucket=bucket)
        except ClientError as e:
            assert e.response["ResponseMetadata"]["HTTPStatusCode"] == 403
        else:
            raise AssertionError("Cross-store access")
        print(name, "TLS and cross-store isolation verified")


def provision():
    for ns in [NS, FIXTURE]:
        apply({"apiVersion": "v1", "kind": "Namespace", "metadata": {"name": ns}})
    root, _ = certificate("lab-root")
    for name in ["journal", "archive"]:
        storage(name)
    secret("archive-ca", {"ca.crt": root})
    secret(
        "archive-writer",
        {
            "access": key("archiveaccess", 10),
            "secret": key("archivesecret"),
            "region": "us-east-1",
        },
    )
    for role in ["setup", "api", "check", "restore", "monitor"]:
        secret(
            "db-" + role,
            {"username": "ns_" + role, "password": key("db-" + role)},
            kind="kubernetes.io/basic-auth",
        )
    secret(
        "installation",
        {
            "NOTESENSE_TENANT": TENANT,
            "NOTESENSE_LINEAGE": key("lineage", 0),
            "NOTESENSE_EPOCH": key("epoch", 0),
        },
    )
    secret(
        "journal",
        {
            "NOTESENSE_JOURNAL_ENDPOINT": "https://journal.ns-fixtures.svc",
            "NOTESENSE_JOURNAL_BUCKET": "test-journal",
            "NOTESENSE_JOURNAL_PREFIX": key("prefix", 0),
            "NOTESENSE_JOURNAL_ACCESS": key("journalaccess", 10),
            "NOTESENSE_JOURNAL_SECRET": key("journalsecret"),
        },
    )
    # Synthetic credentials are scoped to the separate journal endpoint.
    # Production assigns each of these Secret names a distinct IAM policy.
    journal = get("secret", "journal")["data"]
    for name in ["setup-journal", "monitor-journal", "recovery-journal"]:
        secret(name, {k: base64.b64decode(v).decode() for k, v in journal.items()})
    secret("test-trust", {"ca.crt": root})
    secret("converter-secret", {"token": key("converter-token")})
    cert, private = certificate(
        "converter", ["notesense-converter", "notesense-converter.notesense.svc"]
    )
    secret("converter-ca", {"ca.crt": root})
    secret(
        "converter-tls", {"tls.crt": cert, "tls.key": private}, kind="kubernetes.io/tls"
    )
    for name in ["protection", "preview", "activation"]:
        cert, private = certificate(name, [name + ".test"])
        secret(name, {"protection.pem": private + cert})
    secret(
        "entra",
        {
            "NOTESENSE_CLIENT_ID": "55555555-5555-4555-8555-555555555555",
            "NOTESENSE_AUDIENCE": "44444444-4444-4444-8444-444444444444",
            "NOTESENSE_CLIENT_SECRET": "integration-secret",
            "NOTESENSE_ORIGIN": "https://notesense.test",
        },
    )
    initialise_storage("archive", "notesense-physical")
    initialise_storage("journal", "test-journal")


if __name__ == "__main__":
    provision()

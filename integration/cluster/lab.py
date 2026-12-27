"""Helpers for an explicitly named disposable k3d cluster. No default context."""

import base64
import contextlib
import json
import os
import re
import secrets
import subprocess
import time
import uuid
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
DIR = Path(os.environ["NS_LAB"]).resolve()
NS = "notesense"
RESTORED = "notesense-rehearsal"
FIXTURE = "ns-fixtures"
PG = "notesense-pg"
CLUSTER = os.environ["K3D_CLUSTER"]
if not __debug__:
    raise RuntimeError("The drill requires enabled assertions")
TENANT = "22222222-2222-4222-8222-222222222222"
assert re.fullmatch("ns-[a-z0-9-]+", CLUSTER)
assert Path(os.environ["KUBECONFIG"]).resolve() == DIR / "config"
os.umask(0o077)


def run(*args, data=None, check=True, env=None, timeout=300):
    result = subprocess.run(
        args,
        input=data,
        check=False,
        capture_output=True,
        text=True,
        cwd=ROOT,
        env=env,
        timeout=timeout,
    )
    if check and result.returncode:
        # Do not print submitted manifests or Secret contents on failure.
        raise RuntimeError(
            f"{args[0]} {args[1]} failed (exit {result.returncode})\n{result.stderr[:900]}"
        )
    return result.stdout.strip()


if run("kubectl", "config", "current-context") != "k3d-" + CLUSTER:
    raise RuntimeError("Expected a disposable k3d test context")
if not run(
    "kubectl",
    "config",
    "view",
    "--minify",
    "-o",
    "jsonpath={.clusters[0].cluster.server}",
).startswith("https://127.0.0.1:"):
    raise RuntimeError("Not a loopback cluster")


def kubectl(*args, namespace=NS, **kwargs):
    return run("kubectl", "--context=k3d-" + CLUSTER, "-n", namespace, *args, **kwargs)


def get(kind, name="", namespace=NS, labels=None):
    args = ["get", kind, "-o", "json"]
    if name:
        args.append(name)
    if labels:
        args.extend(["-l", labels])
    return json.loads(kubectl(*args, namespace=namespace))


def apply(obj, namespace=NS, dry=False):
    if isinstance(obj, list):
        obj = {"apiVersion": "v1", "kind": "List", "items": obj}
    args = ["apply", "--server-side", "-f", "-"]
    if dry:
        args.append("--dry-run=server")
    print(kubectl(*args, data=json.dumps(obj), namespace=namespace), flush=True)


def load(filename):
    return list(
        yaml.safe_load_all((ROOT / "deploy" / (filename + ".yaml")).read_text())
    )


def wait(fn, description, timeout=240, delay=2):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        result = fn()
        if result:
            return result
        time.sleep(delay)
    raise RuntimeError("Timed out waiting for " + description)


def key(name, length=24):
    path = DIR / (name + ".value")
    if not path.exists():
        path.write_text(secrets.token_hex(length) if length else str(uuid.uuid4()))
    return path.read_text().strip()


def secret(name, values, namespace=NS, kind="Opaque"):
    data = {k: base64.b64encode(v.encode()).decode() for k, v in values.items()}
    apply(
        {
            "apiVersion": "v1",
            "kind": "Secret",
            "metadata": {"name": name, "labels": {"cnpg.io/reload": "true"}},
            "type": kind,
            "data": data,
        },
        namespace,
    )


def certificate(name, hosts=()):
    cert = DIR / (name + ".crt")
    private = DIR / (name + ".key")
    if not cert.exists():
        config = DIR / (name + ".cnf")
        config.write_text(
            "[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=ext\n"
            f"[dn]\nCN={name}\n[ext]\n"
            + (
                "basicConstraints=critical,CA:FALSE\nextendedKeyUsage=serverAuth\n"
                "subjectAltName=IP:127.0.0.1,DNS:localhost,"
                + ",".join("DNS:" + h for h in hosts)
                if hosts
                else "basicConstraints=critical,CA:TRUE\nkeyUsage=keyCertSign,cRLSign"
            )
        )
        common = [
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-keyout",
            private,
            "-config",
            config,
        ]
        if hosts:
            csr = DIR / (name + ".csr")
            run("openssl", "req", "-new", *common, "-out", csr)
            run(
                "openssl",
                "x509",
                "-req",
                "-in",
                csr,
                "-CA",
                DIR / "lab-root.crt",
                "-CAkey",
                DIR / "lab-root.key",
                "-set_serial",
                str(secrets.randbits(96)),
                "-days",
                "3",
                "-extfile",
                config,
                "-extensions",
                "ext",
                "-out",
                cert,
            )
        else:
            run("openssl", "req", "-x509", *common, "-days", "3", "-out", cert)
    return cert.read_text(), private.read_text()


@contextlib.contextmanager
def forward(resource, port, namespace=NS, local=""):
    proc = subprocess.Popen(
        [
            "kubectl",
            "--context=k3d-" + CLUSTER,
            "-n",
            namespace,
            "port-forward",
            "--address=127.0.0.1",
            resource,
            f"{local}:{port}",
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    try:
        line = proc.stdout.readline()
        match = re.match(r"Forwarding from 127\.0\.0\.1:(\d+) ->", line)
        if not match:
            raise RuntimeError("Port forward failed: " + line[:180])
        # Drain the notification for each new connection.
        from threading import Thread

        Thread(target=lambda: proc.stdout.read(), daemon=True).start()
        yield int(match[1])
    finally:
        proc.terminate()
        proc.wait(timeout=10)
        proc.stdout.close()


def wait_job(name, namespace=NS, timeout=900, success=True):
    def finished():
        job = get("job", name, namespace)
        return next(
            (
                c["type"]
                for c in job.get("status", {}).get("conditions", [])
                if c["type"] in ("Complete", "Failed") and c["status"] == "True"
            ),
            None,
        )

    result = wait(finished, name, timeout)
    log = kubectl("logs", "job/" + name, namespace=namespace)
    if (result == "Complete") != success:
        raise RuntimeError(name + " " + result + " " + log[-350:])
    return json.loads(log.splitlines()[-1]) if success else log

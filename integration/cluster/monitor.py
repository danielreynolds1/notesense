# /// script
# dependencies = ["pyyaml==6.0.3"]
# ///
import os
import secrets
import subprocess

from install import trust
from lab import NS, ROOT, apply, get, load, run, wait, wait_job
from verify import sql


def monitor():
    (schedule,) = load("monitor")
    template = schedule["spec"]["jobTemplate"]["spec"]
    pod = template["template"]["spec"]
    trust(pod)
    apply(schedule)
    name = "missing-checkpoint-" + secrets.token_hex(3)
    pod["containers"][0]["env"].append(
        {"name": "NOTESENSE_JOURNAL_PREFIX", "value": "missing-" + secrets.token_hex(8)}
    )
    apply(
        {
            "apiVersion": "batch/v1",
            "kind": "Job",
            "metadata": {"name": name},
            "spec": template,
        }
    )
    result = wait_job(name, success=False)
    assert result.strip() == "unavailable", "unexpected output from failed checkpoint"
    archive = get("objectstore", "notesense-archive")
    assert archive["spec"]["retentionPolicy"] == "30d"
    before = sql("SELECT archived_count FROM pg_stat_archiver")
    sql("SELECT pg_switch_wal()")
    wait(
        lambda: int(sql("SELECT archived_count FROM pg_stat_archiver")) > int(before),
        "archived WAL segment",
        timeout=120,
    )
    print(
        "Missing checkpoint failed closed. Archiving progressed. Retention is 30 days.",
        flush=True,
    )
    wait(
        lambda: (
            get("cronjob", "notesense-monitor")
            .get("status", {})
            .get("lastSuccessfulTime")
        ),
        "first successful monitor",
        timeout=210,
        delay=5,
    )
    print(run("deploy/check-health.sh", NS))
    late = subprocess.run(
        ["deploy/check-health.sh", NS],
        cwd=ROOT,
        env=dict(os.environ, BACKUP_MAX_AGE_SECONDS="1"),
        check=False,
        capture_output=True,
        text=True,
    )
    assert (
        late.returncode == 1
        and late.stderr.strip() == "Physical backup missing or late"
    )
    print("Backup lag alert verified")


if __name__ == "__main__":
    monitor()

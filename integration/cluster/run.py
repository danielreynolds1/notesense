# /// script
# dependencies = ["pyyaml==6.0.3"]
# ///
"""Run a test client over the gateway's loopback control port."""

import base64
import os
import re
import subprocess
import sys

from lab import NS, RESTORED, ROOT, forward, get, key

target = RESTORED if "--restored" in sys.argv else NS
with forward("pod/gateway", 8080, target + "-ingress") as port:
    env = dict(
        os.environ,
        DRILL_NAMESPACE=target,
        DRILL_URL=f"http://127.0.0.1:{port}",
        DRILL_KEY=key("drill"),
        NOTESENSE_EPOCH=base64.b64decode(
            get("secret", "installation", target)["data"]["NOTESENSE_EPOCH"]
        ).decode(),
    )
    name = sys.argv[1]
    assert re.fullmatch("[a-z-]+", name)
    subprocess.run(
        ["node", f"integration/cluster/{name}.mjs", *sys.argv[2:]],
        cwd=ROOT,
        env=env,
        check=True,
        timeout=1800,
    )

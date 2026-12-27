# /// script
# dependencies = ["pyyaml==6.0.3"]
# ///
"""Run a test client over the gateway's loopback control port."""

import sys
from install import GATEWAY
from lab import *

with forward("pod/gateway", 8080, GATEWAY) as port:
    env = dict(
        os.environ,
        DRILL_URL=f"http://127.0.0.1:{port}",
        DRILL_KEY=key("drill"),
        NOTESENSE_EPOCH=key("epoch", 0),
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

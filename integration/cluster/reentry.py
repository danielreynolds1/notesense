# /// script
# dependencies = ["pyyaml==6.0.3"]
# ///
"""Re-run the normal setup image on a populated installation."""

from install import setup
from verify import sql


def snapshot():
    return sql("""
        SELECT epoch,lineage,position,confirmed,tip,
          (SELECT count(*) FROM pages),
          (SELECT count(*) FROM reports),
          (SELECT count(*) FROM items),
          (SELECT count(*) FROM fragments),
          (SELECT count(*) FROM receipts),
          (SELECT count(*) FROM audit),
          (SELECT count(*) FROM login.keys)
        FROM repository WHERE ready AND position=confirmed
    """)


before = snapshot()
assert before
fields = before.split("|")
assert int(fields[2]) > 0 and all(int(value) > 0 for value in fields[5:])
setup()
assert snapshot() == before
print(
    "Re-entry kept the same epoch, journal, credentials, reports, notes and search rows."
)

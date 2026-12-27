# Publish an engineering analysis

Use the [management API](management.openapi.yaml) on the HTTPS editor origin. The engineering pipeline needs `Reports.Publish`. A separate grant administrator needs `Grants.Manage`. Follow [Entra configuration](identity.md) to obtain application tokens. Never send reader cookies. Neither application role permits access to annotations.

## Worked example

Run the following blocks from the repository root in a private Bash session with `curl`, `jq` and a fresh working directory `WORK` outside the web root. Disable shell tracing. Set `ORIGIN` to the editor origin without a trailing slash. Put one complete `Authorization: Bearer …` header each in restricted files named by `PUBLISH_HEADER` and `GRANT_HEADER`. The separate steps can run in different jobs with only their own credential. Set `DYNAMICS` and `TEST_GROUP` to group object IDs in the configured tenant. All identifiers and keys below are for a fresh demonstration. Generate and persist unique operation keys per real submission.

### Send the initial report

Generate the example HTML once with `node web/tests/fixtures/bearing.mjs "$WORK/bearing.html"`. This fixture step simulates a generator. A real pipeline supplies its own self-contained UTF-8 HTML or Markdown file with embedded PNG or JPEG images. The [native converter](conversion.md) rejects unsafe or incomplete documents. A successful upload publishes immediately. Use a stable page ID across filename and title changes.

```bash
set -eu
umask 077
analysis="$ORIGIN/api/v2/management/analyses/VIB-17"
report="$analysis/pages/bearing/report"
api() { curl --silent --show-error --fail-with-body --header "@$1" "${@:2}"; }
api "$PUBLISH_HEADER" "$analysis/context" > "$WORK/initial.json"
epoch=$(jq -er .epoch "$WORK/initial.json")
jq -e '.grantVersion == "absent"' "$WORK/initial.json" >/dev/null
api "$PUBLISH_HEADER" -X PUT "$report" \
  -H "Repository-Epoch: $epoch" -H 'Idempotency-Key: bearing-first-01' \
  -H 'Grant-Version: absent' -H 'If-None-Match: *' \
  --form-string 'title=Bearing vibration' \
  -F "file=@$WORK/bearing.html;type=text/html" > "$WORK/first.json"
jq -e '.ordinal == 1 and .page == "bearing"' "$WORK/first.json"
```

The new analysis starts with zero grants. A second page in the same analysis uses the latest `grantVersion` from context and `If-None-Match: *`. It inherits the current audience. Byte limits are 16 MiB per file and 17 MiB for the whole multipart envelope.

### Replace the grant set

Fetch the version as the grant application and send the complete group set. An empty list withdraws all access. The quotes around the version are part of the strong ETag.

```bash
api "$GRANT_HEADER" "$analysis/context" > "$WORK/access.json"
grant_epoch=$(jq -er .epoch "$WORK/access.json")
version=$(jq -er .grantVersion "$WORK/access.json")
jq -n --arg d "$DYNAMICS" --arg t "$TEST_GROUP" '{groups:[$d,$t]}' > "$WORK/groups.json"
api "$GRANT_HEADER" -X PUT "$analysis/grants" \
  -H "Repository-Epoch: $grant_epoch" -H 'Idempotency-Key: bearing-groups-01' \
  -H "If-Match: \"$version\"" -H 'Content-Type: application/json' \
  --data-binary "@$WORK/groups.json" > "$WORK/granted.json"
jq -er .grantVersion "$WORK/granted.json"
```

### Correct the graph

Fetch the current report and audience version. Use the quoted report revision for `If-Match`, and the unquoted audience version for `Grant-Version`. A note edit does not change either. The correction retains `vibration-trace` and all earlier display resources.

```bash
api "$PUBLISH_HEADER" "$analysis/context" > "$WORK/current.json"
api "$PUBLISH_HEADER" "$report" > "$WORK/report.json"
epoch=$(jq -er .epoch "$WORK/current.json")
grants=$(jq -er .grantVersion "$WORK/current.json")
revision=$(jq -er .revision "$WORK/report.json")
api "$PUBLISH_HEADER" -X PUT "$report" \
  -H "Repository-Epoch: $epoch" -H 'Idempotency-Key: bearing-correction-01' \
  -H "Grant-Version: $grants" -H "If-Match: \"$revision\"" \
  --form-string 'title=Bearing vibration, corrected' \
  -F 'file=@web/tests/fixtures/bearing-vibration.md;type=text/markdown' > "$WORK/corrected.json"
jq -e '.ordinal == 2' "$WORK/corrected.json"
api "$PUBLISH_HEADER" "$analysis/pages/bearing/revisions" | jq -e '[.rows[].ordinal] == [2,1]'
api "$GRANT_HEADER" "$analysis/audit" | jq -e '[.rows[].operation] == ["correct","grants","publish"]'
```

On a lost response or 503, repeat just the PUT with the same caller, saved inputs, original preconditions and operation key. Use a new valid token if needed. A new multipart boundary is safe. Check the JSON `code` and optional `field` on failure. For 412 review the current revision and audience before submitting a new operation. For 409 reconcile the previous key or restored installation first. Never automatically rebase stale or uncertain requests onto a new epoch. Audit and revision history return at most 50 rows, newest first. Pass the returned `before` value as a query parameter until it is null.

## Rehearse without a tenant

After a Debug build and installing the [test harness](README.md#disposable-integration-tests), run `uv run integration/validate-openapi.py` and `node integration/with-journal.mjs integration/with-postgres.mjs --test integration/publication.test.mjs`. The tests run these commands with synthetic Entra applications on loopback, exercise interruptions and inspect the resulting receipts.

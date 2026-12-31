# Deploy the NoteSense service

**Production approval is withheld** until the representative tenant passes the [release checks](../backend/identity.md#production-acceptance). This guide provisions a fresh shared installation. Preserve the editor's HTTPS origin and its browser storage. Leave the old shared database, pending requests and login state behind. A previously deployed .NET installation with matching identity uses the re-entry procedure below.

For a self-contained trial follow the [disposable rehearsal](../integration/cluster/README.md). It installs the same operators and workloads with a synthetic directory, test routing, separate test stores and smaller PostgreSQL volumes. Never apply the test overlay to a shared cluster.

## Prerequisites

- Use a supported Kubernetes cluster with at least three schedulable nodes, distinct failure domains, DNS, a default durable encrypted RWO storage class, time synchronisation and an enforcing NetworkPolicy implementation. The reference test uses K3s 1.37.4. Check [CloudNativePG](https://cloudnative-pg.io/docs/current/) version compatibility before changing Kubernetes. Required anti-affinity spreads PostgreSQL across hosts. Place hosts in separate zones or change the topology key and verify volume placement if zone loss must be tolerated.
- Use the pinned [PostgreSQL 19.0 image](database/postgres.yaml) and three 64 GiB volumes as starting values. Provision for retained reports, annotations, the text projection, WAL, temporary sorts and simultaneous old and new indexes during rebuild. Rehearsing recovery needs another three volumes. Check actual data size and the WAL growth rate before selecting a class or changing capacity.
- Use independent encrypted storage for the [physical backup and the ordered journal](../backend/recovery.md#keep-two-independent-histories). The first needs a dedicated bucket and unique archive prefix, Barman credentials and a trusted endpoint CA. The second needs an initially empty prefix on a strongly consistent, versioned S3 endpoint with conditional writes. Restrict deletion and retention changes to separate custodians. Keep protected checkpoint history outside the database. Test recovery and bucket policy enforcement with these credentials before opening traffic.
- Provide a controlled HTTPS gateway for the original editor origin and keep public traffic disabled during installation. Preserve paths, methods, multipart content, conditional headers, cookies and Origin. Disable caching, redirects to other hosts, automatic retries, URI logging and body or header logging for `/api`. Allow an envelope of 17 MiB, including one source of at most 16 MiB. Keep the upstream timeout above the 30 second conversion limit and allow time for journal confirmation. An uncertain writer retries with its original key and exact input.
- Protect the gateway-to-Service network with the platform's encrypted transport. Only the gateway needs access to `notesense:80`. Keep the converter, database, probes and maintenance private. Review [network.yaml](network.yaml) against DNS, gateway labels and the actual CNI. Replace the public HTTPS rule with enforced egress to the journal, `login.microsoftonline.com` and `graph.microsoft.com` through the site's firewall or FQDN-aware policy. Kubernetes allow rules are additive. Permit archive traffic from the database pods separately. The converter must have **no egress**.
- Restrict namespace updates, pod creation, exec, port forwarding, secret reads, logs and role changes. Anyone able to create a pod with the allowed labels or mount a recovery Secret can bypass those boundaries. Use encrypted Secrets backed by the site's secret manager. Keep production values out of Git, manifests in the build context, process arguments and CI logs. Never set development flags or test identity overrides.

## Install the operator set

Run from the repository root with an explicitly selected kubeconfig, `kubectl`, `curl`, OpenSSL and jq. Set `CONTEXT` to the intended context, `NS` to a new namespace and `SITE` to a private working directory. Confirm the context against the cluster inventory. Use a dedicated operator administrator for this step. On a fresh cluster the following command installs cert-manager 1.22.0, CloudNativePG 1.31.0 and [Barman Cloud plugin](https://cloudnative-pg.io/plugin-barman-cloud/docs/usage/) 0.16.0 after validating SHA-256 digests.

```sh
deploy/install-operators.sh "$CONTEXT"
kubectl --context="$CONTEXT" create namespace "$NS"
```

If the platform already supplies operators, verify their versions, healthy webhooks, certificates and CRDs with the platform owner. Do not run a second installer. Use `kubectl --context="$CONTEXT" -n "$NS"` for all site operations. The database policy assumes operator namespace `cnpg-system`.

Build the editor and runtime images in CI using the locked versions. [Image checks](../integration/images.sh) inspect the runtime layers, convert a fixture with networking disabled and check the native test suite. Record and sign the published digests. The runtime requires neither Node nor a browser.

```sh
pnpm --dir web install --frozen-lockfile
pnpm --dir web run build
integration/images.sh
docker run --rm --network none notesense-maintenance:migration identity
```

Generate the last pair of identifiers only once per installation. Save them in the protected installation record. Keep these identifiers unchanged through re-entry, pod replacement and ordinary promotion.

## Prepare the Secrets

Names are in the application namespace. Supply **only** the listed keys to each workload. For keys below beginning with an uppercase letter, prefix the name with `NOTESENSE_`. Keep lowercase keys as written.

| Secret | Contents and authority |
| --- | --- |
| `installation` | `TENANT`, `LINEAGE` and `EPOCH` UUIDs. Obtain the tenant from the single Entra directory. |
| `entra` | `ORIGIN` without a trailing slash, `CLIENT_ID`, `CLIENT_SECRET`, `AUDIENCE`. Follow the [reader and application registrations](../backend/identity.md), including the exact callback path and application roles. |
| `protection` | `protection.pem` containing the matching RSA private key and certificate for ASP.NET Data Protection. Mount the same pair on both replicas. Store outside both histories. |
| `converter-tls`, `converter-ca`, `converter-secret` | TLS Secret with `tls.crt` and `tls.key` for DNS SAN `notesense-converter`, CA bundle `ca.crt`, and a separate high-entropy `token` of at least 32 characters shared only by API and converter. |
| `db-setup`, `db-api`, `db-check`, `db-restore`, `db-monitor` | Separate `kubernetes.io/basic-auth` Secrets with `username` set to `ns_setup`, `ns_api`, `ns_check`, `ns_restore` and `ns_monitor` respectively, and independent random `password` values. Label each `cnpg.io/reload=true`. CloudNativePG manages the logins and supplies `notesense-pg-ca`. |
| `archive-writer`, `archive-ca` | `access`, `secret`, `region` for Barman and `ca.crt` for its HTTPS origin. Scope read, write and retention to this physical archive. Use separate read-only `archive-reader` credentials during recovery. |
| `setup-journal` | Journal settings below. Provision the head conditionally and allow reconciliation of pending entries during re-entry. Keep this credential off the API. |
| `journal` | Runtime journal. Read versioning, head, blobs and entries. Allow create-only blobs and entries and conditional replacement of an existing head. |
| `monitor-journal` | Read-only checks of versioning, head and history. No database write access for the monitor. |
| `recovery-journal` | Read the trusted history for isolated recovery. Grant conditional head updates only to the controlled fencing and activation jobs. Use a separate read-only credential for the verifier API. |

The journal settings are `JOURNAL_ENDPOINT` (HTTPS origin), `JOURNAL_REGION`, `JOURNAL_BUCKET`, `JOURNAL_PREFIX` (one identifier), `JOURNAL_ACCESS` and `JOURNAL_SECRET`. The endpoint must distinguish absent keys from access denied. Provide prefix-limited listing if the store requires it for 404 responses. Use a trusted CA chain on the .NET images. A configured workload identity can replace the access and secret pair if the platform supplies the necessary projected identity and egress. Automatic service account token mounting is disabled. The manifest set does not provision cloud IAM.

## Install and verify

Prepare site copies with the workload and maintenance image digests from the registry, the real archive endpoint and unique destination, storage class, gateway selectors and egress controls. Replace **every** `:migration` tag and `.example.invalid` address. Retain the supplied Secret references. No Secret values belong in this directory.

```sh
mkdir -p "$SITE"
kubectl kustomize deploy/database > "$SITE/database.yaml"
cp deploy/network.yaml deploy/setup.yaml deploy/workloads.yaml deploy/monitor.yaml "$SITE/"
# Apply the site-specific substitutions and review the resulting files before proceeding.
```

The following commands assume a POSIX shell with `set -eu`. Under GitOps use the same order and readiness gates. Store the installation checkpoint in a restricted record.

```sh
set -eu
site_kubectl() { kubectl --context="$CONTEXT" -n "$NS" "$@"; }
if grep -Eq 'example\.invalid|:migration|REPLACE_' "$SITE"/*.yaml; then
  echo "Unconfigured site manifests" >&2
  exit 1
fi
for resource in network database setup workloads monitor; do
  site_kubectl apply --server-side --dry-run=server -f "$SITE/$resource.yaml"
done
site_kubectl apply --server-side -f "$SITE/network.yaml"
site_kubectl apply --server-side -f "$SITE/database.yaml"
site_kubectl wait --for=condition=Ready cluster/notesense-pg --timeout=15m
site_kubectl get cluster notesense-pg -o json | jq -e '.status.readyInstances == 3'
site_kubectl get failoverquorum notesense-pg -o json |
  jq -e '.status | .method=="ANY" and .standbyNumber==1 and (.standbyNames|length)==2'
site_kubectl apply --server-side -f "$SITE/setup.yaml"
site_kubectl wait --for=condition=Complete job/notesense-setup --timeout=11m
site_kubectl logs job/notesense-setup
site_kubectl apply --server-side -f "$SITE/monitor.yaml"
site_kubectl apply --server-side -f "$SITE/workloads.yaml"
site_kubectl rollout status deploy/notesense-converter --timeout=5m
site_kubectl rollout status deploy/notesense-api --timeout=5m
```

Verify the empty repository has position 0 and the same tenant, lineage and epoch as the installation record. Check that both APIs use only `notesense-pg-rw` with `SSL Mode=VerifyFull` and the mounted CA. On the primary check `SHOW synchronous_commit`, `SHOW synchronous_standby_names`, two streaming quorum standbys in `pg_stat_replication` and TLS for every application connection in `pg_stat_ssl`. Leave failover quorum and synchronous durability required. The [role grants](../backend/src/Infrastructure/roles.sql) keep runtime out of schema changes, activation and audit modification. Keep all application traffic off the replica services.

Before opening ingress, use a restricted route to test sign-in, empty Analyses, [publication, correction and withdrawal](../backend/publication.md), cross-pod access, sign-out and an offline local page. Require a successful base backup and a clean monitoring run. The synthetic rehearsal cannot replace [real tenant verification](../backend/identity.md). Keep shared access disabled if validation is incomplete.

**Safe re-entry.** Drain submissions first. Check the existing protected head, identity, schema and image compatibility. Keep the same Secrets and primary. Kubernetes will leave an already completed Job alone. To re-run setup create a new Job name from the reviewed template and compare the returned checkpoint, authorised pages, notes and an earlier receipt before resuming. Never initialise a missing journal to fix a deployment.

```sh
name="notesense-recheck-$(date +%s)"
site_kubectl create --dry-run=client -f "$SITE/setup.yaml" -o json |
  jq --arg name "$name" '.metadata.name=$name' | site_kubectl create -f -
site_kubectl wait --for=condition=Complete "job/$name" --timeout=11m
site_kubectl logs "job/$name"
```

## Capacity, probes and alerts

| Budget | Reference settings |
| --- | --- |
| API | Two replicas, 500m CPU and 384 MiB requested each, limits of 2 CPUs and 1,536 MiB. Each admits two uploads. |
| Converter | Two replicas, 500m CPU and 384 MiB requested each, limits of 2 CPUs and 1,280 MiB. One isolated conversion slot per pod. Busy requests can be retried with the same key. |
| PostgreSQL | Three instances, 1 CPU and 2 GiB requested each, limits of 4 CPUs and 4 GiB. `max_connections=160`. One synchronous acknowledgement from either standby. |
| Client connections | Each API has 12 read, 3 write and 6 session pool slots, plus at most two direct connections for setup checks and the key ring. At 23 per replica allow 46 steady, 69 during surge, 115 including two draining pods. `ns_api` is capped at 125. Reserve the rest for monitoring, maintenance and the operator. |
| Rollout | No unavailable pods during an update, one surge per deployment, minimum one available for voluntary disruption. Wait for drain before another rollout. Scale only after budgeting for every running and terminating pod. |

The read, write and session queues are bounded independently at 32, 12 and 64. Watch aggregate service, queue, directory and SQL latency, 503 rates, renewal and throttling, object errors, memory, disk, available pool slots and replica lag. Keep IDs, search terms, documents and tokens out of traces. A busy directory or converter must never cause a cached permission decision.

- Use `/api/v2/health/live` for process startup and liveness, `/api/v2/health` for repository readiness and HTTPS `/live` on converter port 8443. API readiness verifies the primary, expected identity, schema, durable settings and independent journal. It does not test the tenant. One failed readiness probe removes a pod. Allow the 5 second pre-stop delay, 35 second graceful shutdown and 50 second termination grace period.
- The [CronJob](monitor.yaml) checks the independent head and WAL every two minutes. Alert on its failures, on a missing success for five minutes, or immediately if a primary cannot be verified. Check the last successful physical backup, first recoverability point, active WAL archiving and instance readiness with `deploy/check-health.sh "$NS"` from an external monitor using a dedicated kubeconfig for that context. Run once per minute. This requires get access to Cluster, ObjectStore and CronJob status. Nonzero exit is an alert. The default maximum backup age is 26 hours. No data or secrets are returned.
- The backup starts immediately and at 02:00 daily using the operator's schedule clock. Keep the configured 30-day recovery window with its preceding base and WAL. Retain the logical journal from the beginning of the installation. Monitor archive retention, protected head versions, filesystem headroom, replication slots, quorum and lag separately. Test a restore and compare reader-visible results regularly.

## Failure procedures

1. On API replacement, keep the same identity and shared keys. A transient failure requires rechecking the same operation and key. Do not retry with a fresh key. For a bad release stop the rollout, select the previous compatible .NET revision with `kubectl rollout history` and undo to its explicit revision number. Verify the epoch, latest receipt, access withdrawal and a fresh read on each pod. Preserve every accepted write.
2. On primary loss let CloudNativePG verify quorum and update `-rw`. Watch the old primary, replication, readiness and head. Keep writes paused on uncertain history or lack of quorum. Never override the election or rotate the epoch during routine failover. Verify the last withdrawal, deleted note and uncertain receipt before resuming. If the journal is inaccessible restore its service first, then use [drain and checkpoint](../backend/README.md#installation-and-the-independent-journal).
3. On suspected data loss isolate all writers and use the [recovery runbook](../backend/recovery.md). Render `kubectl kustomize deploy/recovery` into a **different namespace**. Set both endpoint URLs, the known original backup ID, source path and a unique unused destination for new WAL. The overlay suspends the new schedule and uses the end of the selected physical backup. Use separate credentials and a separate private gateway. Never run setup on this copy.
4. For `restore`, `fence` and `activate` clone the setup Job with a unique name, no automatic retries, a measured time budget, the corresponding command, `recovery-journal`, `db-restore`, `Username=ns_restore` and the exact primary DNS name `notesense-pg-rw.<namespace>.svc`. Mount the incident values from a temporary restricted Secret as described in the runbook. The login explicitly assumes the owner role. Remove these temporary credentials after use. Run private preview with `ns_check`, `db-check`, read-only journal, fresh protection certificate, verification callback and `NOTESENSE_VERIFY_ONLY=1`. Verify comparisons before fencing. Never route a preview through production ingress.
5. After activation rotate the installation epoch and protection Secret to the approved values. Re-enable monitoring and the backup schedule on the new cluster, request a fresh base and verify archiving, session rejection, access and a new save before reopening service. Keep the old database fenced. If recovery cannot be verified leave shared access unavailable and serve the browser-only editor at the same origin.

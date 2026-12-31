# Rehearse the Kubernetes installation

Use a development machine. This creates a three-node k3d cluster on the local Docker daemon, installs real operators and deliberately kills pods, including the PostgreSQL primary. The driver creates a private kubeconfig and loopback API endpoint. It removes only its randomly named cluster and temporary directory on exit. Keep the terminal log for timings. Avoid shell tracing and never retain temporary credentials, cookies or fixture state.

Use Docker with about 8 GiB RAM and at least 25 GiB free disk, k3d 5.9.0, kubectl 1.36 or 1.37, OpenSSL, jq, uv, Node 26 and pnpm 12.30.1. Run from the repository root in a clean checkout. The [operator installer](../../deploy/install-operators.sh) verifies the pinned SHA-256 digests. For an approved local mirror set `NOTESENSE_OPERATOR_DIR` to a directory containing `cnpg.yaml`, `cert-manager.yaml` and `plugin.yaml` with exactly those bytes.

```sh
pnpm --dir integration install --frozen-lockfile
pnpm --dir web install --frozen-lockfile
pnpm --dir web run build
integration/images.sh
integration/cluster/rehearse.sh full
```

Use `smoke` in place of `full` to check a fresh installation, routing, roles, publication, setup re-entry, monitoring, replica replacement and concurrent sign-in without the large seed, primary loss or recovery. It also needs Docker and the operators.

## What runs

1. Start K3s 1.37.4 with two agents. Install the release operator set and import the three .NET images. Run a test gateway and pod witnesses in separate containers using the pinned test-only Node image. The probe verifies which replica handled each exchange through the ClusterIP. It can refuse a wrong target before dispatch and drop a reply at the client boundary. Clients use a loopback tunnel. Test DNS overrides and a temporary CA direct identity traffic to a synthetic issuer. Network policies restrict test API egress to local resources.
2. Create separate TLS RustFS services and verify credentials fail across them. Install the [database](../../deploy/database/postgres.yaml) with smaller test volumes and memory. Apply the network policies, run schema setup and deploy the API and converter. Probe access from the gateway, unrelated pods and the API. Verify TLS, SQL permissions, synchronous quorum, surge and drain. Test the one-use callback, renewal, 20 + 3 results, interrupted uploads and saves, logout and withdrawal. Run setup again over populated tables, exercise the monitoring job and force late-backup and missing-checkpoint failures.
3. The full run seeds 50,000 accessible and 1,024 denied pages using a disposable physical baseline before any journalled writes. Synthetic bootstrap is forbidden on a live installation. Add a further review with notes, an anchored stroke and a restricted layer. Take a Barman base backup, remove a note, correct reports, withdraw access and interrupt a save by deleting the primary. Retry the original operation once a verified replacement serves both application pods.
4. Recover to the end of the older base in a second namespace. Verify refusal of untrusted primaries, a stale pin, incorrect seal and early activation. Reconcile the external history and rebuild search. Independently page through the whole authorised catalogue as four readers, compare each field and the order to SQL, check both search terms against fixed expectations, retrieve retained resources and hash every projected row. Require equality between the original, isolated read-only copy and activated copy. Check rejection of old credentials, cursors and writes. Save again, inject a misconfigured rollout, and undo it to the compatible .NET deployment on the activated repository.

A failed assertion stops the run. Repeat from a fresh cluster after fixing the cause. The test stores use separate endpoint credentials but share synthetic credentials within each endpoint. All nodes and storage share a single host. The drill cannot establish physical failure-domain independence, real IAM policy enforcement, production recovery times or live Entra performance. See the [deployment requirements](../../deploy/README.md) before considering a release.

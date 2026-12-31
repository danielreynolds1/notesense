# Recover a shared repository

A primary election keeps the repository epoch. Follow this procedure only to replace a database with a restored copy. Keep the editor's local pages in place. Never send pending operations to another installation.

## Keep two independent histories

Take a physical base backup daily and continuously archive WAL with the [Barman Cloud plugin](https://cloudnative-pg.io/plugin-barman-cloud/docs/usage/). Keep a 30-day recovery window, including the preceding usable base and all required WAL. Verify archive continuity, the last successful backup and an isolated restore regularly. Archive the exact .NET image digests, operator and PostgreSQL versions, extensions, repository tenant, lineage and active epoch with the incident procedure. Use a new archive destination on a recovered cluster.

Retain the entire ordered journal from position 1, every referenced blob and protected versions of the head independently of that window. The verifier follows the complete chain. Use a different failure domain and credentials from PostgreSQL and the backup writer. Block deletions, lifecycle expiry and unconditional replacement by the service. Require versioning, read-after-write consistency, create-only writes on blobs and entries and conditional replacement on the head. Preserve the latest validated position and digest outside the database, with object version history and monitoring of the confirmed position. Protect these records and backups as carefully as the reports. The recovery role needs read access to all of them and conditional update on the journal head for cutover.

## Establish the recovery point

1. Remove reader and management traffic, drain the writer pods, and freeze pipeline retries. Preserve the old deployment, its configuration, the database, the backups and the journal. Restrict network access to the recovery team. Do not serve a restored cluster using the ordinary Service.
2. On the last verified primary, run `dotnet NoteSense.Maintenance.Cli.dll drain`, then `dotnet NoteSense.Maintenance.Cli.dll checkpoint`. Record the emitted `position` and `digest` in an access-controlled incident record. Check that confirmed equals position and outbox is empty. Compare with the independently protected latest head, its version history and the last observed acknowledgements. Resolve any uncertain save before cutover. A backup timestamp or its outbox is insufficient evidence.
3. Stop on a gap, a conflicting record, a later entry, an unavailable journal, an unresolved writer or an unknown latest position. If the old primary has been lost, isolate all prior writers and recover its last trustworthy state from base plus WAL for comparison and fencing. The commands require a matched reference at the trusted position. If this cannot be established, leave shared access closed. Never shorten history or invent a head to pass verification.
4. Restore a separate CloudNativePG cluster from the chosen backup and WAL through the intended point. Use the same PostgreSQL major and schema, a separate `-rw` Service and CA, independent volumes and a distinct archive prefix. Restrict ingress to maintenance and a private verification deployment. Revoke restored runtime access until cutover. Use the recorded tenant, lineage and epoch. Do not run `setup` on the candidate.

## Verify the copy

Run these commands in the maintenance image, using separate secrets for the original and candidate. Mount database credentials and CA, journal settings and installation identity through the job configuration. `NOTESENSE_MAINTENANCE_TARGET` must equal the actual Npgsql host and database separated by a slash. Use the exact protected values, with `-` as the digest only for position zero.

```sh
export NOTESENSE_TRUST_POSITION="$confirmed_position"
export NOTESENSE_TRUST_DIGEST="$confirmed_digest"
export NOTESENSE_MAINTENANCE_TARGET="$candidate_rw/$database"
dotnet NoteSense.Maintenance.Cli.dll restore
```

The job checks schema, primary, installation, versioned history, immutable rows and every referenced object. It quarantines the copy, clears login attempts, tokens, sessions and the protection key ring, then replays committed transactions in position order. It repairs sequences, checks retained reports, bytes, layout, anchors, item order, receipts and audit, rebuilds the search projection and GIN index, and returns `position`, `replayed`, `fragments`, `nextEpoch` and a canonical `seal`. An interrupted restore can be run again against the same pinned head. Only committed positions are skipped. Keep the values with the verification evidence.

Run a separate private API with `NOTESENSE_VERIFY_ONLY=1`, the candidate connection, fresh protection certificate, a separate verification origin and callback, a read-only journal credential, and permission to maintain only its temporary login schema. This mode requires a verified candidate and blocks management and editor commits. Never expose it at the public ingress. With fresh logins compare lists, search identities, fields, versions, excerpts, older retained revisions, bytes, annotations and placements with expected views before accepting the seal. Test a reader in each group, a reader in both and a reader in neither. Include a deleted item, a withdrawn grant and an old-only search term. Confirm private notes stay private and excluded readers obtain neither resources nor receipts. Stop the verification pods and remove their keys.

## Cut over or reject

Before fencing, a rejected candidate can be discarded after preserving diagnostic evidence. The original is untouched. Check its checkpoint, epoch and readiness before returning traffic. Stop and repeat from a new trusted point if anything changed. Approve the verified candidate's seal only after the view comparisons pass.

```sh
# Original primary, with its own connection and the same trusted values.
export NOTESENSE_APPROVED_SEAL="$accepted_seal"
export NOTESENSE_MAINTENANCE_TARGET="$original_rw/$database"
dotnet NoteSense.Maintenance.Cli.dll fence

# Candidate primary, with the candidate's connection, CA, trusted values and seal.
export NOTESENSE_MAINTENANCE_TARGET="$candidate_rw/$database"
export NOTESENSE_NEXT_EPOCH="$verified_next_epoch"
dotnet NoteSense.Maintenance.Cli.dll activate
```

Fencing compares the approved seal to the complete original before disabling writes. It marks the external head with that seal. Activation revalidates the candidate, requires the matching fence, conditionally changes the head to the staged epoch and clears verification credentials. Retry the same command and inputs if a reply is lost. Never edit the epoch, head or readiness flag by hand. Keep the old writers scaled down and revoke their database, journal and key access. Rotate the protection certificate, omit previous certificates and issue fresh credentials to the new deployment. Bind it to the new epoch, confirm the new checkpoint and test fresh sign-in, grants, search and an authorised write before opening ingress.

After fencing, keep traffic closed until the verified cutover completes. After activation roll back application binaries only to a compatible .NET build against the same activated installation and keys, or serve the browser-only editor with shared access unavailable. Preserve any new writes. Do not reattach the old primary or route to the retired service. Require new sign-in and explicit reconciliation of outstanding editor and pipeline operations against current versions.

## Repeat the local drill

From the repository root with the web and integration dependencies installed, a built editor and Docker available, run the following. The tests use isolated PostgreSQL databases, disposable versioned object storage and a synthetic directory. They inject history and asset faults, interrupt replay and activation, and check both the original and restored reader views.

```sh
(cd backend && dotnet build)
node integration/with-journal.mjs integration/with-postgres.mjs integration/run-dotnet.mjs --no-restore --filter RecoveryTests
node integration/with-journal.mjs integration/with-postgres.mjs --test --test-concurrency=1 integration/recovery.test.mjs web/tests/connected/recovery.test.mjs
```

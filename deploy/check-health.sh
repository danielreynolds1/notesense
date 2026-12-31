#!/bin/sh
# Read-only Kubernetes check for a monitor with get access to these resources.
# Exit nonzero on a missing signal. Keep logs free of credentials and content.
set -eu
namespace=${1:?Supply the namespace}
cluster=${2:-notesense-pg}
store=${3:-notesense-archive}
limit=${BACKUP_MAX_AGE_SECONDS:-93600}
fail() {
  printf '%s\n' "$1" >&2
  exit 1
}
read_status() {
  kubectl -n "$namespace" get "$1" "$2" -o json 2>/dev/null || printf 'null\n'
}
read_status cluster.postgresql.cnpg.io "$cluster" |
  jq -e '.status.readyInstances == .spec.instances and .status.readyInstances >= 3 and
         any(.status.conditions[]; .type=="Ready" and .status=="True") and
         any(.status.conditions[]; .type=="ContinuousArchiving" and .status=="True") and
         any(.status.conditions[]; .type=="LastBackupSucceeded" and
             (.status=="True" or .reason=="BackupStarted"))' >/dev/null 2>&1 ||
  fail "Database, WAL archive or latest backup unhealthy"
read_status objectstore.barmancloud.cnpg.io "$store" |
  jq -e --arg cluster "$cluster" --argjson limit "$limit" '
     .status.serverRecoveryWindow[$cluster] |
     (.lastSuccessfulBackupTime | fromdateiso8601) as $last |
     .firstRecoverabilityPoint != null and $last <= now + 60 and now - $last <= $limit
  ' >/dev/null 2>&1 || fail "Physical backup missing or late"
read_status cronjob.batch notesense-monitor |
  jq -e '(.status.lastSuccessfulTime|fromdateiso8601) as $last |
          .spec.suspend != true and now-$last <= 300 and $last<=now+60' >/dev/null 2>&1 ||
  fail "Journal or WAL check missing or late"
printf '%s\n' "Repository, archive and physical backup checks passed"

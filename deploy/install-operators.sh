#!/bin/sh
# Bootstrap the tested operator set on an empty cluster. No context changes.
set -eu
context=${1:?Supply the intended Kubernetes context}
test "$(kubectl config current-context)" = "$context" || {
  echo 'The current context differs from the requested cluster' >&2
  exit 1
}
cluster() {
  kubectl --context="$context" "$@"
}
umask 077
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
trap 'exit 1' INT TERM HUP
artifact() {
  name=$1
  if [ -n "${NOTESENSE_OPERATOR_DIR:-}" ]; then
    cp "$NOTESENSE_OPERATOR_DIR/$name" "$stage/$name"
  else
    curl --fail --location --retry 3 --proto '=https' --proto-redir '=https' \
      --silent --show-error "https://github.com/$2" --output "$stage/$name"
  fi
  actual=$(openssl dgst -sha256 -r "$stage/$name" | awk '{print $1}')
  test "$actual" = "$3" || { echo "Invalid $name digest" >&2; exit 1; }
}
artifact cert-manager.yaml cert-manager/cert-manager/releases/download/v1.22.0/cert-manager.yaml \
  31988d40b809e2a07393c3fbcb954601bc262fb50e2c6bfb394f8acf57a348fd
artifact cnpg.yaml cloudnative-pg/cloudnative-pg/releases/download/v1.31.0/cnpg-1.31.0.yaml \
  8c21ba315125dc9b32f7c7e91dd25afd417b13865d5d4b1fd924b3387a404520
artifact plugin.yaml cloudnative-pg/plugin-barman-cloud/releases/download/v0.16.0/manifest.yaml \
  aee614683892dd4b44ff9f7afaca55254f1c28de17abbaa0552bf2e1228f7155

cluster apply --server-side -f "$stage/cert-manager.yaml"
cluster apply --server-side -f "$stage/cnpg.yaml"
cluster -n cert-manager wait --for=condition=Available deployments --all --timeout=240s
cluster -n cnpg-system wait --for=condition=Available deployment/cnpg-controller-manager --timeout=240s
cluster wait --for=condition=Established crd/clusters.postgresql.cnpg.io --timeout=120s
cluster apply --server-side -f "$stage/plugin.yaml"
cluster -n cnpg-system wait --for=condition=Available deployment/barman-cloud --timeout=240s
cluster wait --for=condition=Established crd/objectstores.barmancloud.cnpg.io --timeout=120s

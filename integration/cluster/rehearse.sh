#!/bin/sh
# Run from the repository root after integration/images.sh. This driver never
# targets a pre-existing cluster. It creates and destroys its own k3d nodes.
set -eu
case "${1:-full}" in
  full|smoke) mode=${1:-full} ;;
  *) echo "Expected full or smoke" >&2; exit 2 ;;
esac
for tool in docker k3d kubectl uv node jq openssl; do
  command -v "$tool" >/dev/null
done
test -d integration/node_modules/jose
for image in notesense-api notesense-maintenance notesense-converter; do
  docker image inspect "$image:migration" >/dev/null
done
umask 077
NS_LAB=$(mktemp -d)
KUBECONFIG="$NS_LAB/config"
K3D_CLUSTER="ns-$(openssl rand -hex 7)"
export NS_LAB KUBECONFIG K3D_CLUSTER
created=false
cleanup() {
  if [ "$created" = true ]; then
    k3d cluster delete "$K3D_CLUSTER" || {
      echo "Remove the disposable $K3D_CLUSTER cluster manually" >&2
      return 1
    }
  fi
  rm -rf "$NS_LAB"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
k3d cluster create "$K3D_CLUSTER" --kubeconfig-update-default=false --kubeconfig-switch-context=false \
  --api-port 127.0.0.1:0 --agents 2 --no-lb --timeout 180s --image rancher/k3s:v1.37.4-k3s1 \
  --k3s-arg "--disable=traefik,servicelb,metrics-server@server:*"
created=true
k3d kubeconfig get "$K3D_CLUSTER" > "$KUBECONFIG"
test "$(kubectl config current-context)" = "k3d-$K3D_CLUSTER"
# Some versions report the requested ephemeral port 0 instead of the actual port.
address=$(docker port "k3d-$K3D_CLUSTER-server-0" 6443/tcp)
case "$address" in 127.0.0.1:*) ;; *) exit 1 ;; esac
kubectl config set-cluster "k3d-$K3D_CLUSTER" --server="https://$address"
kubectl wait --for=condition=Ready nodes --all --timeout=120s
deploy/install-operators.sh "k3d-$K3D_CLUSTER"
probe=node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33
docker image inspect "$probe" >/dev/null 2>&1 || docker pull "$probe"
docker tag "$probe" notesense-probe:test
k3d image import -c "$K3D_CLUSTER" notesense-api:migration notesense-converter:migration \
  notesense-maintenance:migration notesense-probe:test
drill() {
  echo "Running $*"
  script=$1
  shift
  uv run "integration/cluster/$script" "$@"
}
drill fixtures.py
drill install.py gateway policy
drill database.py
drill install.py setup deploy
if [ "$mode" = full ]; then
  drill seed.py
  drill run.py check
fi
drill verify.py
drill rolling.py
drill run.py continuity
drill reentry.py
drill monitor.py
if [ "$mode" = full ]; then
  drill run.py baseline
  drill backup.py
  drill run.py failover
  drill physical.py
  drill cutover.py negative restore preview
  drill run.py compare
  drill run.py compare --restored
  drill cutover.py activate
  drill run.py compare --restored --active
  drill run.py rollback --restored
fi

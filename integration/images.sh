#!/bin/sh
# Run from the repository root after building the editor. The build stage
# itself has no Node install. The three runtime images do not inherit the SDK.
set -eu
tag=${1:-migration}
for name in api converter maintenance; do
  image="notesense-$name:$tag"
  docker build --file backend/Dockerfile --target "$name" --tag "$image" .
  test "$(docker image inspect --format '{{.Config.User}}' "$image")" = 1654
  docker run --rm --read-only --network none --cap-drop ALL --security-opt no-new-privileges \
    --entrypoint /bin/sh "$image" -ec '
      test -z "$(dotnet --list-sdks)"
      test -z "$(find /app /usr /opt -type f | grep -Ei "/(node(js)?|npm|pnpm|electron|[a-z-]*chrome(-headless-shell)?|chromium|firefox|playwright|lib(v8|node|javascriptcore|mozjs).*|jint.*|.*clearscript.*|.*playwright.*dll|notesense.benchmark.dll)$")"
      dotnet --list-runtimes'
  docker image history --format '{{.CreatedBy}}' "$image" | head -10
done
docker build --file backend/Dockerfile --target verify .
docker run --rm --read-only --network none --cap-drop ALL --security-opt no-new-privileges -i \
  "notesense-converter:$tag" worker markdown < web/tests/fixtures/bearing-vibration.md |
  jq -e '.converter == "native-1" and (.assets|length) == 1 and (.fragments|length) == 16'
docker run --rm --read-only --network none --cap-drop ALL --security-opt no-new-privileges \
  "notesense-maintenance:$tag" identity | jq -e '(.lineage != .epoch) and (.epoch|length) == 36'

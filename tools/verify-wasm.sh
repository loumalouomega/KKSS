#!/usr/bin/env bash
# Linux x64 CI. Build outside the checkout so stale committed files cannot pass.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
target=wasm32-unknown-unknown
version=1.100.1
rustup toolchain install "$version" --profile minimal --target "$target"

bindgen=wasm-bindgen-0.2.130-x86_64-unknown-linux-musl
curl --fail --location --retry 3 "https://github.com/wasm-bindgen/wasm-bindgen/releases/download/0.2.130/$bindgen.tar.gz" -o "$tmp/bindgen.tar.gz"
echo "9687f3bb551b9f66f37ed32a40d7913a00f7962db653054e56857bc306c3227f  $tmp/bindgen.tar.gz" | sha256sum --check
tar -xzf "$tmp/bindgen.tar.gz" -C "$tmp" "$bindgen/wasm-bindgen"

export RUSTFLAGS="--remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=cargo"
build() {
  cargo "+$version" build --locked --release --target "$target" --target-dir "$tmp/target" --manifest-path "$1/Cargo.toml"
}
raw="$tmp/target/$target/release"
build crates/kkss-core
cmp app/main/services/workflows/kkss_core.wasm "$raw/kkss_core.wasm"
build cad/crates/cad-core
build mesh/crates/mdpa-core
for mode in nodejs web; do
  for core in cad_core mdpa_core; do
    "$tmp/$bindgen/wasm-bindgen" --target "$mode" --out-dir "$tmp/$mode" "$raw/$core.wasm"
  done
  # CAD shares a single binary between both targets.
  cmp cad/src/wasm/cad-core/cad_core_bg.wasm "$tmp/$mode/cad_core_bg.wasm"
done
cmp mesh/src/parser/wasm/mdpa-core/mdpa_core_bg.wasm "$tmp/nodejs/mdpa_core_bg.wasm"
cmp mesh/src/parser/wasm/mdpa-core-web/mdpa_core_bg.wasm "$tmp/web/mdpa_core_bg.wasm"

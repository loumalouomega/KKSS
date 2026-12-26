#!/usr/bin/env bash
# Optional Linux source build for the experimental large-rotation tutorial.
# Usage: tools/build-beam-kratos.sh /new/build/directory [python3]
# Requires Git, CMake, C++ compiler, Boost and Python development headers.
set -euo pipefail
revision=73bf8969349f8d115fc0ede7bc252c3895b8e50f
destination=${1:?Supply a new directory for the Kratos checkout}
python=$(command -v "${2:-python3}")
mkdir "$destination"
export KRATOS_SOURCE
KRATOS_SOURCE=$(cd "$destination" && pwd -P)
git -C "$KRATOS_SOURCE" init
git -C "$KRATOS_SOURCE" fetch --depth=1 https://github.com/KratosMultiphysics/Kratos.git "$revision"
git -C "$KRATOS_SOURCE" checkout --detach FETCH_HEAD
export KRATOS_BUILD_TYPE=Release
export PYTHON_EXECUTABLE="$python"
export KRATOS_APPLICATIONS="$KRATOS_SOURCE/applications/LinearSolversApplication;$KRATOS_SOURCE/applications/StructuralMechanicsApplication;"
build="$KRATOS_SOURCE/build/Release"
cmake -S "$KRATOS_SOURCE" -B "$build" -DUSE_MPI=OFF -DUSE_EIGEN_MKL=OFF \
  -DCMAKE_POLICY_VERSION_MINIMUM=3.5 -DKRATOS_LINEAR_ALGEBRA_BACKEND=ublas
cmake --build "$build" --target install --parallel "${JOBS:-2}"
cat >"$KRATOS_SOURCE/beam-python" <<WRAPPER
#!/usr/bin/env bash
export PYTHONPATH="$KRATOS_SOURCE/bin/Release:\${PYTHONPATH:-}"
export LD_LIBRARY_PATH="$KRATOS_SOURCE/bin/Release/libs:\${LD_LIBRARY_PATH:-}"
exec "$python" "\$@"
WRAPPER
chmod +x "$KRATOS_SOURCE/beam-python"
"$KRATOS_SOURCE/beam-python" - <<'PY'
import KratosMultiphysics as km
import KratosMultiphysics.StructuralMechanicsApplication
model = km.Model()
part = model.CreateModelPart("Probe")
part.CreateNewNode(1, 0., 0., 0.)
part.CreateNewNode(2, 1., 0., 0.)
for dimension in (2, 3):
    part.CreateNewElement(f"NonLinearTimoshenkoBeamElement{dimension}D2N",
                          dimension, [1, 2], part.CreateNewProperties(dimension))
PY
echo "Select $KRATOS_SOURCE/beam-python as the Kratos interpreter."

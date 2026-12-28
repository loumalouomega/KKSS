"""Check the generated kinematics against two plane-stress solutions."""
import math
from pathlib import Path
import sys
import KratosMultiphysics as K
import KratosMultiphysics.StructuralMechanicsApplication as S

sys.path.insert(0, str(Path.cwd()))
import kkss_linear_constraints

divisions = int(sys.argv[1])
model = K.Model()
settings = K.Parameters(Path("ProjectParameters.json").read_text())
entries = settings["processes"]["list_other_processes"]
entry = next(entries[i] for i in range(entries.size())
             if entries[i]["python_module"].GetString() == "kkss_linear_constraints")
mp = model.CreateModelPart(entry["Parameters"]["model_part_name"].GetString())
mp.ProcessInfo[K.DOMAIN_SIZE] = 2
for var in (K.DISPLACEMENT, K.REACTION, K.VOLUME_ACCELERATION):
    mp.AddNodalSolutionStepVariable(var)
K.ModelPartIO("roller").ReadModelPart(mp)
young, nu, pressure = 1.e6, 0.25, 1000.
p = mp.Properties[1]
p[K.CONSTITUTIVE_LAW] = S.LinearElasticPlaneStress2DLaw()
p[K.YOUNG_MODULUS] = young
p[K.POISSON_RATIO] = nu
p[K.THICKNESS] = 1.
p[K.DENSITY] = 1.
for node in mp.Nodes:
    node.AddDof(K.DISPLACEMENT_X, K.REACTION_X)
    node.AddDof(K.DISPLACEMENT_Y, K.REACTION_Y)
    node.AddDof(K.DISPLACEMENT_Z, K.REACTION_Z)
kkss_linear_constraints.Factory(entry, model).ExecuteInitialize()
assert mp.NumberOfMasterSlaveConstraints() == (8 * divisions or 1)


def apply(node, x, y):
    load = mp.CreateNewCondition("PointLoadCondition2D1N", node.Id, [node.Id], p)
    load.SetValue(S.POINT_LOAD, K.Array3([x, y, 0.]))


if divisions:
    # Resultant from the two adjacent half-edges of the polygonal bore.
    force = pressure * math.sin(2 * math.pi / (8 * divisions))
    for node in mp.GetSubModelPart("Support").Nodes:
        apply(node, force * node.X, force * node.Y)
else:
    c, s = math.cos(math.pi / 6), math.sin(math.pi / 6)
    mp.Nodes[1].Fix(K.DISPLACEMENT_X)
    mp.Nodes[1].Fix(K.DISPLACEMENT_Y)
    for i in [3, 4]:
        apply(mp.Nodes[i], pressure * s / 2, -pressure * c / 2)

mp.CloneTimeStep(1.)
solver = K.ResidualBasedLinearStrategy(mp, K.ResidualBasedIncrementalUpdateStaticScheme(),
    K.ResidualBasedBlockBuilderAndSolver(K.SkylineLUFactorizationSolver()), True, False, False, False)
solver.Check()
solver.Solve()
if divisions:
    errors = []
    for node in mp.Nodes:
        x, y = node.X, node.Y
        r = math.hypot(x, y)
        ux, uy, _ = node.GetSolutionStepValue(K.DISPLACEMENT)
        # Lamé solution with a=1, b=2 and zero outer pressure.
        exact = pressure / (3 * young) * ((1 - nu) * r + (1 + nu) * 4 / r)
        errors.append(abs((x * ux + y * uy) / r / exact - 1))
        if node.Id <= 8 * divisions:
            assert abs(x * uy - y * ux) < 1e-10
    print("Ring", divisions, "maximum relative radial error", max(errors), flush=True)
    assert max(errors) < (0.01 if divisions == 8 else 0.003)
else:
    ux, uy, _ = mp.Nodes[2].GetSolutionStepValue(K.DISPLACEMENT)
    assert abs(-s * ux + c * uy) < 1e-10
    assert math.isclose(c * ux + s * uy, nu * pressure / young, rel_tol=1e-6)
    for i in (1, 2):
        rx, ry, _ = mp.Nodes[i].GetSolutionStepValue(K.REACTION)
        assert abs(c * rx + s * ry) < 1e-4
        assert math.isclose(-s * rx + c * ry, pressure / 2, rel_tol=1e-6)
    print("30 degree roller passed", flush=True)

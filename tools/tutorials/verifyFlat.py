"""Small-rotation end-face check against the pure bending slope ML/EI."""
import math
from pathlib import Path
import sys
import KratosMultiphysics as K
import KratosMultiphysics.StructuralMechanicsApplication as S

sys.path.insert(0, str(Path.cwd()))
import kkss_linear_constraints

n = int(sys.argv[1])
model = K.Model()
settings = K.Parameters(Path("ProjectParameters.json").read_text())
entries = settings["processes"]["list_other_processes"]
entry = next(entries[i] for i in range(entries.size())
             if entries[i]["python_module"].GetString() == "kkss_linear_constraints")
mp = model.CreateModelPart(entry["Parameters"]["model_part_name"].GetString())
mp.ProcessInfo[K.DOMAIN_SIZE] = 3
for var in (K.DISPLACEMENT, K.REACTION, K.VOLUME_ACCELERATION):
    mp.AddNodalSolutionStepVariable(var)
K.ModelPartIO("roller").ReadModelPart(mp)
young, moment = 1.e8, 1000.
width = math.sqrt(2.)
p = mp.Properties[1]
p[K.CONSTITUTIVE_LAW] = S.LinearElastic3DLaw()
p[K.YOUNG_MODULUS] = young
p[K.POISSON_RATIO] = 0.
p[K.DENSITY] = 1.
for node in mp.Nodes:
    for dof, reaction in [(K.DISPLACEMENT_X, K.REACTION_X), (K.DISPLACEMENT_Y, K.REACTION_Y),
                          (K.DISPLACEMENT_Z, K.REACTION_Z)]:
        node.AddDof(dof, reaction)
        if node.X + node.Y == 0:
            node.Fix(dof)
kkss_linear_constraints.Factory(entry, model).ExecuteInitialize()
free = "--free" in sys.argv
face = mp.GetSubModelPart("Support")
assert mp.NumberOfMasterSlaveConstraints() == (n + 1)**2 - 3
if free:
    for constraint in list(mp.MasterSlaveConstraints):
        mp.RemoveMasterSlaveConstraintFromAllLevels(constraint.Id)
    assert mp.NumberOfMasterSlaveConstraints() == 0
# A concentrated couple at the middle of the top and bottom edges gives the
# correct net moment but would warp an unrestrained end section.
for node in face.Nodes:
    if node.X == node.Y and abs(node.Z) == .5:
        force = 2 * node.Z * moment / width
        load = mp.CreateNewCondition("PointLoadCondition3D1N", node.Id, [node.Id], p)
        load.SetValue(S.POINT_LOAD, K.Array3([force, force, 0.]))
mp.CloneTimeStep(1.)
solver = K.ResidualBasedLinearStrategy(mp, K.ResidualBasedIncrementalUpdateStaticScheme(),
    K.ResidualBasedBlockBuilderAndSolver(K.SkylineLUFactorizationSolver()), True, False, False, False)
solver.Check()
solver.Solve()

def axial(node):
    ux, uy, _ = node.GetSolutionStepValue(K.DISPLACEMENT)
    return (ux + uy) / width

tilt = sum(node.Z * axial(node) for node in face.Nodes) / sum(node.Z**2 for node in face.Nodes)
exact = moment * (4 * width) / (young * width / 12)
error = abs(tilt / exact - 1)
residual = max(abs(axial(node) - tilt * node.Z) for node in face.Nodes)
print("Free face" if free else "Keep flat", n, "tilt", tilt, "relative error", error, "residual", residual, flush=True)
if free:
    assert residual > 1e-8, "The unconstrained control must warp under the same couple"
else:
    assert residual < 1e-12
    assert error < (0.02 if n == 2 else 0.005)

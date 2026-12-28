"""Static patch test for the metre-based IPE T from frameHandoff.mjs."""
from pathlib import Path
import json
import math
import sys
import KratosMultiphysics as KM
import KratosMultiphysics.StructuralMechanicsApplication as SMA

mesh = Path(sys.argv[1])
manifest = json.loads(Path(str(mesh) + ".handoff.json").read_text())
model = KM.Model()
mp = model.CreateModelPart("Frame")
mp.ProcessInfo[KM.DOMAIN_SIZE] = 3
mp.SetBufferSize(2)
for var in (KM.DISPLACEMENT, KM.ROTATION, KM.REACTION, KM.REACTION_MOMENT,
            KM.VOLUME_ACCELERATION, SMA.POINT_LOAD):
    mp.AddNodalSolutionStepVariable(var)
KM.ModelPartIO(str(mesh.with_suffix(""))).ReadModelPart(mp)
assert mp.NumberOfNodes() == 7 and mp.NumberOfElements() == 6
young, force = 210e9, 1000.
for part in manifest["parts"]:
    member = mp.GetSubModelPart(part["name"])
    assert member.NumberOfElements() == 2 and member.NumberOfNodes() == 3
    sec = part["section"]
    prop = next(iter(member.Elements)).Properties
    prop[KM.YOUNG_MODULUS] = young
    prop[KM.POISSON_RATIO] = 0.3
    prop[KM.DENSITY] = 7850.
    prop[SMA.CROSS_AREA] = sec["area"]
    prop[SMA.I22] = sec["i22"]
    prop[SMA.I33] = sec["i33"]
    prop[SMA.TORSIONAL_INERTIA] = sec["torsionalInertia"]

supports = []
for node in mp.Nodes:
    for axis in "XYZ":
        for dof, reaction in [("DISPLACEMENT", "REACTION"), ("ROTATION", "REACTION_MOMENT")]:
            var = getattr(KM, dof + "_" + axis)
            node.AddDof(var, getattr(KM, reaction + "_" + axis))
            if abs(node.X) == 1:
                node.Fix(var)
    if abs(node.X) == 1:
        supports.append(node)
    if node.Z == 1:
        tip = node
    if node.X == node.Z == 0:
        joint = node
assert len(supports) == 2
load = mp.CreateNewCondition("PointLoadCondition3D1N", 1, [tip.Id], mp.Properties[1])
load.SetValue(SMA.POINT_LOAD, KM.Array3([0., 0., -force]))
mp.CloneTimeStep(1.)
solver = KM.ResidualBasedLinearStrategy(mp, KM.ResidualBasedIncrementalUpdateStaticScheme(),
    KM.ResidualBasedBlockBuilderAndSolver(KM.SkylineLUFactorizationSolver()), True, False, False, False)
solver.Check()
solver.Solve()
for node in supports:
    assert math.isclose(node.GetSolutionStepValue(KM.REACTION_Z), force / 2, rel_tol=1e-7)
# Two-metre fixed-ended beam under a point load at midspan, PL^3/(192 EI).
# Recompute the strong-axis moment from the sharp-corner IPE dimensions.
inertia = (55 * 100**3 - (55 - 4.1) * (100 - 2 * 5.7)**3) / 12e12
deflection = -joint.GetSolutionStepValue(KM.DISPLACEMENT_Z)
assert math.isclose(deflection, force * 2**3 / (192 * young * inertia), rel_tol=1e-7)
print("Joint deflection (m)", deflection)
# The one-metre post shortens by PL/EA relative to its moving base.
shortening = joint.GetSolutionStepValue(KM.DISPLACEMENT_Z) - tip.GetSolutionStepValue(KM.DISPLACEMENT_Z)
assert math.isclose(shortening, force / (young * 990.26e-6), rel_tol=1e-7)
print("Reactions 500 N each, post shortening (m)", shortening)

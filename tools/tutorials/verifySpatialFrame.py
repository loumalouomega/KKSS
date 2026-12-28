"""Five-way joint with fixed X arms and hinged Y arms."""
from pathlib import Path
import json
import math
import sys
import KratosMultiphysics as KM
import KratosMultiphysics.StructuralMechanicsApplication as SMA

mesh = Path(sys.argv[1])
manifest = json.loads(Path(sys.argv[2]).read_text())
model = KM.Model()
mp = model.CreateModelPart("Frame")
mp.ProcessInfo[KM.DOMAIN_SIZE] = 3
mp.SetBufferSize(2)
for var in (KM.DISPLACEMENT, KM.ROTATION, KM.REACTION, KM.REACTION_MOMENT,
            KM.VOLUME_ACCELERATION, SMA.POINT_LOAD):
    mp.AddNodalSolutionStepVariable(var)
KM.ModelPartIO(str(mesh.with_suffix(""))).ReadModelPart(mp)
assert mp.NumberOfNodes() == 11 and mp.NumberOfElements() == 10
young, force = 210e9, 1000.
for part in manifest["parts"]:
    member = mp.GetSubModelPart(part["name"])
    assert member.NumberOfElements() == 2 and member.NumberOfNodes() == 3
    # Verify the exported MDPA itself supplied the releases to Kratos.
    ids = part["member"]
    outer = mp.Nodes[ids["nodeIds"][-1]]
    for i, element_id in enumerate(ids["elementIds"]):
        beam = mp.Elements[element_id]
        dofs = list(beam.GetValue(SMA.CONDENSED_DOF_LIST)) if beam.Has(SMA.CONDENSED_DOF_LIST) else []
        expected = [4., 5.] if outer.Y == -1 else [5.] if outer.Y == 1 else []
        assert dofs == (expected if i == 0 else []), (element_id, dofs)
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
            if abs(node.X) + abs(node.Y) == 1:
                node.Fix(var)
    if abs(node.X) + abs(node.Y) == 1:
        supports.append(node)
    if node.Z == 1:
        tip = node
    if node.X == node.Y == node.Z == 0:
        joint = node
assert len(supports) == 4
load = mp.CreateNewCondition("PointLoadCondition3D1N", 1, [tip.Id], mp.Properties[1])
load.SetValue(SMA.POINT_LOAD, KM.Array3([0., 0., -force]))
mp.CloneTimeStep(1.)
solver = KM.ResidualBasedLinearStrategy(mp, KM.ResidualBasedIncrementalUpdateStaticScheme(),
    KM.ResidualBasedBlockBuilderAndSolver(KM.SkylineLUFactorizationSolver()), True, False, False, False)
solver.Check()
solver.Solve()
for part in manifest["parts"]:
    ids = part["member"]
    beam = mp.Elements[ids["elementIds"][0]]
    if mp.Nodes[ids["nodeIds"][-1]].Z == 1:
        continue
    # CrLinearBeamElement3D2N reports local section forces at 1/4, 1/2
    # and 3/4. Extrapolate the linear moment back to the shared end.
    moments = beam.CalculateOnIntegrationPoints(KM.MOMENT, mp.ProcessInfo)
    shear = beam.CalculateOnIntegrationPoints(KM.FORCE, mp.ProcessInfo)
    start_moment = 2 * moments[0][2] - moments[1][2]
    hinged = bool(ids.get("releases"))
    assert math.isclose(abs(start_moment), 0. if hinged else 200., abs_tol=1e-7), start_moment
    assert math.isclose(abs(shear[1][1]), 100. if hinged else 400., abs_tol=1e-7), shear[1][1]
    print("Member", ids["edgeId"], "local shear (N)", shear[1][1], "joint moment (N m)", start_moment)
# Symmetry prevents joint rotation. For arm length L, each fixed end
# contributes 12EI/L³ and each hinge 3EI/L³ to the vertical stiffness.
for node in supports:
    hinged = abs(node.Y) == 1
    reaction = node.GetSolutionStepValue(KM.REACTION_Z)
    moment = node.GetSolutionStepValue(KM.REACTION_MOMENT_X if hinged else KM.REACTION_MOMENT_Y)
    expected = force * (3 if hinged else 12) / 30
    assert math.isclose(reaction, expected, rel_tol=1e-7), (reaction, expected)
    assert math.isclose(moment, -node.Y * expected if hinged else node.X * expected / 2,
                        rel_tol=1e-7, abs_tol=1e-7), (node.X, moment)
    print("Support", node.Id, "reaction (N)", reaction, "moment (N m)", moment)
inertia = (55 * 100**3 - (55 - 4.1) * (100 - 2 * 5.7)**3) / 12e12
deflection = -joint.GetSolutionStepValue(KM.DISPLACEMENT_Z)
assert math.isclose(deflection, force / (30 * young * inertia), rel_tol=1e-7), deflection
print("Joint deflection (m)", deflection)

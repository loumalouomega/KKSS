"""Static benchmarks for metre-based IPE frames from frameHandoff.mjs."""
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
            KM.VOLUME_ACCELERATION, SMA.POINT_LOAD, SMA.POINT_MOMENT):
    mp.AddNodalSolutionStepVariable(var)
KM.ModelPartIO(str(mesh.with_suffix(""))).ReadModelPart(mp)
two_bay = "--two-bay" in sys.argv[2:]
assert mp.NumberOfNodes() == (11 if two_bay else 7)
assert mp.NumberOfElements() == (10 if two_bay else 6)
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
    fixed = node.Z == 0 if two_bay else abs(node.X) == 1
    for axis in "XYZ":
        for dof, reaction in [("DISPLACEMENT", "REACTION"), ("ROTATION", "REACTION_MOMENT")]:
            var = getattr(KM, dof + "_" + axis)
            node.AddDof(var, getattr(KM, reaction + "_" + axis))
            if fixed:
                node.Fix(var)
    if fixed:
        supports.append(node)
if two_bay:
    assert sorted(n.X for n in supports) == [0, 4, 8]
    span, height = 4., 3.
    # Sharp-corner IPE 100 area from dimensions, independent of the manifest.
    weight = 7850 * 9.81 * (55 * 100 - (55 - 4.1) * (100 - 2 * 5.7)) * 1e-6
    floor = 2000.
    # Consistent nodal loads. End couples on adjacent half-spans cancel.
    for element in mp.Elements:
        a, b = element.GetGeometry()
        length = element.GetGeometry().Length()
        horizontal = a.Z == b.Z
        intensity = element.Properties[KM.DENSITY] * element.Properties[SMA.CROSS_AREA] * 9.81
        if horizontal:
            assert b.X > a.X
            intensity += floor
        couple = intensity * length**2 / 12 if horizontal else 0.
        for node, moment in ((a, couple), (b, -couple)):
            load = mp.CreateNewCondition("PointLoadCondition3D1N", mp.NumberOfConditions() + 1,
                                         [node.Id], element.Properties)
            load.SetValue(SMA.POINT_LOAD, KM.Array3([0., 0., -intensity * length / 2]))
            if moment:
                torque = mp.CreateNewCondition("PointMomentCondition3D1N", mp.NumberOfConditions() + 1,
                                               [node.Id], element.Properties)
                torque.SetValue(SMA.POINT_MOMENT, KM.Array3([0., moment, 0.]))
else:
    tip = next(n for n in mp.Nodes if n.Z == 1)
    joint = next(n for n in mp.Nodes if n.X == n.Z == 0)
    assert len(supports) == 2
    load = mp.CreateNewCondition("PointLoadCondition3D1N", 1, [tip.Id], mp.Properties[1])
    load.SetValue(SMA.POINT_LOAD, KM.Array3([0., 0., -force]))
mp.CloneTimeStep(1.)
solver = KM.ResidualBasedLinearStrategy(mp, KM.ResidualBasedIncrementalUpdateStaticScheme(),
    KM.ResidualBasedBlockBuilderAndSolver(KM.SkylineLUFactorizationSolver()), True, False, False, False)
solver.Check()
solver.Solve()
if two_bay:
    vertical = sum(n.GetSolutionStepValue(KM.REACTION_Z) for n in supports)
    total = weight * (3 * height + 2 * span) + floor * 2 * span
    assert math.isclose(vertical, total, rel_tol=1e-8), (vertical, total)
    print("Vertical reactions (N)", vertical)
    # Symmetry fixes the middle rotation. Neglect axial shortening in the
    # hand calculation. The outer joint shares wL²/12 between 4EI/H and 4EI/L.
    w = weight + floor
    expected = w * span**2 / 24 + w * span**2 / 48 * height / (height + span)
    for node, sign in ((min(supports, key=lambda n: n.X), 1),
                       (max(supports, key=lambda n: n.X), -1)):
        # Take moments about the cut using only the outer half-bay and column.
        moment = (sign * (node.GetSolutionStepValue(KM.REACTION_MOMENT_Y)
                          - height * node.GetSolutionStepValue(KM.REACTION_X))
                  + span / 2 * (node.GetSolutionStepValue(KM.REACTION_Z) - weight * height)
                  - w * span**2 / 8)
        print("Midspan moment (N m)", moment, "hand calculation", expected)
        assert math.isclose(moment, expected, rel_tol=0.01), (moment, expected)
else:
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

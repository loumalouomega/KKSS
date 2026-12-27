"""Axial patch test on the exported CAD beam. Pass the file printed by cadHandoff.mjs."""
from pathlib import Path
import math
import sys
import KratosMultiphysics as KM
import KratosMultiphysics.StructuralMechanicsApplication as SMA

text = Path(sys.argv[1]).read_text()
def block(data, key):
    return data.split("Begin " + key, 1)[1].split("End " + key.split()[0], 1)[0].strip().splitlines()

def members(part, kind):
    return set(map(int,block(text.split("Begin SubModelPart " + part + "\n")[1], "SubModelPart" + kind)))

# Only the added solid is loaded. The tutorial's seed solid is independent.
model = KM.Model()
mp = model.CreateModelPart("Beam")
mp.ProcessInfo[KM.DOMAIN_SIZE] = 3
mp.SetBufferSize(2)
for var in (KM.DISPLACEMENT, KM.REACTION, KM.VOLUME_ACCELERATION, SMA.POINT_LOAD):
    mp.AddNodalSolutionStepVariable(var)
prop = mp.CreateNewProperties(1)
prop[KM.YOUNG_MODULUS] = 210000.
prop[KM.POISSON_RATIO] = 0.
prop[KM.DENSITY] = 7.85e-9
prop[KM.CONSTITUTIVE_LAW] = SMA.LinearElastic3DLaw()
body = members("Body", "Nodes")
fixed = members("FixedEnd", "Nodes")
loaded = members("LoadFace", "Nodes")
assert fixed and loaded and (fixed | loaded) <= body
for line in block(text, "Nodes"):
    i, *xyz = line.split()
    if int(i) not in body:
        continue
    n = mp.CreateNewNode(int(i), *map(float, xyz))
    for axis in "XYZ":
        var = getattr(KM, "DISPLACEMENT_" + axis)
        n.AddDof(var, getattr(KM, "REACTION_" + axis))
        if n.Id in fixed:
            n.Fix(var)
elements = members("Body", "Elements")
for line in block(text, "Elements Element3D4N"):
    i, _, *nodes = map(int,line.split())
    if i in elements:
        mp.CreateNewElement("SmallDisplacementElement3D4N",i,nodes,prop)
# Uniform 1 MPa on the 10 x 10 end. Integrate the constant traction on each triangle.
faces = members("LoadFace", "Conditions")
for line in block(text, "Conditions SurfaceCondition3D3N"):
    i, _, *nodes = map(int,line.split())
    if i in faces:
        condition = mp.CreateNewCondition("SurfaceLoadCondition3D3N",i,nodes,prop)
        condition.SetValue(SMA.SURFACE_LOAD, KM.Array3([1.,0.,0.]))
assert math.isclose(sum(el.GetGeometry().Volume() for el in mp.Elements),10000.,abs_tol=1e-5)
mp.CloneTimeStep(1.)
solver = KM.ResidualBasedLinearStrategy(mp,KM.ResidualBasedIncrementalUpdateStaticScheme(),
    KM.ResidualBasedBlockBuilderAndSolver(KM.SkylineLUFactorizationSolver()), True, False, False, False)
solver.Check()
solver.Solve()
reaction = sum(mp.GetNode(i).GetSolutionStepValue(KM.REACTION_X) for i in fixed)
tip = [mp.GetNode(i).GetSolutionStepValue(KM.DISPLACEMENT_X) for i in loaded]
assert math.isclose(reaction,-100,abs_tol=1e-6)
assert all(math.isclose(v,100/210000,rel_tol=1e-6) for v in tip)
print("Axial reaction (N)",reaction,"end displacement (mm)",max(tip))

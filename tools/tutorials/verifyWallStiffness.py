"""Measure the small-displacement stiffness of the Mok FSI wall in isolation."""
import argparse
import json
import math
import shutil
import tempfile
from contextlib import chdir
from importlib.metadata import version
from pathlib import Path

from verifyInterface import CASE, wall

HEIGHT = .25
WIDTH = .005
FORCE = .001  # N, distributed along the top edge


def reference(material):
    # Unit depth is the plane-stress thickness, the 5 mm wall width bends in-plane.
    inertia = material['THICKNESS'] * WIDTH**3 / 12
    return 3 * material['YOUNG_MODULUS'] * inertia / HEIGHT**3


def measure(grid, material):
    import KratosMultiphysics as K
    import KratosMultiphysics.StructuralMechanicsApplication as S

    K.Logger.GetDefaultOutput().SetSeverity(K.Logger.Severity.WARNING)
    model = K.Model()
    part = model.CreateModelPart('Structure')
    part.ProcessInfo[K.DOMAIN_SIZE] = 2
    for variable in (K.DISPLACEMENT, K.REACTION, K.VOLUME_ACCELERATION):
        part.AddNodalSolutionStepVariable(variable)
    with tempfile.TemporaryDirectory() as folder, chdir(folder):
        source = Path('mesh_Structural.mdpa')
        if grid is None:
            shutil.copyfile(CASE / source, source)
        else:
            wall(*grid)
        source.write_text(source.read_text().replace('TotalLagrangianElement2D3N', 'SmallDisplacementElement2D3N'))
        K.ModelPartIO('mesh_Structural').ReadModelPart(part)

    props = part.Properties[0]
    props[K.CONSTITUTIVE_LAW] = S.LinearElasticPlaneStress2DLaw()
    for name in ('YOUNG_MODULUS', 'POISSON_RATIO', 'THICKNESS', 'DENSITY'):
        props[getattr(K, name)] = material[name]
    for node in part.Nodes:
        node.AddDof(K.DISPLACEMENT_X, K.REACTION_X)
        node.AddDof(K.DISPLACEMENT_Y, K.REACTION_Y)
        node.AddDof(K.DISPLACEMENT_Z, K.REACTION_Z)
    foot = part.GetSubModelPart('Fixed')
    for node in foot.Nodes:
        node.Fix(K.DISPLACEMENT_X)
        node.Fix(K.DISPLACEMENT_Y)

    top = []
    for edge in part.GetSubModelPart('Interface').Conditions:
        geometry = edge.GetGeometry()
        a, b = geometry[0], geometry[1]
        if math.isclose(a.Y, HEIGHT) and math.isclose(b.Y, HEIGHT):
            edge.SetValue(S.LINE_LOAD, K.Array3([FORCE / WIDTH, 0., 0.]))
            top.append((a, b, abs(b.X - a.X)))

    if not math.isclose(math.fsum(length for _, _, length in top), WIDTH):
        raise ValueError('Expected line loads across the complete 5 mm top edge')
    part.CloneTimeStep(1.)
    solver = K.ResidualBasedLinearStrategy(part, K.ResidualBasedIncrementalUpdateStaticScheme(),
        K.ResidualBasedBlockBuilderAndSolver(K.SkylineLUFactorizationSolver()), True, False, False, False)
    solver.Check()
    solver.Solve()
    # Integrate the linear displacement on each segment with the trapezoid rule.
    displacement = math.fsum(
        length * (a.GetSolutionStepValue(K.DISPLACEMENT_X) + b.GetSolutionStepValue(K.DISPLACEMENT_X)) / 2
        for a, b, length in top
    ) / WIDTH
    reaction = math.fsum(n.GetSolutionStepValue(K.REACTION_X) for n in foot.Nodes)
    moment = math.fsum((n.X - .5) * n.GetSolutionStepValue(K.REACTION_Y) for n in foot.Nodes)
    return dict(triangles=part.NumberOfElements(), displacement_m=displacement,
                stiffness_N_per_m=FORCE / displacement, reaction_N=reaction, moment_Nm=moment)


GRIDS = [(3, 50), (6, 100), (12, 200), (24, 400)]


def assess(matching, levels, beam):
    if len(levels) != len(GRIDS):
        raise ValueError('Incomplete wall refinement series')
    stiffness = [row['stiffness_N_per_m'] for row in levels]
    target = matching['stiffness_N_per_m']
    rows = [matching, *levels]
    return {
        'force_balance': all(math.isclose(r['reaction_N'], -FORCE, rel_tol=1e-5) for r in rows),
        'moment_balance': all(math.isclose(r['moment_Nm'], HEIGHT * FORCE, rel_tol=1e-5) for r in rows),
        'mesh_sizes': all(r['triangles'] == 2 * nx * ny for r, (nx, ny) in zip(levels, GRIDS)),
        'decreasing_stiffness': all(a > b for a, b in zip(stiffness, stiffness[1:])),
        'matching_bracketed': stiffness[1] > target > stiffness[2],
        'refined_gap': abs(stiffness[1] - target) < .15 * target,
        'beam_limit': math.isclose(stiffness[-1], beam, rel_tol=.03),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--report', type=Path)
    args = parser.parse_args()
    material = json.loads((CASE / 'StructuralMaterials.json').read_text())['properties'][0]['Material']
    if material['constitutive_law']['name'] != 'LinearElasticPlaneStress2DLaw':
        raise ValueError('Expected the Mok plane-stress material')
    variables = material['Variables']
    beam = reference(variables)
    matching = measure(None, variables)
    levels = [dict(grid=grid, **measure(grid, variables)) for grid in GRIDS]
    checks = assess(matching, levels, beam)
    report = dict(kratos=version('KratosMultiphysics'), load_N=FORCE, beam_N_per_m=beam,
                  matching=matching, levels=levels, checks=checks)
    text = json.dumps(report, indent=2, allow_nan=False)
    print(text)
    if args.report:
        args.report.write_text(text + '\n')
    failures = [key for key, passed in checks.items() if not passed]
    if failures:
        raise SystemExit('Wall stiffness failed: ' + ', '.join(failures))


if __name__ == '__main__':
    main()

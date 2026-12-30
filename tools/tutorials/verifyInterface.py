"""Audit load transfer in one Mok FSI step with nonmatching interface meshes."""

import argparse
import itertools
import json
import math
import tempfile
from importlib.metadata import version
from pathlib import Path

CASE = Path(__file__).resolve().parents[2] / 'doc/public/examples/tutorials/fsi'


def refine_interior(nodes, elements, boundary):
    """Bisect every interior edge once, keeping the oriented boundary segments intact."""
    refined = []
    midpoints = {tuple(sorted(edge)): None for edge in boundary}

    def midpoint(i, j):
        edge = tuple(sorted((i, j)))
        if edge not in midpoints:
            nodes.append(tuple((a + b) / 2 for a, b in zip(nodes[i - 1], nodes[j - 1])))
            midpoints[edge] = len(nodes)
        return midpoints[edge]

    for a, b, c in elements:
        ab, bc, ca = midpoint(a, b), midpoint(b, c), midpoint(c, a)
        if ab and bc and ca:
            refined.extend([(a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca)])
            continue
        # Rotate without reversing orientation so AB is a boundary edge.
        while ab:
            a, b, c = b, c, a
            ab, bc, ca = bc, ca, ab
        if bc and ca:
            refined.extend([(a, b, bc), (a, bc, ca), (ca, bc, c)])
        elif bc:
            refined.extend([(a, b, bc), (a, bc, c)])
        elif ca:
            refined.extend([(a, b, ca), (ca, b, c)])
        else:
            refined.append((a, b, c))
    return refined


def wall_mesh(nx, ny, left, thickness, interior_levels):
    """Build a rectangular solid clamped at its foot and wet on its other three sides."""
    width = nx + 1
    nodes = [(left + thickness * i / nx, 0.25 * j / ny) for j in range(ny + 1) for i in range(width)]
    elements = []
    for j in range(ny):
        for i in range(nx):
            a = 1 + j * width + i
            b = a + width
            elements.extend([(a, a + 1, b + 1), (a, b + 1, b)])
    fixed = list(range(1, width + 1))
    interface = (
        [1 + j * width for j in range(ny)]
        + list(range(ny * width + 1, len(nodes) + 1))
        + [j * width for j in range(ny, 0, -1)]
    )
    edges = list(itertools.pairwise(fixed)) + list(itertools.pairwise(interface))
    for _ in range(interior_levels):
        elements = refine_interior(nodes, elements, edges)
    return nodes, elements, fixed, interface, edges


def wall(nx=3, ny=50, left=0.5, thickness=0.005, *, interior_levels=0):
    nodes, elements, fixed, interface, edges = wall_mesh(nx, ny, left, thickness, interior_levels)
    lines = ['Begin Properties 0', 'End Properties', 'Begin Nodes']
    lines.extend(f'{i} {x} {y} 0' for i, (x, y) in enumerate(nodes, 1))
    lines += ['End Nodes', 'Begin Elements TotalLagrangianElement2D3N']
    lines.extend(f'{i} 0 {a} {b} {c}' for i, (a, b, c) in enumerate(elements, 1))
    lines += ['End Elements', 'Begin Conditions LineLoadCondition2D2N']
    lines.extend(f'{i} 0 {a} {b}' for i, (a, b) in enumerate(edges, 1))
    lines += ['End Conditions']
    for name, ids, kind, entities in [
        ('Structure', range(1, len(nodes) + 1), 'Elements', range(1, len(elements) + 1)),
        ('Fixed', fixed, 'Conditions', range(1, nx + 1)),
        ('Interface', interface, 'Conditions', range(nx + 1, len(edges) + 1)),
    ]:
        lines += [
            f'Begin SubModelPart {name}',
            'Begin SubModelPartNodes',
            *map(str, ids),
            'End SubModelPartNodes',
            f'Begin SubModelPart{kind}',
            *map(str, entities),
            f'End SubModelPart{kind}',
            'End SubModelPart',
        ]
    Path('mesh_Structural.mdpa').write_text('\n'.join(lines) + '\n')


def totals(rows):
    # Reference moment about the left foot. The first step starts from rest.
    force_x, force_y, moment, work = [], [], [], []
    for x, y, fx, fy, ux, uy in rows:
        force_x.append(fx)
        force_y.append(fy)
        moment.append((x - 0.5) * fy - y * fx)
        work.append(ux * fx + uy * fy)
    return {
        'fx': math.fsum(force_x),
        'fy': math.fsum(force_y),
        'moment': math.fsum(moment),
        'work': math.fsum(work),
    }


def errors(fluid, solid):
    """Residuals after action/reaction cancellation, relative to the fluid side."""
    if not all(math.isfinite(x) for side in (fluid, solid) for x in side.values()):
        raise ValueError('Non-finite interface data')

    def relative(residual, scale):
        # The first predictor has exactly zero displacement on both sides.
        if scale == 0:
            return 0.0 if residual == 0 else 1.0
        return abs(residual / scale)

    return {
        'force': relative(
            math.hypot(fluid['fx'] + solid['fx'], fluid['fy'] + solid['fy']), math.hypot(fluid['fx'], fluid['fy'])
        ),
        'moment': relative(fluid['moment'] + solid['moment'], fluid['moment']),
        'work': relative(fluid['work'] + solid['work'], fluid['work']),
    }


def audit(records):
    if not records:
        raise ValueError('No load transfers recorded')
    for record in records:
        for method in ('native', 'transpose'):
            record[method + '_errors'] = errors(record['fluid'], record[method])
    # Require nontrivial loads and motion as well as conservation.
    checks = {
        'loaded': any(math.hypot(r['fluid']['fx'], r['fluid']['fy']) > 1e-6 for r in records),
        'moment_excited': any(abs(r['fluid']['moment']) > 1e-8 for r in records),
        'work_excited': any(abs(r['fluid']['work']) > 1e-14 for r in records),
    }
    for key in ('force', 'moment', 'work'):
        checks[key] = all(r['transpose_errors'][key] <= 1e-7 for r in records)
    return checks


def solve(params, transpose=True, observe=None):
    import KratosMultiphysics as K
    import KratosMultiphysics.StructuralMechanicsApplication as S
    from KratosMultiphysics.FSIApplication.fsi_analysis import FsiAnalysis
    from KratosMultiphysics.FSIApplication.partitioned_fsi_base_solver import (
        PartitionedFSIBaseSolver,
    )

    K.Logger.GetDefaultOutput().SetSeverity(K.Logger.Severity.WARNING)
    records = []

    class Solver(PartitionedFSIBaseSolver):
        def _SolveStructure(self):
            fluid = self._GetFluidPositiveInterfaceSubmodelPart()
            solid = self._GetStructureInterfaceSubmodelPart()
            source = self._GetFSICouplingInterfaceStructure().GetInterfaceModelPart()
            target = self._GetFSICouplingInterfaceFluidPositive().GetInterfaceModelPart()

            # Compare the same trial fields, before the next structure solve changes them.
            def sample(part, force, interface, motion):
                for node in part.Nodes:
                    f = node.GetSolutionStepValue(force)
                    u = interface.Nodes[node.Id].GetSolutionStepValue(motion)
                    yield node.X0, node.Y0, f[0], f[1], u[0], u[1]

            def solid_totals():
                return totals(sample(solid, S.POINT_LOAD, source, K.RELAXED_DISPLACEMENT))

            loads = totals(sample(fluid, K.REACTION, target, K.MESH_DISPLACEMENT))
            # Reproduce the standard traction-to-point conversion for diagnostics only.
            K.VariableRedistributionUtility.ConvertDistributedValuesToPoint(
                solid, solid.Conditions, self._GetTractionVariable(), S.POINT_LOAD
            )
            native = solid_totals()
            # Apply -H^T to nodal reactions using the displacement mapper H.
            # Nonhistorical scratch variables keep the solver's trial fields intact.
            for node in fluid.Nodes:
                target.Nodes[node.Id].SetValue(K.REACTION, node.GetSolutionStepValue(K.REACTION))
            flags = (
                K.Mapper.USE_TRANSPOSE
                | K.Mapper.SWAP_SIGN
                | K.Mapper.FROM_NON_HISTORICAL
                | K.Mapper.TO_NON_HISTORICAL
            )
            self._GetStructureToFluidPositiveInterfaceMapper().InverseMap(S.POINT_LOAD, K.REACTION, flags)
            for node in solid.Nodes:
                node.SetSolutionStepValue(S.POINT_LOAD, source.Nodes[node.Id].GetValue(S.POINT_LOAD))
            records.append({'fluid': loads, 'native': native, 'transpose': solid_totals()})
            if not self.structure_solver.SolveSolutionStep():
                raise RuntimeError('Structure failed to converge')

    class Analysis(FsiAnalysis):
        def _CreateSolver(self):
            solver = Solver if transpose else PartitionedFSIBaseSolver
            return solver(self.model, self.project_parameters['solver_settings'])

        def SolveSolutionStep(self):
            if not super().SolveSolutionStep():
                raise RuntimeError('Coupling failed to converge')
            return True

        def FinalizeSolutionStep(self):
            super().FinalizeSolutionStep()
            if observe:
                observe(self.time, self.model, K)

    model = K.Model()
    stage = Analysis(model, K.Parameters(json.dumps(params)))
    stage.Run()
    return model, stage.time, records


def run():
    import KratosMultiphysics as K

    for name in ['mesh_Fluid.mdpa', 'FluidMaterials.json', 'StructuralMaterials.json']:
        Path(name).write_bytes((CASE / name).read_bytes())
    wall()
    params = json.loads((CASE / 'ProjectParameters.json').read_text())
    params['problem_data']['end_time'] = 0.05
    params['output_processes'] = {}

    model, time, records = solve(params)
    parts = [model[name] for name in ('FluidModelPart.Interface', 'Structure.Interface')]
    counts = [part.NumberOfNodes() for part in parts]
    if counts != [254, 104] or any(
        part.ProcessInfo[K.STEP] != 1 or not math.isclose(part.ProcessInfo[K.TIME], 0.05) for part in parts
    ):
        raise ValueError('Expected one 0.05 s Mok step with 254 fluid and 104 solid interface nodes')
    return {
        'kratos': version('KratosMultiphysics'),
        'fluid_nodes': counts[0],
        'solid_nodes': counts[1],
        'time_s': time,
        'checks': audit(records),
        'iterations': records,
    }


def main():
    from contextlib import chdir

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--report', type=Path, help='Save the per-iteration balance report as JSON')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as folder, chdir(folder):
        report = run()
    text = json.dumps(report, indent=2, allow_nan=False)
    print(text)
    if args.report:
        args.report.write_text(text + '\n', encoding='utf-8')
    failures = [name for name, ok in report['checks'].items() if not ok]
    if failures:
        raise SystemExit('FSI balance failed: ' + ', '.join(failures))


if __name__ == '__main__':
    main()

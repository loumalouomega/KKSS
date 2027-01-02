"""Solver-free self-test of verify.py: synthetic ASCII VTK results that satisfy each single-physics check, then the negative
controls that must break exactly one check each. Run by test/verifyControls.test.ts; needs no Kratos."""
import importlib.metadata
import json
import math
import pathlib
import sys
import tempfile
from collections import Counter

importlib.metadata.version = lambda name: 'selftest'   # verify() records the Kratos version; there is none here
sys.path.insert(0, str(pathlib.Path(__file__).parent))
import verify  # noqa: E402
import cavity  # noqa: E402
import verifyWall  # noqa: E402
import verifyPipe  # noqa: E402
import verifyPipeTee  # noqa: E402
import verifyInterface  # noqa: E402
import verifyTip  # noqa: E402
import verifyMok  # noqa: E402
import verifyWallStiffness  # noqa: E402


def write_vtk(path, points, cells, fields):
    lines = ['# vtk DataFile Version 3.0', 'synthetic', 'ASCII', 'DATASET UNSTRUCTURED_GRID', f'POINTS {len(points)} float']
    lines += [' '.join(repr(c) for c in p) for p in points]
    lines += [f'CELLS {len(cells)} {sum(len(c) + 1 for c in cells)}']
    lines += [' '.join(str(x) for x in [len(c), *c]) for c in cells]
    lines += [f'POINT_DATA {len(points)}', f'FIELD FieldData {len(fields)}']
    for name, rows in fields.items():
        lines.append(f'{name} {len(rows[0])} {len(rows)} float')
        lines += [' '.join(repr(float(v)) for v in row) for row in rows]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text('\n'.join(lines) + '\n')


def case_dir(root, name, end_time=1.0):
    d = root / name
    (d / 'vtk_output').mkdir(parents=True)
    (d / 'ProjectParameters.json').write_text(json.dumps({'problem_data': {'end_time': end_time}}))
    return d


def grid(nx, ny, w, h):
    pts = [[w * i / nx, h * j / ny, 0.0] for j in range(ny + 1) for i in range(nx + 1)]
    tris = []
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            tris += [[a, a + 1, a + nx + 2], [a, a + nx + 2, a + nx + 1]]
    return pts, tris


def structural(root):
    d = case_dir(root, 'structural')
    pts, tris = grid(2, 2, 0.018, 0.004)
    reference_m = (0.1 * 4 * 18**4) / (8 * 210000 * (4 * 5**3 / 12)) / 1000
    disp = [[0.0, 0.0, 0.0] for _ in pts]
    disp[-1][2] = reference_m
    write_vtk(d / 'vtk_output' / 'Structure_0_1.vtk', pts, tris, {'DISPLACEMENT': disp, 'VON_MISES_STRESS': [[1.0] for _ in pts]})
    return d


def thermal(root):
    d = case_dir(root, 'thermal')
    pts, tris = grid(4, 2, 1.0, 1.0)
    write_vtk(d / 'vtk_output' / 'T_0_1.vtk', pts, tris, {'TEMPERATURE': [[300 + 100 * p[0]] for p in pts]})
    return d


def potential(root):
    d = case_dir(root, 'potential-flow')
    pts, tris = grid(4, 2, 1.0, 1.0)
    write_vtk(d / 'vtk_output' / 'P_0_1.vtk', pts, tris, {'VELOCITY_POTENTIAL': [[10.2 * p[0]] for p in pts]})
    return d


def shallow(root):
    d = case_dir(root, 'shallow-water')
    pts, tris = grid(4, 4, 2.0, 2.0)
    write_vtk(d / 'vtk_output' / 'S_0_1.vtk', pts, tris, {'HEIGHT': [[1.0] for _ in pts], 'MOMENTUM': [[0.0, 0.0, 0.0] for _ in pts]})
    return d


def fluid(root):
    d = case_dir(root, 'fluid')
    width, height, cx, cy, radius, inlet = 0.2, 0.1, 0.05, 0.05, 0.01, 1.0
    pts, tris = grid(40, 20, width, height)
    pts += [[cx + radius * math.cos(2 * math.pi * k / 32), cy + radius * math.sin(2 * math.pi * k / 32), 0.0] for k in range(32)]
    velocity, pressure = [], []
    for x, y, _ in pts:
        near = math.hypot(x - cx, y - cy) <= radius + 0.0015
        wake = cx + 1.5 * radius <= x <= cx + 5 * radius and abs(y - cy) <= 0.35 * radius
        velocity.append([0.0, 0.0, 0.0] if near else [inlet - (0.1 if wake else 0.0), 0.0, 0.0])
        pressure.append([width - x])
    write_vtk(d / 'vtk_output' / 'F_0_1.vtk', pts, tris, {'VELOCITY': velocity, 'PRESSURE': pressure})
    (d / 'recipe.json').write_text(json.dumps({
        'obstacle': {'widthMm': width * 1000, 'heightMm': height * 1000, 'centerMm': [cx * 1000, cy * 1000], 'radiusMm': radius * 1000},
        'assignments': [{'conditionId': 'inlet', 'values': {'modulus': inlet}}],
        'materials': [{'values': {'DENSITY': 1000.0, 'DYNAMIC_VISCOSITY': 1.0}}]}))
    (d / 'mesh_case.mdpa').write_text(''.join(f'Begin SubModelPart {n}\nEnd SubModelPart\n' for n in ('Domain', 'Inlet', 'Outlet', 'Walls', 'Obstacle')))
    return d


def buoyancy(root):
    d = case_dir(root, 'buoyancy-cavity', end_time=150.0)
    pts, tris = grid(50, 10, 0.05, 0.05)
    # Boundary-layer profile with wall gradient ~= Nu * dT/dx target of the
    # Davis-scaled expectation (mirrored exponentials, rate chosen for it).
    def prof(u):
        import math as _m
        k = 16.7
        h = lambda t: 0.5 * (1 - _m.exp(-k * t)) / (1 - _m.exp(-k * 0.5))
        return h(u) if u <= 0.5 else 1 - h(1 - u)
    temps = [[350 - 56.85 * prof(p[0] / 0.05)] for p in pts]
    vel = [[0.05, 0.0, 0.0] for _ in pts]
    for f in range(1, 201):
        write_vtk(d / 'vtk_output' / f'ThermalModelPart_0_{f}.vtk', pts, tris, {'TEMPERATURE': temps, 'VELOCITY': vel})
    # The verifier's wall-flux recovery reads the wall edge as the triangle's
    # first edge (the generated meshes order them so); rotate synthetic
    # wall triangles to match.
    def wall_first(tri):
        on = [n for n in tri if abs(pts[n][0]) < 1e-12 or abs(pts[n][0] - 0.05) < 1e-12]
        if len(on) != 2:
            return tri
        rest = [n for n in tri if n not in on]
        return [on[0], on[1], rest[0]]
    mdpa = ['Begin Elements Element2D3N']
    mdpa += [f'{i + 1} 0 {a + 1} {b + 1} {c + 1}' for i, (a, b, c) in enumerate(map(wall_first, tris))]
    mdpa.append('End Elements')
    (d / 'mesh.mdpa').write_text('\n'.join(mdpa) + '\n')
    return d


def conjugate(root):
    d = case_dir(root, 'conjugate-channel', end_time=60.0)
    fpts, ftris = grid(20, 6, 1.0, 0.3)
    ftemps = [[300 + 25 * math.exp(-p[1] / 0.03)] for p in fpts]
    fvel = [[0.1, 0.0, 0.0] for _ in fpts]
    fpres = [[0.0] for _ in fpts]
    spts, stris = grid(20, 2, 1.0, 0.1)
    spts = [[x, y - 0.1, z] for x, y, z in spts]
    stemps = [[335 + 150 * p[1]] for p in spts]
    for f in range(1, 4):
        write_vtk(d / 'vtk_output' / f'FluidModelPart_0_{f}.vtk', fpts, ftris, {'TEMPERATURE': ftemps, 'VELOCITY': fvel, 'PRESSURE': fpres})
        write_vtk(d / 'vtk_output' / f'ThermalModelPart_0_{f}.vtk', spts, stris, {'TEMPERATURE': stemps})
    (d / 'solver.log').write_text('Converged in 2 iterations.\n' * 3)
    return d


def shake(root):
    d = case_dir(root, 'shake-table')
    spec = {'frequencyMinHz': 1070, 'frequencyMaxHz': 16049, 'frequencyPoints': 30,
            'fVerticalHz': 12831.106651663093, 'lengthMm': 18, 'widthMm': 4, 'heightMm': 5, 'amplitudeG': 1}
    beta = 4.961e-07
    (d / 'recipe.json').write_text(json.dumps({'shakeTable': spec, 'problem': {'rayleighBeta': beta}}))
    eig = [(2 * math.pi * f) ** 2 for f in (10000.0, spec['fVerticalHz'], 20000.0)]
    (d / 'solver.log').write_text('Eigenvalues = [' + ', '.join(repr(x) for x in eig) + ']\n')
    length, width, height = spec['lengthMm'] / 1000, spec['widthMm'] / 1000, spec['heightMm'] / 1000
    young, density, accel = 210000000000.0, 7850.0, spec['amplitudeG'] * 9.80665
    uniform_load = density * (width * height) * accel
    inertia = width * height ** 3 / 12
    static = uniform_load * length ** 4 / (8 * young * inertia)
    omega2 = 2 * math.pi * spec['fVerticalHz']
    expected_amp = 1 / (beta * omega2)
    step_hz = (spec['frequencyMaxHz'] - spec['frequencyMinHz']) / (spec['frequencyPoints'] - 1)
    pts, tris = grid(2, 1, 0.018, 0.004)
    for i in range(spec['frequencyPoints']):
        hz = spec['frequencyMinHz'] + (i + 1) * step_hz
        amp = static * (1 + (expected_amp - 1) * math.exp(-((hz - spec['fVerticalHz']) / 900) ** 2))
        disp = [[0.0, 0.0, 0.0] for _ in pts]
        disp[0][2] = amp
        write_vtk(d / 'vtk_output_harmonic' / f'H_0_{i + 1}.vtk', pts, tris, {'DISPLACEMENT': disp})
    return d


def rans(root):
    d = case_dir(root, 'rans')
    width, height, cx, cy, radius, inlet = 2.0, 0.6, 0.5, 0.3, 0.06, 1.0
    density, viscosity = 1.204, 1.825e-05
    nu = viscosity / density
    pts, tris = grid(40, 12, width, height)
    pts += [[cx + radius * math.cos(2 * math.pi * k / 32), cy + radius * math.sin(2 * math.pi * k / 32), 0.0] for k in range(32)]
    velocity, pressure = [], []
    for x, y, _ in pts:
        if x == 0.0:
            velocity.append([inlet, 0.0, 0.0])
        elif math.hypot(x - cx, y - cy) <= radius + 0.0015:
            velocity.append([0.0, 0.0, 0.0])
        elif cx + 1.5 * radius <= x <= cx + 5 * radius and abs(y - cy) <= 0.35 * radius:
            velocity.append([0.9, 0.0, 0.0])
        else:
            velocity.append([inlet, 0.0, 0.0])
        # Linear pressure drop sized so the momentum balance predicts the
        # synthetic drag (0.18 N/m): (in_p - out_p) * height = 0.3 * 0.6.
        pressure.append([0.3 * (1 - x / width)])
    # Shoulder stations: boost the nearest interior node's speed so the
    # reconstructed y+ lands mid-log-layer (~100) at every station.
    wall_ids = [i for i, xyz in enumerate(pts) if abs(math.hypot(xyz[0] - cx, xyz[1] - cy) - radius) <= 1e-6]
    for i in wall_ids:
        ang = abs(math.degrees(math.atan2(pts[i][1] - cy, pts[i][0] - cx)))
        if not 45 < ang < 135:
            continue
        x, y = pts[i][0], pts[i][1]
        j = min((k for k in range(len(pts)) if math.hypot(pts[k][0] - cx, pts[k][1] - cy) - radius > 0.001),
                key=lambda k: math.hypot(pts[k][0] - x, pts[k][1] - y))
        h = math.hypot(pts[j][0] - x, pts[j][1] - y)
        velocity[j] = [100.0 ** 2 * nu / h, 0.0, 0.0]
    fields = {'VELOCITY': velocity, 'PRESSURE': pressure,
              'TURBULENT_KINETIC_ENERGY': [[0.01] for _ in pts],
              'TURBULENT_VISCOSITY': [[0.001] for _ in pts],
              'RANS_Y_PLUS': [[100.0] for _ in pts]}
    write_vtk(d / 'vtk_output' / 'R_0_1.vtk', pts, tris, fields)
    (d / 'recipe.json').write_text(json.dumps({
        'obstacle': {'widthMm': width * 1000, 'heightMm': height * 1000, 'centerMm': [cx * 1000, cy * 1000], 'radiusMm': radius * 1000},
        'assignments': [{'conditionId': 'inlet', 'values': {'modulus': inlet}}],
        'materials': [{'smpPath': 'Domain', 'values': {'DENSITY': density, 'DYNAMIC_VISCOSITY': viscosity}}]}))
    (d / 'mesh_case.mdpa').write_text(''.join(f'Begin SubModelPart {n}\nEnd SubModelPart\n' for n in ('Domain', 'Inlet', 'Outlet', 'Walls', 'Obstacle')))
    (d / 'FluidModelPart_drag.dat').write_text(''.join(f'{0.1 * (i + 1)} 0.18 0.0\n' for i in range(10)))
    return d


def wind_tunnel(root):
    d = case_dir(root, 'wind-tunnel')
    radius, speed, density, viscosity = 0.4, 10.0, 1.204, 1.825e-05
    nu = viscosity / density
    planned_yplus = 110.14209063383704
    (d / 'recipe.json').write_text(json.dumps({
        'plan': {'body': {'size': [0.8, 0.8, 0.8], 'frontalArea': 0.50209},
                 'flow': {'speed': speed, 'density': density, 'viscosity': viscosity}},
        'report': {'firstLayer': {'yPlus': planned_yplus}}}))
    # Fibonacci sphere (wall stations) plus a 1.02x shell (the nearest
    # interior row the y+ reconstruction reads), then a coarse box grid for
    # the far field; inlet/outlet planes are triangulated box faces, which
    # is all _face_flux reads from the cells.
    dirs = []
    for k in range(800):
        z = 1 - 2 * (k + 0.5) / 800
        r = math.sqrt(max(0.0, 1 - z * z))
        th = k * 2.399963
        dirs.append((r * math.cos(th), r * math.sin(th), z))
    pts = [[radius * a, radius * b, radius * c] for a, b, c in dirs]
    pts += [[1.02 * radius * a, 1.02 * radius * b, 1.02 * radius * c] for a, b, c in dirs]
    shell_h = 0.02 * radius
    shell_speed = planned_yplus ** 2 * nu / shell_h
    velocity = [[0.0, 0.0, 0.0] for _ in dirs] + [[shell_speed, 0.0, 0.0] for _ in dirs]
    xs = [-2.0 + 0.5 * i for i in range(9)]
    ys = [-1.0 + 0.5 * i for i in range(5)]
    box_index = {}
    for x in xs:
        for y in ys:
            for z in ys:
                box_index[(x, y, z)] = len(pts)
                pts.append([x, y, z])
                velocity.append([speed, 0.0, 0.0])
    cells = []
    for x in (xs[0], xs[-1]):
        for i in range(len(ys) - 1):
            for j in range(len(ys) - 1):
                a = box_index[(x, ys[i], ys[j])]
                b = box_index[(x, ys[i + 1], ys[j])]
                c = box_index[(x, ys[i + 1], ys[j + 1])]
                e = box_index[(x, ys[i], ys[j + 1])]
                cells += [[a, b, c], [a, c, e]]
    fields = {'VELOCITY': velocity, 'PRESSURE': [[0.0] for _ in pts],
              'TURBULENT_KINETIC_ENERGY': [[0.01] for _ in pts], 'TURBULENT_VISCOSITY': [[0.001] for _ in pts]}
    write_vtk(d / 'vtk_output' / 'W_0_1.vtk', pts, cells, fields)
    (d / 'FluidModelPart_drag.dat').write_text(''.join(f'{0.1 * (i + 1)} 30.0 0.0 0.0\n' for i in range(10)))
    return d


def coupled(root, case):
    d = case_dir(root, case, end_time=0.1)
    width = 2.0
    # Box points; the only cells are the triangulated inlet/outlet planes
    # (all _face_flux reads), with a static mesh so the ALE volume change is
    # zero and the uniform velocity balances the fluxes exactly.
    xs, ys = [0.0, 1.0, width], [0.0, 0.25, 0.5]
    pts, index = [], {}
    for x in xs:
        for y in ys:
            for z in ys:
                index[(x, y, z)] = len(pts)
                pts.append([x, y, z])
    cells = []
    for x in (0.0, width):
        for i in range(len(ys) - 1):
            for j in range(len(ys) - 1):
                a = index[(x, ys[i], ys[j])]
                b = index[(x, ys[i + 1], ys[j])]
                c = index[(x, ys[i + 1], ys[j + 1])]
                e = index[(x, ys[i], ys[j + 1])]
                cells += [[a, b, c], [a, c, e]]
    fluid_fields = {'VELOCITY': [[1.0, 0.0, 0.0] for _ in pts], 'PRESSURE': [[0.0] for _ in pts],
                    'MESH_DISPLACEMENT': [[0.0, 0.0, 0.0] for _ in pts]}
    spts, stris = grid(4, 2, width, 0.5)
    sdisp = [[0.0, 0.0, 0.0] for _ in spts]
    sdisp[0][2] = 0.001
    for f in range(1, 3):
        write_vtk(d / 'vtk_output' / f'FluidModelPart_0_{f}.vtk', pts, cells, fluid_fields)
        write_vtk(d / 'vtk_output' / f'Structure_0_{f}.vtk', spts, stris, {'DISPLACEMENT': sdisp})
    (d / 'recipe.json').write_text(json.dumps({
        'coupled': {'widthMm': width * 1000},
        'assignments': [{'conditionId': 'f_inlet', 'values': {'modulus': 1.0}}]}))
    if case == 'cosim':
        (d / 'ProjectParametersCoSim.json').write_text(json.dumps({'problem_data': {'end_time': 0.1}, 'solver_settings': {}}))
        (d / 'ProjectParametersCFD.json').write_text(json.dumps(
            {'solver_settings': {'fluid_solver_settings': {'time_stepping': {'time_step': 0.05}}}}))
    else:
        (d / 'ProjectParameters.json').write_text(json.dumps(
            {'problem_data': {'end_time': 0.1},
             'solver_settings': {'fluid_solver_settings': {'time_stepping': {'time_step': 0.05}}}}))
    (d / 'kkss-convergence-v2.jsonl').write_text(
        '{"event": "step", "nonlinearIteration": 1, "converged": true, "solverStepResult": true}\n' * 2)
    return d


def fsi(root):
    return coupled(root, 'fsi')


def cosim(root):
    return coupled(root, 'cosim')


def mok(root):
    d = case_dir(root, 'fsi-mok', end_time=25.0)
    (d / 'recipe.json').write_text(json.dumps({'mok': True}))
    (d / 'ProjectParameters.json').write_text(json.dumps(
        {'problem_data': {'end_time': 25.0},
         'solver_settings': {'fluid_solver_settings': {'time_stepping': {'time_step': 0.05}}}}))
    (d / 'mesh.kratoscase.json').write_text(json.dumps({'output': {'interval': 10}}))
    pts, tris = grid(7, 4, 1.75, 0.5)
    vel = [[0.2428 * p[1] * (1 - p[1]), 0.0, 0.0] for p in pts]
    fields = {'VELOCITY': vel, 'PRESSURE': [[0.0] for _ in pts],
              'MESH_DISPLACEMENT': [[0.0, 0.0, 0.0] for _ in pts]}
    spts, stris = grid(10, 5, 0.5, 0.25)
    for f in range(10, 501, 10):
        tip = .083 if f == 180 else .062
        write_vtk(d / 'vtk_output' / f'FluidModelPart_0_{f}.vtk', pts, tris, fields)
        write_vtk(d / 'vtk_output' / f'Structure_0_{f}.vtk', spts, stris, {'DISPLACEMENT': [[tip, 0.0, 0.0] for _ in spts]})
    log = d / 'kkss-convergence-v2.jsonl'
    records = [json.dumps(dict(event='step', nonlinearIteration=2, iteration=i, time=i * .05))
               for i in range(1, 501)]
    log.write_text('\n'.join(records))
    assert verify.verify_mok(d)['checks']['tip_ux_peak_time_s'] == 9.0

    def expect_failure(reason):
        try:
            verify.verify_mok(d)
        except AssertionError as error:
            assert reason in str(error), error
            return
        raise AssertionError(f'Accepted invalid Mok data: {reason}')

    frame = d / 'vtk_output' / 'Structure_0_180.vtk'
    shifted = frame.rename(frame.with_name('Structure_0_181.vtk'))
    expect_failure('misaligned Mok structure')
    shifted.rename(frame)
    log.write_text('\n'.join(records[:-1]))
    expect_failure('misaligned Mok coupling')
    log.write_text('\n'.join(records))
    return d


def eigen(root):
    d = case_dir(root, 'eigen')
    freqs = [10699.367870276254, 12831.106651663093, 44923.74872062199]
    eig = [(2 * math.pi * f) ** 2 for f in freqs]
    (d / 'solver.log').write_text('Eigenvalues = [' + ', '.join(repr(x) for x in eig) + ']\n')
    (d / 'recipe.json').write_text(json.dumps({'problem': {'eigenCount': 3}}))
    (d / 'mesh_case.mdpa').write_text(
        'Begin Nodes\n1 0 0 0\n2 1 0 0\nEnd Nodes\nBegin Elements Element3D4N\n1 0 1 2 1 2\nEnd Elements\n')
    return d


def two_fluids(root):
    d = case_dir(root, 'two-fluids', end_time=0.5)
    (d / 'recipe.json').write_text(json.dumps({'materials': [
        {'smpPath': 'Domain', 'lawId': 'phase_1_2d'}, {'smpPath': 'Domain', 'lawId': 'phase_2_2d'}]}))
    (d / 'mesh_case.mdpa').write_text(
        'Begin SubModelPart Domain\nEnd SubModelPart\nBegin SubModelPart Walls\nEnd SubModelPart\n'
        'Begin SubModelPart Outlet\nEnd SubModelPart\nBegin Elements Element2D3N\n1 0 1 2 3\nEnd Elements\n')
    pts, tris = grid(20, 10, 2.0, 1.0)

    def sdf(x, y, a, b):
        qx, qy = abs(x - a / 2) - a / 2, abs(y - b / 2) - b / 2
        return math.hypot(max(qx, 0.0), max(qy, 0.0)) + min(max(qx, qy), 0.0)

    frames = [
        ([[sdf(p[0], p[1], 1.0, 0.8)] for p in pts], [[0.0, 0.0, 0.0] for _ in pts]),
        ([[sdf(p[0], p[1], 1.8, 0.8 / 1.8)] for p in pts], [[1.0, 0.0, 0.0] for _ in pts]),
    ]
    for f, (dist, vel) in enumerate(frames, start=1):
        write_vtk(d / 'vtk_output' / f'FluidModelPart_0_{f}.vtk', pts, tris,
                  {'DISTANCE': dist, 'PRESSURE': [[0.0] for _ in pts], 'VELOCITY': vel})
    return d


def eigen_freefree(root):
    d = case_dir(root, 'eigen-free-free')
    freqs = [60343.23514723292, 69516.64918861612, 89122.93127792474, 138810.02904317636,
             143104.54565215515, 151525.7870177328, 178594.25693624065, 229067.5910768147,
             241332.1144778073, 267665.3051096]
    eig = [(2 * math.pi * f) ** 2 for f in freqs]
    (d / 'solver.log').write_text('Eigenvalues = [' + ', '.join(repr(x) for x in eig) + ']\n')
    (d / 'recipe.json').write_text(json.dumps({'problem': {'eigenCount': 10}}))
    (d / 'mesh_case.mdpa').write_text(
        'Begin Nodes\n1 0 0 0\n2 1 0 0\nEnd Nodes\nBegin Elements Element3D4N\n1 0 1 2 1 2\nEnd Elements\n')
    return d


def benchmark_controls(root):
    d = case_dir(root, 'end-loaded')
    recipe = {'assignments': [{'conditionId': 'surfaceLoad', 'values': {'modulus': 10}}],
              'materials': [{'values': {'YOUNG_MODULUS': 210e9}}]}
    (d / 'recipe.json').write_text(json.dumps(recipe))
    points = [[-0.018, 0, 0], [0.018, 0, 0]]
    output = d / 'vtk_output' / 'beam_1.vtk'
    fields = {'DISPLACEMENT': [[0, 0, 0], [0, 0, -0.000017774]]}
    write_vtk(output, points, [], fields)
    checks = verify.verify('end-loaded', d)['checks']
    assert checks['end_deflection_relative_error']['status'] == 'passed'
    for key in ('support_force_balance_relative', 'support_moment_balance_relative'):
        assert checks[key]['status'] == 'indeterminate' and 'REACTION' in checks[key]['reason']
    fields['REACTION'] = [[0, 0, 5], [0, 0, 0]]
    write_vtk(output, points, [], fields)
    checks = verify.verify('end-loaded', d)['checks']
    assert checks['support_force_balance_relative']['status'] == 'failed'
    assert checks['raw_history'][0]['reaction_N'][2] == 5

    # A tetrahedron whose right face has area 1/2 and T = 2 - x.
    points = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [1, 0, 1]]
    cells = [[0, 1, 2, 3]]
    temps = [[2], [1], [1], [1]]
    left, right, power = verify._heat_balance(points, cells, temps, 2, 6)
    assert left is None and right == power == 1
    assert verify._heat_balance(points, cells, temps, 2, 6, normal_sign=-1)[1] == -right

    d = case_dir(root, 'heated-slab')
    recipe = {'materials': [{'values': {'CONDUCTIVITY': 1}}],
              'assignments': [{'conditionId': 'heatFlux', 'values': {'value': 800000}},
                              {'conditionId': 'temperature', 'values': {'value': 300}}]}
    (d / 'recipe.json').write_text(json.dumps(recipe))
    output = d / 'vtk_output' / 'slab_1.vtk'
    write_vtk(output, points, cells, {})
    checks = verify.verify('heated-slab', d)['checks']
    assert checks['fixed_face_heat_balance_relative']['status'] == 'indeterminate'
    assert 'TEMPERATURE' in checks['fixed_face_heat_balance_relative']['reason']
    write_vtk(output, points, cells, {'TEMPERATURE': temps})
    checks = verify.verify('heated-slab', d)['checks']
    assert checks['insulated_face_flux_relative']['status'] == 'indeterminate'
    assert checks['heated_slab_profile_error_K']['status'] == 'failed'


def stiffness_controls():
    beam = verifyWallStiffness.reference(dict(THICKNESS=1., YOUNG_MODULUS=2.3e6))
    assert math.isclose(beam, 4.6)
    matching = dict(stiffness_N_per_m=5.59, reaction_N=-.001, moment_Nm=.00025)
    levels = [dict(matching, triangles=n, stiffness_N_per_m=k)
              for n, k in [(300, 10.79), (1200, 6.16), (4800, 4.99), (19200, 4.70)]]
    assert all(verifyWallStiffness.assess(matching, levels, beam).values())
    for key, wrong in [('force_balance', dict(reaction_N=.001)), ('moment_balance', dict(moment_Nm=0.)),
                       ('beam_limit', dict(stiffness_N_per_m=4.9)), ('mesh_sizes', dict(triangles=300))]:
        changed = levels[:-1] + [dict(levels[-1], **wrong)]
        checks = verifyWallStiffness.assess(matching, changed, beam)
        assert [k for k, ok in checks.items() if not ok] == [key]


def mok_history_controls():
    matching = [(i * .05, .078 if i == 180 else .058) for i in range(1, 501)]
    unequal = [(i * .05, .0457 if i == 194 else .03412) for i in range(1, 501)]
    unequal[179] = (9., .04485)
    refined = [(t, .93 * x) for t, x in matching]
    report = verifyMok.compare(matching, unequal, refined)
    assert not verifyMok.compare(matching, unequal, matching)['checks']['refined_peak']
    repeated = verifyMok.compare(matching, unequal, unequal)
    assert not any(repeated['checks'][k] for k in ('rms_reduced', 'max_reduced', 'refined_reference'))
    assert all(report['checks'].values())
    assert report['matching']['within_published_limits']
    assert not report['unequal']['within_published_limits']
    assert math.isclose(report['max_difference_s'], 9.)
    assert not verifyMok.compare(matching, matching, refined)['checks']['history_difference']
    for bad in (unequal[:-1], [unequal[1]] + unequal[1:], unequal[:-1] + [(25., math.nan)]):
        try:
            verifyMok.compare(matching, bad, refined)
        except ValueError:
            continue
        raise AssertionError('Invalid Mok history accepted')


def interior_mesh_controls():
    original, _, foot, wet, boundary = verifyInterface.wall_mesh(2, 10, .49, .02, 0)
    for level, size in [(1, 136), (2, 520)]:
        nodes, cells, fixed, interface, edges = verifyInterface.wall_mesh(2, 10, .49, .02, level)
        assert (fixed, interface, edges) == (foot, wet, boundary)
        assert nodes[:len(original)] == original
        assert len(cells) == size and len(nodes) == len(set(nodes))
        uses = Counter()
        area = 0
        for cell in cells:
            a, b, c = [nodes[i - 1] for i in cell]
            cross = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
            assert cross > 0
            area += cross / 2
            for edge in zip(cell, cell[1:] + cell[:1]):
                uses[tuple(sorted(edge))] += 1
        assert math.isclose(area, .02 * .25)
        assert set(uses.values()) == {1, 2}
        assert {e for e, n in uses.items() if n == 1} == {tuple(sorted(e)) for e in boundary}


def tip_controls():
    runs = {}
    for name, mesh in verifyTip.CASES.items():
        for method in ('native', 'transpose'):
            shift = .01 if method == 'transpose' and mesh.grid_factor > 1 else 0
            runs[f'{method}_{name}'] = [
                (i * .05, mesh.peak_mm if math.isclose(i * .05, mesh.peak_s) else mesh.final_mm + shift)
                for i in range(1, 21)
            ]
    assert all(verifyTip.compare(runs)['checks'].values())
    runs['transpose_fixed_4'][0] = (.05, 0)
    assert not verifyTip.compare(runs)['checks']['transfer_fixed_4']
    runs['transpose_2'] = runs['native_2'].copy()
    assert not verifyTip.compare(runs)['checks']['transfer_2']
    runs['native_1'][12] = (.65, -1.693)
    assert not verifyTip.compare(runs)['checks']['native_1']
    for broken in ([], [(.05, 0)] * 20, [(i * .05, math.nan) for i in range(1, 21)]):
        try:
            verifyTip.compare(dict(runs, native_1=broken))
        except ValueError:
            continue
        raise AssertionError('Invalid tip history accepted')


def interface_controls():
    # A midpoint reaction splits equally over the two ends of a linear edge.
    fluid = verifyInterface.totals([(0.5, 0.125, 4, 2, 0.25, 0)])
    solid = verifyInterface.totals([(0.5, 0, -2, -1, 0, 0), (0.5, 0.25, -2, -1, 0.5, 0)])
    assert fluid == dict(fx=4, fy=2, moment=-0.5, work=1)

    def check(load):
        return verifyInterface.audit([dict(fluid=fluid, native=solid, transpose=load)])

    assert all(check(solid).values())
    shifted = verifyInterface.totals([(0.5, 0.25, -4, -2, 0.25, 0)])
    wrong_motion = verifyInterface.totals([(0.5, 0.125, -4, -2, 0.5, 0)])
    for load, expected in [(shifted, 'moment'), (wrong_motion, 'work'), (dict(solid, fy=2), 'force')]:
        assert [key for key, passed in check(load).items() if not passed] == [expected]
    zero = verifyInterface.totals([])
    empty = verifyInterface.audit([dict(fluid=zero, native=zero, transpose=zero)])
    assert not any(empty[key] for key in ('loaded', 'moment_excited', 'work_excited'))
    assert verifyInterface.errors(zero, solid)['work'] > 0
    try:
        check(dict(solid, work=math.nan))
    except ValueError:
        pass
    else:
        raise AssertionError('Non-finite interface work accepted')


def pipe_controls():
    # A perfectly developed flow obeys f Re = 64. Use a fixed external value
    # here so a change to the analytical function cannot move both sides.
    q = 8.835729338221293e-6
    steady = verifyPipe.measure([(q, q)], 3.0)
    assert math.isclose(steady['darcy'] * steady['reynolds'], 64.0)
    assert math.isclose(verifyPipe.exact_flow(0.6), 7.999324433468257e-6, rel_tol=1e-10)
    # Equal end-step flows must not hide an earlier leak.
    leak = verifyPipe.measure([(q, 0.99*q), (q, q)], 3.0)
    assert math.isclose(leak['peak_imbalance'], 0.01)
    for invalid in [0, -q, math.nan, math.inf]:
        try:
            verifyPipe.measure([(invalid, q), (q, q)], 3.0)
        except ValueError:
            pass
        else:
            raise AssertionError('Invalid inlet flow accepted')
    space = [verifyPipe.measure([(scale*q, scale*q)], 3.0) for scale in (0.8, 0.95, 0.99)]
    startup = [dict(flow_error=e, peak_imbalance=0) for e in (0.04, 0.03, 0.015)]
    control = verifyPipe.measure([(q/2, q/2)], 3.0)
    assert all(verifyPipe.checks(space, startup, control).values())
    assert not verifyPipe.checks(space, startup, steady)['wrong_viscosity_detected']
    assert not verifyPipe.checks(space[:-1] + [leak], startup, control)['mass_balance']
    assert not verifyPipe.checks(space[::-1], startup, control)['space_friction']
    startup[-1]['flow_error'] = 0.025
    assert not verifyPipe.checks(space, startup, control)['startup_flow']


def tee_controls():
    # A unit square turned out of the axes, as a quadrilateral and as two triangles, with the integrand 3 + 2 s + 4 t.
    c, s = math.cos(0.3), math.sin(0.3)
    square = [(0, 0, 0), (c, s, 0), (c, s, 1), (0, 0, 1)]
    values = [3, 5, 9, 7]
    for faces in ([(0, 1, 2, 3)], [(0, 1, 2), (0, 2, 3)]):
        parts = [verifyPipeTee.integrate([square[i] for i in f], [values[i] for i in f]) for f in faces]
        assert math.isclose(sum(a for a, _ in parts), 1) and math.isclose(sum(v for _, v in parts), 6)

    def result(imbalance=0.002, loss=17.4, gradient=0.02, change=1e-5, cells=(0, 100)):
        return dict(imbalance=imbalance, loss={'Run': loss, 'Branch': loss - 1}, gradient_error=gradient, change=change,
                    cells=dict(zip((4, 8), cells)))

    tets = (100, 0)
    hexahedra = [result(loss=18, gradient=0.1), result(loss=17.6, gradient=0.05)]
    tetrahedra = [result(cells=tets, gradient=0.04), result(cells=tets)]
    control = result(imbalance=0.01)
    assert all(verifyPipeTee.checks(hexahedra, tetrahedra, control).values())
    for series, wrong, failed in [
        ((0, 1), result(imbalance=0.006, loss=17.6, gradient=0.05), 'mass_balance'),
        ((0, 1), result(loss=17.6, gradient=0.05, change=0.01), 'steady'),
        ((0, 1), result(loss=17.6, gradient=0.05, cells=(1, 99)), 'cells_not_mixed'),
        ((0, 1), result(loss=18.2, gradient=0.05), 'same_loss'),
        ((0, 1), result(loss=17.6, gradient=0.12), 'straight_pipe'),
        ((1, 1), result(cells=(99, 1)), 'cells_not_mixed'),
        ((2, 0), result(), 'lost_mass_detected'),
    ]:
        runs = [list(hexahedra), list(tetrahedra), [control]]
        runs[series[0]][series[1]] = wrong
        verdict = verifyPipeTee.checks(runs[0], runs[1], runs[2][0])
        assert [name for name, ok in verdict.items() if not ok] == [failed], (failed, verdict)


def wall_controls():
    flux, heat = verifyWall.analytical()
    assert math.isclose(flux, 2522.60963948, rel_tol=1e-10)
    assert math.isclose(heat, 637790.869107, rel_tol=1e-10)
    series = {axis: [dict(flux_error=e, heat_error=e, imbalance=0) for e in (0.01, 0.005, 0.001)]
              for axis in ('space', 'time')}
    control = dict(flux_error=0.3, heat_error=0.4, imbalance=0)
    assert all(verifyWall.checks(series, control).values())
    for axis, key, value, failed in [
        ('space', 'flux_error', 0.005, 'space_flux_error'),  # stalled convergence
        ('time', 'heat_error', 0.003, 'time_heat_error'),  # improving but inaccurate
        ('time', 'imbalance', 0.0001, 'time_balance'),
        ('space', 'heat_error', math.nan, 'space_heat_error'),
    ]:
        row = series[axis][-1]
        previous = row[key]
        row[key] = value
        results = verifyWall.checks(series, control)
        assert [name for name, passed in results.items() if not passed] == [failed]
        row[key] = previous
    assert not verifyWall.checks(series, series['space'][-1])['half_film_detected']


def cavity_controls(root):
    frame = root / 'FluidModelPart_0_50.vtk'
    # Reverse the output order. The last reference sample is beyond 5 s.
    points = [[1., 1., 0.], [0.5, 0.5, 0.]]
    nodes = {(0.5, 0.5, 0.): 46, (1., 1., 0.): 121}
    reference = {
        'TIME': [4.999999999999998, 5.1],
        'NODE_46': {'VELOCITY_X': [-0.1, 0], 'VELOCITY_Y': [0.01, 0], 'PRESSURE': [-0.17, 0]},
        'NODE_121': {'VELOCITY_X': [1, 0], 'VELOCITY_Y': [0, 0], 'PRESSURE': [0, 0]},
    }
    fields = {'VELOCITY': [[1, 0, 0], [-0.1, 0.01, 0]], 'PRESSURE': [[0], [-0.17]]}
    write_vtk(frame, points, [], fields)
    assert cavity.compare(frame, nodes, reference) == dict.fromkeys(('VELOCITY_X', 'VELOCITY_Y', 'PRESSURE'), 0)
    for name, component, message in [('PRESSURE', 0, 'PRESSURE'), ('VELOCITY', 0, 'VELOCITY_X'),
                                     ('VELOCITY', 1, 'VELOCITY_Y'), ('VELOCITY', 2, 'Out-of-plane')]:
        values = fields[name][1]
        saved = values[component]
        values[component] += 0.001
        write_vtk(frame, points, [], fields)
        values[component] = saved
        try:
            cavity.compare(frame, nodes, reference)
        except ValueError as exc:
            assert message in str(exc) and 'node 46' in str(exc)
        else:
            raise AssertionError(f'Undetected change in {message}')
    write_vtk(frame, [points[0]] * 2, [], fields)
    try:
        cavity.compare(frame, nodes, reference)
    except ValueError as exc:
        assert 'repeated point' in str(exc)
    else:
        raise AssertionError('Repeated point accepted')


def main():
    built = {'structural': structural, 'thermal': thermal, 'potential-flow': potential, 'shallow-water': shallow, 'fluid': fluid, 'buoyancy-cavity': buoyancy, 'conjugate-channel': conjugate, 'shake-table': shake, 'rans': rans, 'wind-tunnel': wind_tunnel, 'fsi': fsi, 'cosim': cosim, 'fsi-mok': mok, 'eigen': eigen, 'two-fluids': two_fluids, 'eigen-free-free': eigen_freefree}
    assert set(built) == set(verify.NEGATIVE_CONTROLS), 'a case gained a control without a synthetic fixture (or the reverse)'
    with tempfile.TemporaryDirectory() as tmp:
        root = pathlib.Path(tmp)
        interface_controls()
        stiffness_controls()
        mok_history_controls()
        interior_mesh_controls()
        tip_controls()
        pipe_controls()
        tee_controls()
        wall_controls()
        cavity_controls(root)
        benchmark_controls(root)
        for case, build in built.items():
            d = build(root)
            verify_case = 'fsi' if case == 'fsi-mok' else case    # mok dispatches on recipe, like the pipeline
            report = verify.verify(verify_case, d)               # the clean data passes, every limit carries a reason
            bounded = [r for r in report['checks'].values() if isinstance(r, dict) and ('maximum' in r or 'minimum' in r)]
            assert bounded and all(r.get('reason') for r in bounded), f'{case}: a limit has no reason'
            control = verify.negative_controls(verify_case, d)    # the perturbed data fails exactly the named check
            assert control['detected'], case
            verify.verify(verify_case, d)                         # and the hook is gone afterwards
            print(f'ok {case}: {control["expected"]}')
        # A limit with no stated reason must be refused.
        saved = verify.LIMIT_REASONS.pop('depth_error_m')
        try:
            verify.verify('shallow-water', root / 'shallow-water')
            raise SystemExit('a limit without a reason was accepted')
        except AssertionError as err:
            assert 'depth_error_m' in str(err)
        finally:
            verify.LIMIT_REASONS['depth_error_m'] = saved
    print('verify self-test passed')


main()

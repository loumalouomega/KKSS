"""Independent checks of ASCII Kratos VTK output; no optional Python packages."""
import json
import math
import pathlib
import platform
import sys
import re
import importlib.metadata


# Set only by negative_controls(): perturbs what vtk() returns so a check can be shown to fail on wrong data.
_MUTATE = None


def result_series(folder):
    """The frames of one model part, in step order. A case may also write smaller
    files beside them (a wall or an interface), which are not its result."""
    series = {}
    for path in folder.glob('*.vtk'):
        series.setdefault(path.stem.rsplit('_', 2)[0], []).append(path)
    if not series:
        return []
    main = max(series.values(), key=lambda files: max(f.stat().st_size for f in files))
    return sorted(main, key=lambda p: int(p.stem.rsplit('_', 1)[1]))


def vtk(file):
    tokens = file.read_text().split()
    assert 'ASCII' in tokens[:12], 'Expected ASCII VTK'
    i = tokens.index('POINTS')
    count = int(tokens[i + 1])
    points = [list(map(float, tokens[j:j + 3])) for j in range(i + 3, i + 3 + count * 3, 3)]
    i = tokens.index('CELLS')
    cell_count, size = map(int, tokens[i + 1:i + 3])
    cursor = i + 3
    cells = []
    for _ in range(cell_count):
        n = int(tokens[cursor])
        cells.append(list(map(int, tokens[cursor + 1:cursor + 1 + n])))
        cursor += n + 1
    fields = {}
    cursor = tokens.index('POINT_DATA') + 2
    assert tokens[cursor] == 'FIELD'
    nfields = int(tokens[cursor + 2])
    cursor += 3
    for _ in range(nfields):
        name, components, tuples, _type = tokens[cursor:cursor + 4]
        components, tuples = int(components), int(tuples)
        assert tuples == count
        cursor += 4
        fields[name] = [list(map(float, tokens[j:j + components])) for j in range(cursor, cursor + tuples * components, components)]
        cursor += tuples * components
    assert all(math.isfinite(v) for field in fields.values() for row in field for v in row)
    if _MUTATE is not None:
        _MUTATE(points, cells, fields)
    return points, cells, fields


def _face_flux(points, cells, velocity, x_plane, outward_x, tol=1e-9):
    """Outward volume flux through the mesh faces on a plane x = const.

    The ASCII output keeps the reference coordinates, and the inlet and outlet
    planes do not move in x, so the faces there are selected directly.  Linear
    triangles integrate the nodal velocity exactly.  `tol` is the plane
    coincidence: Gmsh keeps CAD faces exact (1e-9), while an MMG-morphed
    tunnel drifts its far-field faces ~1e-5.
    """
    total = 0.0
    for cell in cells:
        on_plane = [i for i in cell if abs(points[i][0] - x_plane) < tol]
        if len(on_plane) != 3:
            continue
        a, b, c = (points[i] for i in on_plane)
        u = [b[k] - a[k] for k in range(3)]
        v = [c[k] - a[k] for k in range(3)]
        n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
        if n[0] * outward_x < 0:
            n = [-x for x in n]
        mean_v = [sum(velocity[i][k] for i in on_plane) / 3 for k in range(3)]
        total += 0.5 * sum(n[k] * mean_v[k] for k in range(3))
    return total


def _deformed_volume(points, cells, mesh_displacement):
    """Volume of a tet mesh in its deformed configuration."""
    total = 0.0
    for cell in cells:
        if len(cell) != 4:
            continue
        a, b, c, d = ([points[i][k] + mesh_displacement[i][k] for k in range(3)] for i in cell)
        u = [b[k] - a[k] for k in range(3)]
        v = [c[k] - a[k] for k in range(3)]
        w = [d[k] - a[k] for k in range(3)]
        total += abs(u[0] * (v[1] * w[2] - v[2] * w[1])
                     - u[1] * (v[0] * w[2] - v[2] * w[0])
                     + u[2] * (v[0] * w[1] - v[1] * w[0])) / 6
    return total


def _mdpa_regions(directory, names, vtk_points):
    """Map named MDPA region nodes to the VTK point ordering by coordinates."""
    text = (pathlib.Path(directory) / 'mesh_case.mdpa').read_text()
    node_text = text.split('Begin Nodes', 1)[1].split('End Nodes', 1)[0]
    nodes = {}
    for line in node_text.splitlines():
        row = line.split()
        if len(row) == 4:
            nodes[int(row[0])] = tuple(map(float, row[1:]))
    lookup = {tuple(round(v, 9) for v in point): i for i, point in enumerate(vtk_points)}
    regions = {}
    for name in names:
        start = text.index(f'Begin SubModelPart {name}')
        end = text.index('End SubModelPart', start)
        block = text[start:end]
        node_block = block.split('Begin SubModelPartNodes', 1)[1].split('End SubModelPartNodes', 1)[0]
        ids = [int(token) for token in node_block.split()]
        regions[name] = {lookup[tuple(round(v, 9) for v in nodes[node_id])] for node_id in ids}
    return regions


def _tet_boundary_faces(points, cells):
    """Return unique boundary triangles with their owner tetrahedron."""
    owners = {}
    for cell in cells:
        if len(cell) != 4:
            continue
        for face in ((cell[1], cell[2], cell[3]), (cell[0], cell[3], cell[2]),
                     (cell[0], cell[1], cell[3]), (cell[0], cell[2], cell[1])):
            owners.setdefault(tuple(sorted(face)), []).append(cell)
    return [(face, owner[0]) for face, owner in owners.items() if len(owner) == 1]


def _read_vtk_history(files):
    history = []
    for path in files:
        _, _, frame_fields = vtk(path)
        match = re.search(r'_(\d+)\.vtk$', path.name)
        history.append((int(match.group(1)) if match else None, frame_fields))
    return history


def _cross(a, b):
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]


def _dot(a, b):
    return sum(x * y for x, y in zip(a, b))


def _norm(a):
    return math.sqrt(_dot(a, a))


def _triangle_area_normal(points, face, tet):
    a, b, c = (points[i] for i in face)
    normal = _cross([b[i] - a[i] for i in range(3)], [c[i] - a[i] for i in range(3)])
    area = _norm(normal) / 2
    face_center = [sum(points[i][k] for i in face) / 3 for k in range(3)]
    tet_center = [sum(points[i][k] for i in tet) / 4 for k in range(3)]
    if _dot(normal, [face_center[k] - tet_center[k] for k in range(3)]) < 0:
        normal = [-x for x in normal]
    return area, [x / (2 * area) for x in normal]


def _beam_equilibrium(directory, points, cells, fields, pressure):
    """Integrate constant surface pressure and compare support force/moment."""
    if 'REACTION' not in fields:
        return None, None, None, None, 'REACTION field was not written'
    try:
        regions = _mdpa_regions(directory, ('Support', 'Load'), points)
    except (ValueError, KeyError, IndexError) as error:
        return None, None, None, None, f'Support/Load region mapping unavailable: {error}'
    faces = _tet_boundary_faces(points, cells)
    load_faces = [(face, tet) for face, tet in faces if set(face) <= regions['Load']]
    if not load_faces:
        return None, None, None, None, 'No tetrahedral boundary faces mapped to Load'
    support_points = sorted(regions['Support'])
    origin = [sum(points[i][k] for i in support_points) / len(support_points) for k in range(3)]
    applied_force, applied_moment = [0.0] * 3, [0.0] * 3
    for face, tet in load_faces:
        area, outward = _triangle_area_normal(points, face, tet)
        traction = [-pressure * value for value in outward]
        force = [area * value for value in traction]
        center = [sum(points[i][k] for i in face) / 3 for k in range(3)]
        moment = _cross([center[k] - origin[k] for k in range(3)], force)
        applied_force = [a + b for a, b in zip(applied_force, force)]
        applied_moment = [a + b for a, b in zip(applied_moment, moment)]
    reaction_force, reaction_moment = [0.0] * 3, [0.0] * 3
    for i in support_points:
        reaction = fields['REACTION'][i]
        arm = [points[i][k] - origin[k] for k in range(3)]
        moment = _cross(arm, reaction)
        reaction_force = [a + b for a, b in zip(reaction_force, reaction)]
        reaction_moment = [a + b for a, b in zip(reaction_moment, moment)]
    force_scale = max(_norm(applied_force), 1e-12)
    moment_scale = max(_norm(applied_moment), force_scale * max(_norm([max(p[k] for p in points) - min(p[k] for p in points) for k in range(3)]), 1e-12))
    return (_norm([a + b for a, b in zip(applied_force, reaction_force)]) / force_scale,
            _norm([a + b for a, b in zip(applied_moment, reaction_moment)]) / moment_scale,
            _norm(applied_force), _norm(applied_moment), None)


def _bounded(value, limit, missing):
    if value is None:
        return {'status': 'indeterminate', 'measured': None, 'maximum': limit, 'reason': missing}
    return {'status': 'passed' if value <= limit else 'failed', 'measured': value, 'maximum': limit}


def _end_loaded(files, recipe):
    """Fixed reference planes in SI. Measure transverse displacement and support resultants."""
    force = next(a['values']['modulus'] for a in recipe['assignments'] if a['conditionId'] == 'surfaceLoad')
    young = recipe['materials'][0]['values']['YOUNG_MODULUS']
    length, width, height = 0.036, 0.004, 0.005
    inertia = width * height ** 3 / 12
    reference = force * length ** 3 / (3 * young * inertia) * 1000
    history = []
    for file in files:
        points, _, fields = vtk(file)
        tip = [i for i, p in enumerate(points) if abs(p[0] - length / 2) < 1e-9]
        support = [i for i, p in enumerate(points) if abs(p[0] + length / 2) < 1e-9]
        row = {'frame': int(file.stem.rsplit('_', 1)[1])}
        if tip and 'DISPLACEMENT' in fields:
            row['tip_down_mm'] = -1000 * sum(fields['DISPLACEMENT'][i][2] for i in tip) / len(tip)
        if support and 'REACTION' in fields:
            reactions = fields['REACTION']
            moments = [_cross([points[i][0] + length / 2, *points[i][1:]], reactions[i]) for i in support]
            row['reaction_N'] = [sum(reactions[i][k] for i in support) for k in range(3)]
            row['reaction_moment_Nm'] = [sum(m[k] for m in moments) for k in range(3)]
        history.append(row)
    tip_value = row.get('tip_down_mm')
    displacement_error = None if tip_value is None else abs(tip_value - reference) / reference
    force_error = moment_error = None
    if 'reaction_N' in row:
        fx, fy, fz = row['reaction_N']
        mx, my, mz = row['reaction_moment_Nm']
        force_error = _norm([fx, fy, fz - force]) / force
        moment_error = _norm([mx, my + force * length, mz]) / (force * length)
    missing = 'REACTION or fixed-end nodes unavailable'
    return {
        'raw_history': history, 'tip_down_mm': tip_value, 'beam_reference_mm': reference,
        'applied_force_N': force, 'applied_moment_Nm': force * length,
        'end_deflection_relative_error': _bounded(displacement_error, 0.25, 'DISPLACEMENT or tip nodes unavailable'),
        'support_force_balance_relative': _bounded(force_error, 0.05, missing),
        'support_moment_balance_relative': _bounded(moment_error, 0.08, missing),
    }


def _heat_balance(points, cells, temperatures, conductivity, generation, normal_sign=1):
    """Integrate outward conductive flux on both end planes. Missing faces have no measurement."""
    xmin, xmax = min(p[0] for p in points), max(p[0] for p in points)
    faces = _tet_boundary_faces(points, cells)
    flux = {}
    volume = 0.0
    faces_by_owner = {}
    for face, owner in faces:
        faces_by_owner.setdefault(tuple(owner), []).append(face)
    for cell in cells:
        if len(cell) != 4:
            continue
        p0, p1, p2, p3 = (points[i] for i in cell)
        u, v, w = ([p[k] - p0[k] for k in range(3)] for p in (p1, p2, p3))
        det = _dot(u, _cross(v, w))
        if abs(det) < 1e-30:
            continue
        dt = [temperatures[cell[i]][0] - temperatures[cell[0]][0] for i in (1, 2, 3)]
        cofactors = (_cross(v, w), _cross(w, u), _cross(u, v))
        grad = [sum(delta * c[k] for delta, c in zip(dt, cofactors)) / det for k in range(3)]
        volume += abs(det) / 6
        for face in faces_by_owner.get(tuple(cell), []):
            xs = [points[i][0] for i in face]
            plane = xmin if all(abs(x - xmin) < 1e-9 for x in xs) else xmax if all(abs(x - xmax) < 1e-9 for x in xs) else None
            if plane is None:
                continue
            area, outward = _triangle_area_normal(points, face, cell)
            flux[plane] = flux.get(plane, 0.0) - normal_sign * conductivity * _dot(grad, outward) * area
    return flux.get(xmin), flux.get(xmax), generation * volume


def verify_coupled(case, directory):
    """Partitioned channel-over-slab cases: fluid VTK + structure VTK + coupling log."""
    directory = pathlib.Path(directory)
    primary = 'ProjectParametersCoSim.json' if case == 'cosim' else 'ProjectParameters.json'
    parameters = json.loads((directory / primary).read_text())
    recipe = json.loads((directory / 'recipe.json').read_text())
    coupled = recipe['coupled']
    width = coupled['widthMm'] / 1000
    inlet_speed = next(a['values']['modulus'] for a in recipe['assignments'] if a['conditionId'] == 'f_inlet')
    fluid_files = sorted((directory / 'vtk_output').glob('FluidModelPart_*.vtk'), key=lambda p: int(p.stem.rsplit('_', 1)[1]))
    struct_files = sorted((directory / 'vtk_output').glob('Structure_*.vtk'), key=lambda p: int(p.stem.rsplit('_', 1)[1]))
    assert fluid_files, 'No fluid solver results'
    assert struct_files, 'No structure solver results'
    assert len(fluid_files) == len(struct_files), f'Fluid wrote {len(fluid_files)} frames but structure wrote {len(struct_files)}'
    p, cells, fields = vtk(fluid_files[-1])
    ps, struct_cells, struct_fields = vtk(struct_files[-1])
    checks = {}

    def check(name, value, limit):
        assert math.isfinite(value) and value <= limit, f'{name}: {value} > {limit}'
        checks[name] = {'measured': value, 'maximum': limit}

    def check_min(name, value, limit):
        assert math.isfinite(value) and value >= limit, f'{name}: {value} < {limit}'
        checks[name] = {'measured': value, 'minimum': limit}

    velocity, pressure = fields['VELOCITY'], fields['PRESSURE']
    # The two inlet corners on the interface line follow the moving wall
    # (no-slip coupling), not the inlet profile — check the interior instead.
    check('inlet_velocity_error_m_per_s', max(math.dist(v, [inlet_speed, 0, 0]) for xyz, v in zip(p, velocity) if abs(xyz[0]) < 1e-8 and xyz[1] > 1e-8), 1e-6)
    checks['interface_corner_speed_m_per_s'] = max(math.sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2) for xyz, v in zip(p, velocity) if abs(xyz[0]) < 1e-8 and xyz[1] <= 1e-8)
    check('outlet_pressure_error_Pa', max(abs(v[0]) for xyz, v in zip(p, pressure) if abs(xyz[0] - width) < 1e-8), 1e-6)

    def face_mean(x):
        vals = [v[0] for xyz, v in zip(p, velocity) if abs(xyz[0] - x) < 1e-8]
        assert len(vals) >= 2
        return sum(vals) / len(vals), len(vals)
    inlet_mean, inlet_nodes = face_mean(0)
    outlet_mean, outlet_nodes = face_mean(width)
    check('inlet_face_mean_m_per_s', abs(inlet_mean - inlet_speed), 0.02)
    checks['outlet_face_mean_m_per_s'] = outlet_mean
    checks['inlet_face_nodes'] = inlet_nodes
    checks['outlet_face_nodes'] = outlet_nodes

    # An incompressible solve pushes the inflow straight through, and the slab
    # sweeps the ALE domain (mm-scale motion over 0.2 m2), so the outlet
    # carries the inflow plus the squeeze - the quiescent-outlet premise does
    # not hold.  Assert instead the ALE mass balance over the sampled window:
    # the net outward flux through inlet and outlet equals minus the volume
    # change of the moving fluid domain.  The trapezoid rule over three
    # samples of a fast transient is coarse, hence the generous tolerance.
    assert len(fluid_files) >= 2, 'The ALE mass balance needs at least two fluid frames'
    fluid_settings = parameters['solver_settings'].get('fluid_solver_settings')
    if fluid_settings is None:    # cosim: the fluid participant has its own document
        cfd = json.loads((directory / 'ProjectParametersCFD.json').read_text())
        fluid_settings = cfd['solver_settings']['fluid_solver_settings']
    time_step = fluid_settings['time_stepping']['time_step']
    volumes, net_fluxes, inlet_flux = [], [], None
    for path in fluid_files:
        frame_points, frame_cells, frame_fields = vtk(path)
        assert 'MESH_DISPLACEMENT' in frame_fields, 'ALE fluid output carries no MESH_DISPLACEMENT'
        frame_velocity = frame_fields['VELOCITY']
        inlet = _face_flux(frame_points, frame_cells, frame_velocity, 0.0, -1.0)
        outlet = _face_flux(frame_points, frame_cells, frame_velocity, width, +1.0)
        if inlet_flux is None:
            inlet_flux = inlet
        volumes.append(_deformed_volume(frame_points, frame_cells, frame_fields['MESH_DISPLACEMENT']))
        net_fluxes.append(inlet + outlet)
    delivered = time_step * abs(inlet_flux)
    integrated = time_step * (sum(net_fluxes[1:-1]) + (net_fluxes[0] + net_fluxes[-1]) / 2)
    volume_change = volumes[-1] - volumes[0]
    checks['delivered_volume_m3'] = delivered
    checks['fluid_volume_change_m3'] = volume_change
    check('ale_mass_balance_error', abs(integrated + volume_change) / delivered, 0.35)

    displacement = struct_fields['DISPLACEMENT']
    peak = max(math.sqrt(sum(x * x for x in v)) for v in displacement)
    # Both bounds stay on the record: the minimum proves the structure moved at
    # all, the maximum bounds the deflection. (A later bare assignment to the same
    # key used to erase the minimum.)
    check_min('peak_structure_displacement_m', peak, 1e-7)
    check('peak_structure_displacement_limit_m', peak, 0.02)

    convergence = (directory / 'kkss-convergence-v2.jsonl').read_text().strip().split('\n')
    records = [json.loads(line) for line in convergence if line.strip()]
    steps = [r for r in records if r.get('event') == 'step']
    assert steps, 'Coupling convergence log has no step records'
    assert len(steps) == len(fluid_files), f'Coupling log has {len(steps)} steps but the fluid wrote {len(fluid_files)} frames'
    checks['coupling_steps'] = len(steps)
    checks['coupling_iterations_per_step'] = [r.get('nonlinearIteration', 0) for r in steps]
    assert all(r.get('nonlinearIteration', 0) >= 1 for r in steps), 'A coupled step recorded no coupling iteration'
    assert all(r.get('solverStepResult') is not False for r in steps), 'A coupled step did not solve'
    checks['coupling_nonconverged_steps'] = sum(1 for r in steps if r.get('converged') is False)
    return {'case': case, 'python': platform.python_version(), 'kratos': importlib.metadata.version('KratosMultiphysics'),
            'threads': 2, 'nodes': len(p) + len(ps), 'elements': len(cells) + len(struct_cells),
            'fields': sorted(set(fields) | set(struct_fields)),
            'result': str(fluid_files[-1].relative_to(directory)),
            'structure_result': str(struct_files[-1].relative_to(directory)),
            'frames': len(fluid_files),
            'end_time': parameters['problem_data']['end_time'], 'checks': checks}


def _face_flux_2d(points, cells, velocity, x_plane, outward_x):
    """Outward flux through the boundary edges on a plane x = const (2D).

    Linear triangles integrate the edge mean velocity exactly; the deformed
    and reference inlet/outlet planes coincide because the ALE boundary
    condition holds their mesh.
    """
    total = 0.0
    for cell in cells:
        on_plane = [i for i in cell if abs(points[i][0] - x_plane) < 1e-9]
        if len(on_plane) != 2:
            continue
        a, b = (points[i] for i in on_plane)
        mean_vx = sum(velocity[i][0] for i in on_plane) / 2
        total += outward_x * mean_vx * abs(b[1] - a[1])
    return total


def _deformed_area(points, cells, mesh_displacement):
    """Area of a triangle mesh in its deformed configuration."""
    total = 0.0
    for cell in cells:
        a, b, c = ([points[i][k] + mesh_displacement[i][k] for k in range(3)] for i in cell)
        u = (b[0] - a[0], b[1] - a[1])
        v = (c[0] - a[0], c[1] - a[1])
        total += abs(u[0] * v[1] - u[1] * v[0]) / 2
    return total


def verify_mok(directory):
    """Mok benchmark: 2D fluid VTK + flexible-wall VTK + coupling log.

    Point A is the wall tip (0.500, 0.250). The published comparison
    (data/Mok_ux_A.png, the cyan Kratos solution) puts its horizontal
    displacement at about 8.3 cm around t = 9.5 s and 6.2 cm at t = 25 s; the
    checks compare this case's tip against those values within the tolerance a
    different discretisation earns, and record the measured numbers either
    way. The per-frame fluid output is also checked against the imposed steady
    inlet profile and against the ALE area balance.
    """
    directory = pathlib.Path(directory)
    parameters = json.loads((directory / 'ProjectParameters.json').read_text())
    fluid_files = sorted((directory / 'vtk_output').glob('FluidModelPart_*.vtk'), key=lambda p: int(p.stem.rsplit('_', 1)[1]))
    struct_files = sorted((directory / 'vtk_output').glob('Structure_*.vtk'), key=lambda p: int(p.stem.rsplit('_', 1)[1]))
    assert fluid_files, 'No fluid solver results'
    assert struct_files, 'No structure solver results'
    assert len(fluid_files) == len(struct_files), f'Fluid wrote {len(fluid_files)} frames but structure wrote {len(struct_files)}'
    checks = {}

    def check(name, value, limit):
        assert math.isfinite(value) and value <= limit, f'{name}: {value} > {limit}'
        checks[name] = {'measured': value, 'maximum': limit}

    def check_min(name, value, limit):
        assert math.isfinite(value) and value >= limit, f'{name}: {value} < {limit}'
        checks[name] = {'measured': value, 'minimum': limit}

    dt = parameters['solver_settings']['fluid_solver_settings']['time_stepping']['time_step']
    state = json.loads((directory / 'mesh.kratoscase.json').read_text())
    interval = int(state.get('output', {}).get('interval', 1))
    frame_dt = dt * interval
    end = parameters['problem_data']['end_time']
    last_step = round(end / dt)
    assert interval > 0 and math.isclose(last_step * dt, end) and last_step % interval == 0, 'Invalid Mok output grid'
    # Kratos numbers the first output by its solver step, not by a zero-based frame index.
    saved_steps = list(range(interval, last_step + 1, interval))
    for part, files in [('fluid', fluid_files), ('structure', struct_files)]:
        actual = [int(path.stem.rsplit('_', 1)[1]) for path in files]
        assert actual == saved_steps, f'Incomplete or misaligned Mok {part} output'

    # Final fluid frame: the steady-phase inlet parabola at x = 0 (the ramp
    # expression hands over at t = 10 s and the case ends at 25 s) and the
    # zero-pressure outlet.
    p, cells, fields = vtk(fluid_files[-1])
    velocity, pressure = fields['VELOCITY'], fields['PRESSURE']
    check('inlet_profile_error_m_per_s',
          max(abs(v[0] - 0.2428 * xyz[1] * (1 - xyz[1])) for xyz, v in zip(p, velocity) if abs(xyz[0]) < 1e-9), 1e-6)
    check('outlet_pressure_error_Pa', max(abs(v[0]) for xyz, v in zip(p, pressure) if abs(xyz[0] - 1.75) < 1e-9), 1e-6)

    # ALE mass balance over the whole run: the net outward flux through inlet
    # and outlet equals minus the change of the moving fluid area (2D, unit
    # thickness). The trapezoid over the saved frames is dense (every 0.5 s).
    assert 'MESH_DISPLACEMENT' in fields, 'ALE fluid output carries no MESH_DISPLACEMENT'
    net_fluxes, inflowing, areas = [], [], []
    for path in fluid_files:
        frame_points, frame_cells, frame_fields = vtk(path)
        frame_velocity = frame_fields['VELOCITY']
        inlet = _face_flux_2d(frame_points, frame_cells, frame_velocity, 0.0, -1.0)
        outlet = _face_flux_2d(frame_points, frame_cells, frame_velocity, 1.75, +1.0)
        net_fluxes.append(inlet + outlet)
        inflowing.append(abs(inlet))
        areas.append(_deformed_area(frame_points, frame_cells, frame_fields['MESH_DISPLACEMENT']))
    def trapezoid(values):
        return frame_dt * (sum(values[1:-1]) + (values[0] + values[-1]) / 2)
    delivered = trapezoid(inflowing)
    check('ale_area_balance_error', abs(trapezoid(net_fluxes) + (areas[-1] - areas[0])) / delivered, 0.02)
    checks['delivered_area_m2'] = delivered
    checks['fluid_area_change_m2'] = areas[-1] - areas[0]

    # Point A, the wall tip at (0.500, 0.250): the leftmost node on the top
    # edge, in every frame.
    tip = []
    for path in struct_files:
        ps, _, sf = vtk(path)
        top = [i for i, q in enumerate(ps) if q[1] > 0.25 - 1e-6]
        assert top, 'No wall tip nodes in the structure output'
        tip.append(sf['DISPLACEMENT'][min(top, key=lambda k: ps[k][0])][0])
    peak = max(tip)
    checks['tip_ux_peak_m'] = peak
    checks['tip_ux_peak_time_s'] = saved_steps[tip.index(peak)] * dt
    checks['tip_ux_final_m'] = tip[-1]
    check_min('tip_ux_peak_m_minimum', peak, 0.03)
    check('tip_ux_peak_vs_published_error_m', abs(peak - 0.083), 0.020)
    check('tip_ux_final_vs_published_error_m', abs(tip[-1] - 0.062), 0.015)

    convergence = (directory / 'kkss-convergence-v2.jsonl').read_text().strip().split('\n')
    records = [json.loads(line) for line in convergence if line.strip()]
    steps = [r for r in records if r.get('event') == 'step']
    assert len(steps) == last_step and all(
        r.get('iteration') == i and math.isclose(r['time'], i * dt)
        for i, r in enumerate(steps, 1)
    ), 'Incomplete or misaligned Mok coupling history'
    iterations = [r.get('nonlinearIteration', 0) for r in steps]
    assert all(r.get('solverStepResult') is not False for r in steps), 'A coupled step did not solve'
    checks['coupling_steps'] = len(steps)
    checks['coupling_iterations_max'] = max(iterations)
    checks['coupling_iterations_mean'] = sum(iterations) / len(iterations)
    checks['coupling_nonconverged_steps'] = sum(1 for r in steps if r.get('converged') is False)

    ps, struct_cells, struct_fields = vtk(struct_files[-1])
    return {'case': 'fsi', 'python': platform.python_version(), 'kratos': importlib.metadata.version('KratosMultiphysics'),
            'threads': 2, 'nodes': len(p) + len(ps), 'elements': len(cells) + len(struct_cells),
            'fields': sorted(set(fields) | set(struct_fields)),
            'result': str(fluid_files[-1].relative_to(directory)),
            'structure_result': str(struct_files[-1].relative_to(directory)),
            'frames': len(fluid_files),
            'end_time': parameters['problem_data']['end_time'], 'checks': checks}



def verify_rans(directory):
    """Turbulent obstacle channel: the laminar checks plus the RANS evidence.

    The obstacle carries the logarithmic wall function instead of no-slip, so
    its nodes are checked for a log-layer y+ rather than zero speed. The
    flowForces monitor integrates pressure and viscous traction over the
    obstacle; the streamwise momentum balance predicts that drag from the
    inlet/outlet pressure and momentum fluxes, closing the loop.
    """
    directory = pathlib.Path(directory)
    recipe = json.loads((directory / 'recipe.json').read_text())
    obstacle = recipe['obstacle']
    width = obstacle['widthMm'] / 1000
    cx, cy = (v / 1000 for v in obstacle['centerMm'])
    radius = obstacle['radiusMm'] / 1000
    inlet_speed = next(a['values']['modulus'] for a in recipe['assignments'] if a['conditionId'] == 'inlet')
    density = next(m['values']['DENSITY'] for m in recipe['materials'] if m['smpPath'] == 'Domain')
    viscosity = next(m['values']['DYNAMIC_VISCOSITY'] for m in recipe['materials'] if m['smpPath'] == 'Domain')
    mdpa = (directory / 'mesh_case.mdpa').read_text()
    for name in ('Domain', 'Inlet', 'Outlet', 'Walls', 'Obstacle'):
        assert f'Begin SubModelPart {name}\n' in mdpa, f'Missing named region {name} in generated MDPA'
    parameters = json.loads((directory / 'ProjectParameters.json').read_text())
    files = result_series(directory / 'vtk_output')
    assert files, 'No solver results'
    p, cells, fields = vtk(files[-1])
    for name in ('VELOCITY', 'PRESSURE', 'TURBULENT_KINETIC_ENERGY', 'TURBULENT_VISCOSITY', 'RANS_Y_PLUS'):
        assert name in fields, f'Missing RANS field {name} in solver output'
    checks = {}

    def check(name, value, limit):
        assert math.isfinite(value) and value <= limit, f'{name}: {value} > {limit}'
        checks[name] = {'measured': value, 'maximum': limit}

    def check_min(name, value, limit):
        assert math.isfinite(value) and value >= limit, f'{name}: {value} < {limit}'
        checks[name] = {'measured': value, 'minimum': limit}

    velocity, pressure = fields['VELOCITY'], fields['PRESSURE']
    check('inlet_velocity_error_m_per_s', max(math.dist(v, [inlet_speed, 0, 0]) for xyz, v in zip(p, velocity) if abs(xyz[0]) < 1e-8), 1e-6)
    check('outlet_pressure_error_Pa', max(abs(v[0]) for xyz, v in zip(p, pressure) if abs(xyz[0] - width) < 1e-8), 1e-6)

    def face_profile(x):
        boundary = sorted(((xyz[1], v[0], v2[0]) for xyz, v, v2 in zip(p, velocity, pressure) if abs(xyz[0] - x) < 1e-8))
        assert len(boundary) >= 2
        pairs = list(zip(boundary, boundary[1:]))
        weights = [(b[0] - a[0]) for a, b in pairs]
        total = sum(weights)
        flux = sum(w * (a[1] + b[1]) / 2 for w, (a, b) in zip(weights, pairs))
        momentum = sum(w * (a[1]**2 + b[1]**2) / 2 for w, (a, b) in zip(weights, pairs))
        press = sum(w * (a[2] + b[2]) / 2 for w, (a, b) in zip(weights, pairs))
        return flux, momentum, press / total, total
    in_flux, in_mom, in_p, height = face_profile(0)
    out_flux, out_mom, out_p, _ = face_profile(width)
    check('flux_imbalance_m2_per_s', abs(in_flux - out_flux), 0.001)
    checks['inlet_flux_m2_per_s'] = in_flux
    checks['outlet_flux_m2_per_s'] = out_flux

    # The wall-function wall: y+ of the obstacle-adjacent nodes, log layer.
    # Neither Y_PLUS (ComputeYPlusProcess) nor RANS_Y_PLUS (the wall
    # formulation) reaches the nodal VTK — both live on the conditions, which
    # GiD shows but VTK does not — so the check reconstructs y+ from the
    # solution itself: u_tau from the wall-normal velocity gradient and the
    # first interior row height. Stagnation and base-bleed stations are
    # excluded by sector: tau_w vanishes there at any mesh.
    nu = viscosity / density
    wall_ids = [i for i, xyz in enumerate(p) if abs(math.hypot(xyz[0] - cx, xyz[1] - cy) - radius) <= 1e-6]
    assert len(wall_ids) >= 12, f'Obstacle boundary has only {len(wall_ids)} sampled result nodes'
    checks['obstacle_boundary_nodes'] = len(wall_ids)
    yplus = []
    for i in wall_ids:
        ang = math.degrees(math.atan2(p[i][1] - cy, p[i][0] - cx))
        if not 45 < abs(ang) < 135:
            continue
        x, y = p[i][0], p[i][1]
        j = min((k for k in range(len(p)) if math.hypot(p[k][0] - cx, p[k][1] - cy) - radius > 0.001),
                key=lambda k: math.hypot(p[k][0] - x, p[k][1] - y))
        h = math.hypot(p[j][0] - x, p[j][1] - y)
        dut = (math.hypot(*velocity[j][:2]) - math.hypot(*velocity[i][:2])) / h
        if dut <= 0:
            continue
        u_tau = math.sqrt(nu * dut)
        yplus.append(h * u_tau / nu)
    assert len(yplus) >= 6, f'Only {len(yplus)} shoulder stations for the y+ check'
    mean_yplus = sum(yplus) / len(yplus)
    checks['wall_y_plus_stations'] = len(yplus)
    checks['wall_y_plus_min'] = min(yplus)
    checks['wall_y_plus_max'] = max(yplus)
    check_min('mean_wall_y_plus', mean_yplus, 30)
    check('mean_wall_y_plus_limit', mean_yplus, 300)
    checks['wall_y_plus_log_layer_share'] = sum(1 for v in yplus if 30 <= v <= 300) / len(yplus)

    # Turbulence stays alive; the AFC stabilization admits a small bounded
    # undershoot of k below zero at sharp gradients, so positivity is a
    # ratio against the peak, not an absolute floor (about 5% on this
    # coarse tutorial mesh).
    k = [v[0] for v in fields['TURBULENT_KINETIC_ENERGY']]
    nut = [v[0] for v in fields['TURBULENT_VISCOSITY']]
    check_min('turbulent_kinetic_energy_maximum', max(k), 1e-6)
    check('turbulent_kinetic_energy_undershoot_ratio', -min(k) / max(k), 0.10)
    check_min('turbulent_viscosity_maximum', max(nut), 0)
    check('turbulent_viscosity_minimum', -min(nut), 1e-12)

    # Drag from the monitor against the momentum balance. The transient sheds
    # for the first seconds, so the check reads the mean over the last ten
    # steps (about 1.7 shedding periods), not the phase-dependent final step.
    drag_files = sorted(directory.glob('*_drag.dat'))
    assert drag_files, 'No drag monitor output'
    rows = [line.split() for line in drag_files[0].read_text().splitlines() if line.strip() and not line.startswith('#')]
    assert len(rows) >= 10, 'Drag monitor output holds no settled steps'
    drag_x = sum(float(r[1]) for r in rows[-10:]) / 10
    check_min('drag_x_N_per_m', drag_x, 0)
    checks['drag_steps'] = len(rows)
    checks['drag_final_N_per_m'] = float(rows[-1][1])
    diameter = 2 * radius
    cd = drag_x / (0.5 * density * inlet_speed**2 * diameter)
    checks['drag_coefficient'] = cd
    # 2D k-epsilon at 20% blockage drags harder than the unconfined-cylinder
    # ~1.2 the textbooks quote; the check pins the tutorial's own regime.
    check_min('drag_coefficient_minimum', cd, 1.5)
    check('drag_coefficient_maximum', cd, 4.5)
    predicted = (in_p - out_p) * height - density * (out_mom - in_mom)
    checks['momentum_predicted_drag_N_per_m'] = predicted
    check('drag_vs_momentum_relative_error', abs(drag_x - predicted) / drag_x, 0.15)

    wake = [v[0] for xyz, v in zip(p, velocity)
            if cx + 1.5 * radius <= xyz[0] <= cx + 5 * radius and abs(xyz[1] - cy) <= 0.35 * radius]
    assert wake, 'The refined near-wake sample contains no result nodes'
    check_min('near_wake_velocity_deficit_m_per_s', inlet_speed - min(wake), 0.025)
    check_min('pressure_range_Pa', max(v[0] for v in pressure) - min(v[0] for v in pressure), 0.05)
    checks['reynolds_number'] = density * inlet_speed * diameter / viscosity
    checks['wake_sample_nodes'] = len(wake)
    checks['minimum_near_wake_axial_velocity_m_per_s'] = min(wake)
    return {'case': 'rans', 'python': platform.python_version(), 'kratos': importlib.metadata.version('KratosMultiphysics'),
            'threads': 2, 'nodes': len(p), 'elements': len(cells), 'fields': list(fields),
            'result': str(files[-1].relative_to(directory)), 'frames': len(files),
            'end_time': parameters['problem_data']['end_time'], 'checks': checks}


def verify_eigen(directory):
    """Cantilever free vibration: the solver's eigenvalues vs Euler-Bernoulli.

    The eigenvalue run writes no VTK (the GiD postprocess replaces the output),
    so the check reads the eigenvalue list the driver prints to solver.log
    and compares the first bending frequencies in each transverse plane against
    the analytic cantilever values. The 18 x 4 x 5 mm solid has a 6:1 length
    aspect, hence the 10% documented tolerance.
    """
    directory = pathlib.Path(directory)
    log = (directory / 'solver.log').read_text()
    found = re.findall(r'Eigenvalues = \[(.*?)\]', log)
    assert found, 'solver.log carries no eigenvalue list (Eigenvalues = [...])'
    eigenvalues = sorted(float(x) for x in found[-1].replace(',', ' ').split())
    recipe = json.loads((directory / 'recipe.json').read_text())
    expected = recipe['problem'].get('eigenCount', 3)
    assert len(eigenvalues) == expected, f'Expected {expected} eigenvalues, found {len(eigenvalues)}'
    freqs = [math.sqrt(lam) / (2 * math.pi) for lam in eigenvalues]
    length, sec_y, sec_z = 0.018, 0.004, 0.005
    young, density = 210e9, 7850
    area = sec_y * sec_z
    beam_factor = 1.875**2 / (2 * math.pi * length**2)
    ref_lateral = beam_factor * math.sqrt(young * (sec_z * sec_y**3 / 12) / (density * area))
    ref_vertical = beam_factor * math.sqrt(young * (sec_y * sec_z**3 / 12) / (density * area))
    checks = {}
    for i, f in enumerate(freqs):
        checks[f'eigenfrequency_{i + 1}_Hz'] = f

    def check_rel(name, value, ref, tol):
        err = abs(value - ref) / ref
        assert math.isfinite(err) and err <= tol, f'{name}: {value} vs {ref}'
        # The stored value is the relative error itself; the frequency stays in its own *_Hz row.
        checks[name] = {'measured': err, 'maximum': tol}
        checks[name.replace('_relative_error', '_Hz')] = value

    eb_tol = recipe.get('eulerBernoulliTolerance', 0.10)
    check_rel('first_lateral_frequency_relative_error', freqs[0], ref_lateral, eb_tol)
    checks['first_lateral_reference_Hz'] = ref_lateral
    check_rel('second_vertical_frequency_relative_error', freqs[1], ref_vertical, eb_tol)
    checks['second_vertical_reference_Hz'] = ref_vertical
    # Timoshenko (first-order shear deformation) references: the 6:1 stubby
    # bar sits measurably below Euler-Bernoulli, so mesh refinement converges
    # toward these, not toward EB. The tolerance is per mesh level (recipe).
    def timoshenko(beta, inertia):
        rg2 = inertia / area
        shear = 5 / 6
        modulus_g = young / (2 * (1 + 0.3))
        eb = beta ** 2 / (2 * math.pi * length ** 2) * math.sqrt(young * inertia / (density * area))
        return eb / math.sqrt(1 + beta ** 2 * rg2 / length ** 2 * (1 + young / (shear * modulus_g)))

    timo_tol = recipe.get('timoshenkoTolerance', 0.10)
    ref_lateral_t = timoshenko(1.875, sec_z * sec_y ** 3 / 12)
    ref_vertical_t = timoshenko(1.875, sec_y * sec_z ** 3 / 12)
    check_rel('first_lateral_timoshenko_relative_error', freqs[0], ref_lateral_t, timo_tol)
    checks['first_lateral_timoshenko_reference_Hz'] = ref_lateral_t
    check_rel('second_vertical_timoshenko_relative_error', freqs[1], ref_vertical_t, timo_tol)
    checks['second_vertical_timoshenko_reference_Hz'] = ref_vertical_t
    nodes = elements = 0
    section = None
    for line in (directory / 'mesh_case.mdpa').read_text().splitlines():
        s = line.strip()
        if s == 'Begin Nodes':
            section = 'nodes'
        elif s.startswith('Begin Elements'):
            section = 'elements'
        elif s.startswith('End '):
            section = None
        elif section == 'nodes' and s and s[0].isdigit():
            nodes += 1
        elif section == 'elements' and s and s[0].isdigit():
            elements += 1
    checks['eigenvalue_count'] = len(eigenvalues)
    return {'case': 'eigen', 'python': platform.python_version(), 'kratos': importlib.metadata.version('KratosMultiphysics'),
            'threads': 2, 'nodes': nodes, 'elements': elements, 'fields': [],
            'result': 'solver.log', 'frames': 0, 'checks': checks}


def verify_eigen_freefree(directory):
    """Free-free bar: rigid modes, then bending and axial elastic modes.

    Probed on the pinned runtime (2026-12-15): the default Spectra
    shift-invert eigensolver at sigma=0 meets the singular stiffness and
    returns one huge negative eigenvalue plus near-zero noise, so the case
    uses spectra_sym_g_eigs_shift with a small positive shift. That solver
    returns elastic modes only — none of the six rigid-body modes appears —
    which this check pins as the documented behaviour (a future Kratos
    returning them should fail here loudly, not silently change meaning).
    The first two returned modes must be the two first bending modes
    (weak then strong axis, beta*L = 4.7300), checked against Timoshenko
    references; an axial rod mode must be among the returned set.
    """
    directory = pathlib.Path(directory)
    log = (directory / 'solver.log').read_text()
    found = re.findall(r'Eigenvalues = \[(.*?)\]', log)
    assert found, 'solver.log carries no eigenvalue list (Eigenvalues = [...])'
    eigenvalues = sorted(float(x) for x in found[-1].replace(',', ' ').split())
    recipe = json.loads((directory / 'recipe.json').read_text())
    expected = recipe['problem'].get('eigenCount', 10)
    assert len(eigenvalues) == expected, f'Expected {expected} eigenvalues, found {len(eigenvalues)}'
    freqs = [math.sqrt(max(lam, 0.0)) / (2 * math.pi) for lam in eigenvalues]
    length, sec_y, sec_z = 0.018, 0.004, 0.005
    young, density, nu = 210e9, 7850.0, 0.3
    area = sec_y * sec_z

    def ref_bending(inertia):
        rg2 = inertia / area
        ks = 5 / 6
        modulus_g = young / (2 * (1 + nu))
        beta = 4.7300408
        eb = beta ** 2 / (2 * math.pi * length ** 2) * math.sqrt(young * inertia / (density * area))
        return eb / math.sqrt(1 + beta ** 2 * rg2 / length ** 2 * (1 + young / (ks * modulus_g)))

    ref_weak = ref_bending(sec_z * sec_y ** 3 / 12)
    ref_strong = ref_bending(sec_y * sec_z ** 3 / 12)
    ref_axial = (1 / (2 * length)) * math.sqrt(young / density)
    checks = {}
    for i, f in enumerate(freqs):
        checks[f'eigenfrequency_{i + 1}_Hz'] = f

    def check_rel(name, value, ref, tol):
        err = abs(value - ref) / ref
        assert math.isfinite(err) and err <= tol, f'{name}: {value} vs {ref}'
        checks[name] = {'measured': err, 'maximum': tol}
        checks[name.replace('_relative_error', '_Hz')] = value

    def check(name, value, limit):
        assert math.isfinite(value) and value <= limit, f'{name}: {value} > {limit}'
        checks[name] = {'measured': value, 'maximum': limit}

    rigid_reported = sum(1 for f in freqs if f < 100)
    check('rigid_modes_reported_count', rigid_reported, 0)
    check_rel('freefree_first_bending_relative_error', freqs[0], ref_weak, 0.15)
    checks['freefree_first_bending_reference_Hz'] = ref_weak
    check_rel('freefree_second_bending_relative_error', freqs[1], ref_strong, 0.15)
    checks['freefree_second_bending_reference_Hz'] = ref_strong
    axial_err = min(abs(f - ref_axial) / ref_axial for f in freqs)
    check('freefree_axial_relative_error', axial_err, 0.05)
    checks['freefree_axial_reference_Hz'] = ref_axial
    nodes = elements = 0
    section = None
    for line in (directory / 'mesh_case.mdpa').read_text().splitlines():
        s = line.strip()
        if s == 'Begin Nodes':
            section = 'nodes'
        elif s.startswith('Begin Elements'):
            section = 'elements'
        elif s.startswith('End '):
            section = None
        elif section == 'nodes' and s and s[0].isdigit():
            nodes += 1
        elif section == 'elements' and s and s[0].isdigit():
            elements += 1
    checks['eigenvalue_count'] = len(eigenvalues)
    return {'case': 'eigen-free-free', 'python': platform.python_version(), 'kratos': importlib.metadata.version('KratosMultiphysics'),
            'threads': 2, 'nodes': nodes, 'elements': elements, 'fields': [],
            'result': 'solver.log', 'frames': 0, 'checks': checks}


def elements_in(mdpa_text):
    """Number of element rows in the Begin Elements blocks of an MDPA text."""
    count = 0
    inside = False
    for line in mdpa_text.splitlines():
        s = line.strip()
        if s.startswith('Begin Elements'):
            inside = True
        elif s.startswith('End '):
            inside = False
        elif inside and s and s[0].isdigit():
            count += 1
    return count


def _clipped_area(points, values):
    """Area of the part of a triangle where the linear interpolant of DISTANCE is <= 0."""
    poly = []
    for i in range(3):
        p, q = points[i], points[(i + 1) % 3]
        dp, dq = values[i], values[(i + 1) % 3]
        if dp <= 0:
            poly.append(p)
        if (dp <= 0) != (dq <= 0):
            t = dp / (dp - dq)
            poly.append((p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])))
    if len(poly) < 3:
        return 0.0
    area = 0.0
    for i in range(len(poly)):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % len(poly)]
        area += x1 * y2 - x2 * y1
    return abs(area) / 2


def verify_shake_table(directory):
    """Shake-table sweep: modal response peak, amplification and static limit.

    The generated case composes an eigen pre-stage and a modal harmonic stage
    on the shared model part; the harmonic stage writes vtk_output_harmonic,
    one frame per angular-frequency step TIME = 2*pi*f (the strategy compares
    lambda - TIME^2). Checks: the response peak sits at the vertical-bending
    eigenfrequency within one sweep step; the peak amplification over the
    static deflection under the same acceleration matches 1/(2*zeta) for the
    stiffness-proportional Rayleigh damping at that mode; and the lowest
    frequency response approaches the static deflection.
    """
    directory = pathlib.Path(directory)
    recipe = json.loads((directory / 'recipe.json').read_text())
    spec = recipe['shakeTable']
    beta = float(recipe['problem']['rayleighBeta'])
    checks = {}

    def check(name, value, limit):
        assert math.isfinite(value) and value <= limit, f'{name}: {value} > {limit}'
        checks[name] = {'measured': value, 'maximum': limit}

    log = (directory / 'solver.log').read_text()
    found = re.findall(r'Eigenvalues = \[(.*?)\]', log)
    assert found, 'solver.log carries no eigenvalue list (Eigenvalues = [...])'
    eigenvalues = sorted(float(x) for x in found[-1].replace(',', ' ').split())
    assert len(eigenvalues) >= 2, 'eigen pre-stage computed fewer than two modes'
    freqs = [math.sqrt(lam) / (2 * math.pi) for lam in eigenvalues]
    f_vertical_meas = freqs[1]
    check('eigenfrequency_2_relative_error', abs(f_vertical_meas - spec['fVerticalHz']) / spec['fVerticalHz'], 0.05)
    checks['eigenfrequency_2_Hz'] = f_vertical_meas

    files = sorted((directory / 'vtk_output_harmonic').glob('*.vtk'), key=lambda p: int(p.stem.rsplit('_', 1)[1]))
    assert files, 'No harmonic-stage results (vtk_output_harmonic)'
    f_min, f_max, points = spec['frequencyMinHz'], spec['frequencyMaxHz'], spec['frequencyPoints']
    step_hz = (f_max - f_min) / (points - 1)
    amps = []
    nodes = elements = 0
    fields = {}
    for file in files:
        p, cells, fields = vtk(file)
        nodes, elements = len(p), len(cells)
        amps.append(max(math.sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2) for v in fields['DISPLACEMENT']))
    frame_hz = [f_min + (i + 1) * step_hz for i in range(len(files))]
    peak_i = max(range(len(amps)), key=lambda i: amps[i])
    peak_hz, peak_amp = frame_hz[peak_i], amps[peak_i]

    length = spec['lengthMm'] / 1000
    width = spec['widthMm'] / 1000
    height = spec['heightMm'] / 1000
    young, density = 210000000000.0, 7850.0
    accel = spec['amplitudeG'] * 9.80665
    uniform_load = density * (width * height) * accel
    inertia = width * height ** 3 / 12
    static = uniform_load * length ** 4 / (8 * young * inertia)
    omega2 = 2 * math.pi * f_vertical_meas
    zeta = beta * omega2 / 2
    expected_amp = 1 / (2 * zeta)

    check('peak_frequency_relative_error', abs(peak_hz - f_vertical_meas) / f_vertical_meas, 0.05)
    check('amplification_ratio_error', abs((peak_amp / static) / expected_amp - 1), 0.35)
    check('low_frequency_static_ratio_error', abs(amps[0] / static - 1), 0.35)
    checks['peak_frequency_Hz'] = peak_hz
    checks['peak_amplitude_m'] = peak_amp
    checks['static_deflection_m'] = static
    checks['amplification_over_static'] = peak_amp / static
    checks['expected_amplification'] = expected_amp
    checks['damping_ratio_at_mode_2'] = zeta
    return {'case': 'shake-table', 'python': platform.python_version(), 'kratos': importlib.metadata.version('KratosMultiphysics'),
            'threads': 2, 'nodes': nodes, 'elements': elements, 'fields': list(fields),
            'result': str(files[-1].relative_to(directory)), 'frames': len(files), 'checks': checks}


def verify_two_fluids(directory):
    """Dam-break column under gravity: the level set, the front and the outlet.

    The water is the region where the nodal DISTANCE field is <= 0, so its area
    (each triangle clipped by the linear interpolant) is the conserved quantity.
    The column must collapse (the front moves right), the top outlet must hold
    zero pressure, and every frame must stay finite.
    """
    directory = pathlib.Path(directory)
    recipe = json.loads((directory / 'recipe.json').read_text())
    text = (directory / 'mesh_case.mdpa').read_text()
    parts = set(re.findall(r'Begin SubModelPart (\S+)', text))
    for name in ('Domain', 'Walls', 'Outlet'):
        assert name in parts, f'Missing named region {name} in generated MDPA'
    laws = [m['lawId'] for m in recipe['materials']]
    assert len(laws) >= 2 and laws[0].startswith('phase_1_') and laws[1].startswith('phase_2_'), f'Materials not water-then-air: {laws}'
    assert recipe['materials'][0]['smpPath'] == recipe['materials'][1]['smpPath'] == 'Domain', 'Both fluids belong to the one Domain part'
    frames = sorted((directory / 'vtk_output').glob('FluidModelPart_*.vtk'), key=lambda p: int(p.stem.rsplit('_', 1)[1]))
    assert frames, 'No solver results'
    parameters = json.loads((directory / 'ProjectParameters.json').read_text())
    checks = {}

    def check(name, value, limit):
        assert math.isfinite(value) and value <= limit, f'{name}: {value} > {limit}'
        checks[name] = {'measured': value, 'maximum': limit}

    def check_min(name, value, limit):
        assert math.isfinite(value) and value >= limit, f'{name}: {value} < {limit}'
        checks[name] = {'measured': value, 'minimum': limit}

    areas, fronts, peak_speed, outlet_pressure = [], [], 0.0, 0.0
    for path in frames:
        points, cells, fields = vtk(path)
        distance = [x[0] if isinstance(x, (list, tuple)) else x for x in fields['DISTANCE']]
        pressure = [x[0] if isinstance(x, (list, tuple)) else x for x in fields['PRESSURE']]
        velocity = fields['VELOCITY']
        assert all(math.isfinite(x) for x in distance + pressure), f'{path.name}: non-finite DISTANCE or PRESSURE'
        assert all(math.isfinite(c) for v in velocity for c in v), f'{path.name}: non-finite VELOCITY'
        areas.append(sum(_clipped_area([points[i][:2] for i in cell], [distance[i] for i in cell]) for cell in cells if len(cell) == 3))
        fronts.append(max(points[i][0] for i in range(len(points)) if distance[i] <= 0))
        peak_speed = max(peak_speed, max(math.sqrt(sum(c * c for c in v)) for v in velocity))
        top = [pressure[i] for i in range(len(points)) if points[i][1] > 1 - 1e-9]
        outlet_pressure = max(outlet_pressure, max(abs(x) for x in top))
    area0 = areas[0]
    check('column_area_error_at_start', abs(area0 - 0.8) / 0.8, 0.01)
    check('water_area_drift', max(abs(a - area0) for a in areas) / area0, 0.02)
    check_min('front_advance_m', fronts[-1] - 1.0, 0.5)
    check('peak_speed_m_per_s', peak_speed, 10.0)
    check('outlet_pressure_error_Pa', outlet_pressure, 1e-6)
    checks['water_area_m2'] = {'first': area0, 'last': areas[-1]}
    checks['front_x_m'] = {'first': 1.0, 'last': fronts[-1]}
    checks['material_order'] = laws[:2]
    points, cells, fields = vtk(frames[-1])
    return {'case': 'two-fluids', 'python': platform.python_version(), 'kratos': importlib.metadata.version('KratosMultiphysics'),
            'threads': 2, 'nodes': len(points), 'elements': elements_in(text), 'fields': sorted(fields),
            'result': str(frames[-1].relative_to(directory)), 'frames': len(frames),
            'end_time': parameters['problem_data']['end_time'], 'checks': checks}


def verify_wind_tunnel(directory):
    """Wizard sphere tunnel: the report's plan against the solver's answer.

    A steady RANS k-omega SST run on the generated tunnel. The wall y+ the
    solver writes on the body is compared with the first-layer y+ the plan
    promised; the drag coefficient is recorded as informational (no
    published benchmark at this Reynolds number). Inlet/outlet flux closes
    the mass balance.
    """
    directory = pathlib.Path(directory)
    recipe = json.loads((directory / 'recipe.json').read_text())
    plan, report = recipe['plan'], recipe['report']
    parameters = json.loads((directory / 'ProjectParameters.json').read_text())
    files = result_series(directory / 'vtk_output')
    assert files, 'No solver results'
    p, cells, fields = vtk(files[-1])
    checks = {}

    def check(name, value, limit):
        assert math.isfinite(value) and value <= limit, f'{name}: {value} > {limit}'
        checks[name] = {'measured': value, 'maximum': limit}

    def check_min(name, value, limit):
        assert math.isfinite(value) and value >= limit, f'{name}: {value} < {limit}'
        checks[name] = {'measured': value, 'minimum': limit}

    # Neither Y_PLUS (ComputeYPlusProcess) nor RANS_Y_PLUS (the wall
    # formulation) reaches the nodal VTK — both live on the conditions —
    # so the measured y+ is reconstructed from the solution itself, as for
    # the RANS obstacle case: u_tau from the wall-normal velocity gradient
    # at shoulder stations (stagnation and base bleed excluded by sector),
    # y+ from the first-row height. The body STL is meshed fine enough that
    # the snapped wall sits within a millimetre of the analytic sphere.
    radius = plan['body']['size'][0] / 2
    viscosity = plan['flow']['viscosity']
    density = plan['flow']['density']
    nu = viscosity / density
    velocity = fields['VELOCITY']
    wall = [i for i, xyz in enumerate(p) if abs(math.dist(xyz, [0, 0, 0]) - radius) <= 0.002]
    assert len(wall) >= 100, f'Only {len(wall)} wall-adjacent result nodes'
    interior = [i for i, xyz in enumerate(p) if math.dist(xyz, [0, 0, 0]) - radius > 0.003]
    yplus = []
    for i in wall:
        ang = math.degrees(math.acos(max(-1.0, min(1.0, p[i][0] / radius))))
        if not 45 < ang < 135:
            continue
        x, y, z = p[i]
        j = min(interior, key=lambda k: math.dist(p[k], [x, y, z]))
        h = math.dist(p[j], [x, y, z])
        dut = (math.sqrt(sum(v * v for v in velocity[j])) - math.sqrt(sum(v * v for v in velocity[i]))) / h
        if dut <= 0:
            continue
        yplus.append(h * math.sqrt(nu * dut) / nu)
    assert len(yplus) >= 100, f'Only {len(yplus)} shoulder stations for the y+ check'
    mean_yplus = sum(yplus) / len(yplus)
    planned = report['firstLayer']['yPlus']
    checks['wall_y_plus_nodes'] = len(wall)
    checks['wall_y_plus_mean'] = mean_yplus
    checks['wall_y_plus_planned'] = planned
    checks['wall_y_plus_measured_over_planned'] = mean_yplus / planned
    # Both independent reconstructions (this secant and nut/(kappa·h))
    # agree, and the number is steady across steps — but it reads about half
    # the flat-plate plan basis: a sphere boundary layer under pressure
    # gradient and separation is not a flat plate, and the secant under-reads
    # a logarithmic profile. The check is order-of-magnitude agreement that
    # catches a wrong layer (y+ ~ 5 or ~ 2000), not a calibration.
    check('wall_y_plus_ratio_limit', mean_yplus / planned, 2.5)
    check_min('wall_y_plus_ratio_minimum', mean_yplus / planned, 0.4)
    checks['wall_y_plus_log_layer_share'] = sum(1 for v in yplus if 30 <= v <= 300) / len(yplus)

    # The wizard's MMG passes drift the far-field faces ~1e-5 off the plan
    # extents, so the planes are read off the solution mesh itself.
    xmin = min(xyz[0] for xyz in p)
    xmax = max(xyz[0] for xyz in p)
    velocity = fields['VELOCITY']
    inlet = _face_flux(p, cells, velocity, xmin, -1.0, tol=1e-6)
    outlet = _face_flux(p, cells, velocity, xmax, +1.0, tol=1e-6)
    checks['inlet_flux_m3_per_s'] = inlet
    checks['outlet_flux_m3_per_s'] = outlet
    check('flux_imbalance_relative', abs(inlet + outlet) / abs(inlet), 0.05)

    # The steady run may still breathe with vortex shedding at the final
    # step, so the check reads the mean over the last ten steps (as for the
    # RANS obstacle), not the phase-dependent final one.
    drag_files = sorted(directory.glob('*_drag.dat'))
    assert drag_files, 'No drag monitor output'
    rows = [line.split() for line in drag_files[0].read_text().splitlines() if line.strip() and not line.startswith('#')]
    assert len(rows) >= 10, 'Drag monitor output holds no settled steps'
    drag_x = sum(float(r[1]) for r in rows[-10:]) / 10
    check_min('drag_x_N', drag_x, 0)
    rho = plan['flow']['density']
    speed = plan['flow']['speed']
    # A half model integrates the force over half the body.
    area = plan['body']['frontalArea'] * (0.5 if plan.get('domain', {}).get('halfModel') else 1.0)
    cd = drag_x / (0.5 * rho * speed**2 * area)
    checks['drag_coefficient_informational'] = cd
    checks['drag_steps'] = len(rows)
    checks['drag_final_N'] = float(rows[-1][1])
    return {'case': 'wind-tunnel', 'python': platform.python_version(), 'kratos': importlib.metadata.version('KratosMultiphysics'),
            'threads': 2, 'nodes': len(p), 'elements': len(cells), 'fields': list(fields),
            'result': str(files[-1].relative_to(directory)), 'frames': len(files),
            'end_time': parameters['problem_data']['end_time'], 'checks': checks}
def _verify(case, directory):
    # recipe.json is the generator's recipe (generate.mjs writes it): only fsi
    # uses `mok` for dispatch, and the published/generated coupled dirs always
    # carry it. Tool-only flows (the scripted AI tutorial stages a case in the
    # app directly) have none — treat that as "no fsi/mok recipe".
    recipe_path = pathlib.Path(directory) / 'recipe.json'
    recipe = json.loads(recipe_path.read_text()) if recipe_path.exists() else {}
    if case == 'fsi' and recipe.get('mok'):
        return verify_mok(directory)
    if case in ('fsi', 'cosim'):
        return verify_coupled(case, directory)
    # These cases do not produce a VTK timeline (eigen writes modes,
    # two-fluids is generation-only), so they dispatch before the generic
    # ProjectParameters/VTK read below.
    if case == 'rans':
        return verify_rans(directory)
    if case in ('eigen', 'eigen-coarse', 'eigen-fine'):
        return verify_eigen(directory)
    if case == 'eigen-free-free':
        return verify_eigen_freefree(directory)
    if case == 'two-fluids':
        return verify_two_fluids(directory)
    if case == 'wind-tunnel':
        return verify_wind_tunnel(directory)
    if case == 'shake-table':
        return verify_shake_table(directory)
    directory = pathlib.Path(directory)
    parameters = json.loads((directory / 'ProjectParameters.json').read_text())
    files = result_series(directory / 'vtk_output')
    assert files, 'No solver results'
    p, cells, fields = vtk(files[-1])
    checks = {}

    def check(name, value, limit):
        assert math.isfinite(value) and value <= limit, f'{name}: {value} > {limit}'
        checks[name] = {'measured': value, 'maximum': limit}

    def check_min(name, value, limit):
        assert math.isfinite(value) and value >= limit, f'{name}: {value} < {limit}'
        checks[name] = {'measured': value, 'minimum': limit}

    if case == 'conjugate-channel':
        # Air at 300 K forced at 0.1 m/s over an aluminium slab whose base
        # is fixed at 350 K; gravity off (forced convection — with the
        # Boussinesq force on, the coupled fluid Newton iteration diverges
        # within ~20 steps on the pinned runtime and the temperature
        # coupling explodes; with it off every step converges). 60 s
        # transient (3000 steps at dt = 0.02). The coupling evidence is the
        # solver's own log lines. Thermal quantities are a transient
        # snapshot — the heat wave has penetrated ~67 mm of the 100 mm slab
        # at t = 60 s — so heat pickup and thermal resistance are reported,
        # not balanced against a steady conduction estimate.
        fluid_series = sorted((directory / 'vtk_output').glob('FluidModelPart_*.vtk'), key=lambda q: int(q.stem.rsplit('_', 1)[1]))
        solid_series = sorted((directory / 'vtk_output').glob('ThermalModelPart_*.vtk'), key=lambda q: int(q.stem.rsplit('_', 1)[1]))
        assert fluid_series and solid_series, 'CHT case wrote only one domain series'
        fp, fcells, ff = vtk(fluid_series[-1])
        sp, _scells, sf = vtk(solid_series[-1])
        p, cells, fields = fp, fcells, ff
        files = fluid_series
        log_text = (directory / 'solver.log').read_text()
        check('coupling_unconverged_steps', max(0, len(fluid_series) - log_text.count('Converged in')), 0)
        check('nan_coupling_residuals', log_text.count('Relative residual: nan'), 0)
        check('fluid_nonconvergences', log_text.count('Fluid solver did not converge'), 0)
        ftemps = [t[0] for t in ff['TEMPERATURE']]
        stemps = [t[0] for t in sf['TEMPERATURE']]
        check('fluid_temperature_undershoot_K', 300 - min(ftemps), 8)
        check_min('fluid_max_temperature_K', max(ftemps), 320)
        check_min('solid_min_temperature_K', min(stemps), 300)
        check('solid_temperature_overshoot_K', max(stemps) - 350, 0.5)
        iface_t = [t for (pt, t) in zip(sp, stemps) if abs(pt[1]) < 1e-9]
        interface_mean = sum(iface_t) / len(iface_t)
        check_min('interface_mean_temperature_K', interface_mean, 310)
        v_in = [ff['VELOCITY'][i][0] for i, pt in enumerate(fp) if abs(pt[0]) < 1e-9]
        v_out = [ff['VELOCITY'][i][0] for i, pt in enumerate(fp) if abs(pt[0] - 1.0) < 1e-9]
        t_out = [ff['TEMPERATURE'][i][0] for i, pt in enumerate(fp) if abs(pt[0] - 1.0) < 1e-9]
        mean_v_in = sum(v_in) / len(v_in)
        mean_v_out = sum(v_out) / len(v_out)
        check('mass_flux_imbalance_relative', abs(mean_v_in - mean_v_out) / mean_v_in, 0.02)
        # Hydraulic diameter of the 300 x 100 mm duct; inlet Reynolds number.
        reynolds = 1.2 * 0.1 * (2 * 0.3 * 0.1 / 0.4) / 1.8e-5
        check('inlet_reynolds_number', reynolds, 2300)
        # Node-mean outlet temperature (the warm layer hugs the interface,
        # where the corner nodes carry the interface temperature at both
        # faces; the inlet reference is therefore the imposed 300 K, not
        # the contaminated inlet-face mean).
        outlet_mean = sum(t_out) / len(t_out)
        rise = outlet_mean - 300
        check_min('outlet_bulk_rise_K', rise, 0.5)
        q_air = 1.2 * 0.1 * (0.3 * 0.1) * 1005 * rise
        checks['heat_pickup_W'] = q_air
        checks['thermal_resistance_K_per_W'] = 50 / q_air if q_air > 0 else float('nan')
        checks['interface_mean_temperature_K'] = interface_mean
        checks['steps'] = len(fluid_series)
    elif case == 'buoyancy-cavity':
        # Square cavity, hot left wall (350 K) / cold right wall (293.15 K),
        # adiabatic top/bottom, air. At Ra ~ 8e5 the plume is unsteady, so
        # wall fluxes are time-averaged over the last 200 frames (50 s);
        # the reference is the de Vahl Davis square-cavity benchmark
        # (Nu = 8.82 at Ra = 1e6, Pr = 0.71), scaled to this Ra with the
        # benchmark-range exponent 0.29. (The MacGregor-Emery correlation
        # reads ~50% higher here and disagrees with the benchmark.)
        mdpa_text = (directory / 'mesh.mdpa').read_text()
        elems = {}
        _in = False
        for _line in mdpa_text.splitlines():
            _s = _line.strip()
            if _s.startswith('Begin Elements'): _in = True; continue
            if _s.startswith('End Elements'): _in = False
            if _in and _s:
                _q = _s.split()
                try: elems[int(_q[0])] = [int(v) for v in _q[2:]]
                except ValueError: pass
        tris = [c for c in elems.values() if len(c) == 3]
        L = 0.05
        k_cond = 0.024
        def wall_flux(pts, temps, x_wall):
            total, weight = 0.0, 0.0
            for tri in tris:
                tri0 = [i - 1 for i in tri]  # MDPA ids are 1-based
                on_wall = [i for i in tri0 if abs(pts[i][0] - x_wall) < 1e-9]
                if len(on_wall) != 2: continue
                (x0, y0), (x1, y1), (x2, y2) = [(pts[i][0], pts[i][1]) for i in tri0]
                (t0, t1, t2) = [temps[i] for i in tri0]
                det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
                if abs(det) < 1e-18: continue
                dtdx = ((t1 - t0) * (y2 - y0) - (t2 - t0) * (y1 - y0)) / det
                edge_len = abs(y1 - y0)  # wall edges are vertical segments
                total += dtdx * edge_len; weight += edge_len
            return -k_cond * total / weight if weight else float('nan')
        window = files[-200:]
        q_hots, q_colds = [], []
        for path in window:
            fp, _cells, ff = vtk(path)
            ft = [t[0] for t in ff['TEMPERATURE']]
            q_hots.append(wall_flux(fp, ft, 0.0))
            q_colds.append(wall_flux(fp, ft, L))
        q_hot = sum(q_hots) / len(q_hots)
        q_cold = sum(q_colds) / len(q_colds)
        nu = q_hot * L / (k_cond * (350 - 293.15))
        nu_fluid = 1.8e-5 / 1.225
        alpha_fluid = k_cond / (1.225 * 1006)
        rayleigh = 9.81 * (1 / 293.15) * (350 - 293.15) * L ** 3 / (nu_fluid * alpha_fluid)
        nu_expected = 8.82 * (rayleigh / 1e6) ** 0.29
        check('nusselt_relative_error', abs(nu - nu_expected) / nu_expected, 0.25)
        check('wall_heat_balance_relative', abs(q_hot - abs(q_cold)) / abs(q_hot), 0.15)
        temps = [t[0] for t in fields['TEMPERATURE']]
        overshoot = max(293.15 - min(temps), max(temps) - 350)
        check('temperature_overshoot_K', overshoot, 2.0)
        vmax = max(abs(vv) for v in fields['VELOCITY'] for vv in v)
        check_min('max_velocity_m_per_s', vmax, 0.01)
        checks['nusselt_number'] = nu
        checks['nusselt_expected'] = nu_expected
        checks['rayleigh_number'] = rayleigh
        checks['hot_wall_heat_flux_W_m2'] = q_hot
        checks['cold_wall_heat_flux_W_m2'] = q_cold
        checks['averaged_frames'] = len(window)
    elif case in ('end-loaded', 'end-loaded-coarse', 'end-loaded-fine'):
        checks = _end_loaded(files, recipe)
    elif case in ('structural', 'structural-coarse', 'structural-fine'):
        uz = max(abs(v[2]) for v in fields['DISPLACEMENT']) * 1000
        reference = (0.1 * 4 * 18**4) / (8 * 210000 * (4 * 5**3 / 12))
        beam_error = abs(uz - reference) / reference
        if case == 'structural':
            check('beam_displacement_relative_error', beam_error, 0.25)
        assert 'VON_MISES_STRESS' in fields
        checks['max_abs_z_displacement_mm'] = uz
        checks['beam_reference_mm'] = reference
        checks['max_von_mises_Pa'] = max(v[0] for v in fields['VON_MISES_STRESS'])
        if case in ('structural-coarse', 'structural-fine'):
            checks['beam_displacement_relative_error'] = {
                'status': 'passed' if beam_error <= 0.25 else 'failed',
                'measured': beam_error, 'maximum': 0.25}
        if case in ('structural', 'structural-coarse', 'structural-fine'):
            recipe_path = directory / 'recipe.json'
            recipe = json.loads(recipe_path.read_text()) if recipe_path.exists() else {}
            pressure = next((a['values']['value'] for a in recipe.get('assignments', []) if a['conditionId'] == 'surfacePressure'), None)
            if pressure is None:
                force_error, moment_error, force, moment, unavailable = None, None, None, None, 'Surface-pressure assignment is unavailable'
            else:
                force_error, moment_error, force, moment, unavailable = _beam_equilibrium(directory, p, cells, fields, pressure)
            # A fixed support reaction and the integrated face traction must
            # balance force and moment independently; preserve the measured
            # residuals even when they exceed these review limits.
            if unavailable:
                checks['support_force_balance_relative'] = {'status': 'indeterminate', 'measured': None, 'maximum': 0.05, 'reason': unavailable}
                checks['support_moment_balance_relative'] = {'status': 'indeterminate', 'measured': None, 'maximum': 0.08, 'reason': unavailable}
            else:
                checks['support_force_balance_relative'] = {'status': 'passed' if force_error <= 0.05 else 'failed', 'measured': force_error, 'maximum': 0.05}
                checks['support_moment_balance_relative'] = {'status': 'passed' if moment_error <= 0.08 else 'failed', 'measured': moment_error, 'maximum': 0.08}
                checks['applied_force_N'] = force
                checks['applied_moment_Nm'] = moment
            checks['raw_history'] = [{
                'frame': frame_time,
                'max_abs_z_displacement_mm': max(abs(value[2]) for value in frame_fields['DISPLACEMENT']) * 1000,
            } for frame_time, frame_fields in _read_vtk_history(files) if 'DISPLACEMENT' in frame_fields]
    elif case == 'adaptive-l':
        # Two-arm frame deflection under tip load P=2000 N: the horizontal arm
        # (corner centroid x=10 mm to the tip, Lh=80 mm) bends PLh^3/(3EI);
        # the vertical arm (base to corner centroid, Lv=70 mm) rotates at its
        # top under the corner moment M=P*80mm plus its shear P
        # (M*Lv/(EI) + P*Lv^2/(2EI)), and that rotation carries the tip down
        # over Lh. I = t*b^3/12 with t=10 mm, b=20 mm for both arms.
        recipe = json.loads((directory / 'recipe.json').read_text())
        cycles = recipe['cycles']
        deflections = [c['tipDeflectionMm'] for c in cycles]
        ei = 210000000000 * (0.01 * 0.02**3 / 12)
        lh, lv, load_n = 0.08, 0.07, 2000
        theta = load_n * lh * lv / ei + load_n * lv**2 / (2 * ei)
        reference = (load_n * lh**3 / (3 * ei) + theta * lh) * 1000
        check('tip_deflection_relative_error', abs(deflections[-1] - reference) / reference, 0.35)
        check_min('corner_refinement_factor', cycles[0]['cornerElementSizeMm'] / cycles[-1]['cornerElementSizeMm'], 2.5)
        change0 = abs(deflections[1] - deflections[0]); change1 = abs(deflections[2] - deflections[1])
        check('deflection_change_ratio', change1 / max(change0, 1e-12), 1.0)
        check_min('peak_stress_growth_factor', cycles[-1]['maxVonMisesPa'] / cycles[0]['maxVonMisesPa'], 1.0)
        checks['tip_deflections_mm'] = deflections
        checks['frame_reference_mm'] = reference
        checks['corner_element_sizes_mm'] = [c['cornerElementSizeMm'] for c in cycles]
        checks['max_von_mises_Pa'] = [c['maxVonMisesPa'] for c in cycles]
    elif case == 'thermal':
        xmin, xmax = min(v[0] for v in p), max(v[0] for v in p)
        check('linear_temperature_error_K', max(abs(t[0] - (300 + 100 * (v[0] - xmin) / (xmax - xmin))) for v, t in zip(p, fields['TEMPERATURE'])), 0.001)
    elif case in ('thermal-convective', 'thermal-generation', 'thermal-generation-coarse', 'thermal-generation-fine',
                  'heated-slab', 'heated-slab-coarse', 'heated-slab-fine'):
        # Both variants are prismatic bars (18 x 4 x 5 mm, k = 1) with insulated
        # sides, so the 1D closed forms are exact in 3D; expectations are
        # recomputed from the recipe's own assignments and materials.
        recipe = json.loads((directory / 'recipe.json').read_text())
        conductivity = next(m['values']['CONDUCTIVITY'] for m in recipe['materials'])
        xmin, xmax = min(v[0] for v in p), max(v[0] for v in p)
        ymin, ymax = min(v[1] for v in p), max(v[1] for v in p)
        zmin, zmax = min(v[2] for v in p), max(v[2] for v in p)
        length = xmax - xmin
        area = (ymax - ymin) * (zmax - zmin)
        temps = fields.get('TEMPERATURE')
        if case.startswith('heated-slab') and temps is None:
            missing = 'TEMPERATURE result field was not written; the thermal profile and boundary flux cannot be recovered'
            for name, limit in (('heated_slab_peak_temperature_error_K', 2.0),
                                ('heated_slab_profile_error_K', 2.0),
                                ('insulated_face_flux_relative', 0.05),
                                ('fixed_face_heat_balance_relative', 0.05)):
                checks[name] = {'status': 'indeterminate', 'measured': None, 'maximum': limit, 'reason': missing}
            checks['raw_history'] = []
        elif case == 'thermal-convective':
            face = next(a['values'] for a in recipe['assignments'] if a['conditionId'] == 'thermalFace')
            hot = next(a['values']['value'] for a in recipe['assignments'] if a['conditionId'] == 'temperature')
            ambient = face['ambientTemperature']
            h = face['convectionCoefficient']
            r_cond = length / (conductivity * area)
            r_conv = 1 / (h * area)
            end_expected = ambient + (hot - ambient) * r_conv / (r_cond + r_conv)
            end_nodes = [t[0] for v, t in zip(p, temps) if abs(v[0] - xmin) < 1e-9]
            end_measured = sum(end_nodes) / len(end_nodes)
            check('convective_end_temperature_error_K', abs(end_measured - end_expected), 0.5)
            check('convective_profile_error_K', max(abs(t[0] - (end_expected + (hot - end_expected) * (v[0] - xmin) / length)) for v, t in zip(p, temps)), 0.5)
            checks['convective_end_temperature_K'] = end_measured
            checks['convective_end_expected_K'] = end_expected
            checks['heat_flow_W'] = (hot - ambient) / (r_cond + r_conv)
        elif case.startswith('heated-slab'):
            generation = next(a['values']['value'] for a in recipe['assignments'] if a['conditionId'] == 'heatFlux')
            fixed = next(a['values']['value'] for a in recipe['assignments'] if a['conditionId'] == 'temperature')
            # Use the declared dimensions, independent of rounded VTK coordinates.
            length = 0.018
            peak_expected = fixed + generation * length ** 2 / (2 * conductivity)
            profile_error = max(abs(t[0] - (fixed + generation / (2 * conductivity) * (length ** 2 - (v[0] - xmin) ** 2)))
                                for v, t in zip(p, temps))
            peak_error = abs(max(t[0] for t in temps) - peak_expected)
            q_left, q_right, q_generated = _heat_balance(p, cells, temps, conductivity, generation)
            expected_power = generation * length * 0.004 * 0.005
            scale = abs(expected_power)
            insulation_error = None if q_left is None else abs(q_left) / scale
            balance = None if q_right is None else abs(q_right - expected_power) / scale
            checks['heated_slab_peak_temperature_error_K'] = _bounded(peak_error, 2.0, 'Missing peak')
            checks['heated_slab_profile_error_K'] = _bounded(profile_error, 2.0, 'Missing profile')
            checks['insulated_face_flux_relative'] = {
                **_bounded(insulation_error, 0.05, 'No insulated boundary triangles'),
                'signConvention': 'outward conductive flux is -k grad(T)·n; insulated face expects zero'}
            checks['fixed_face_heat_balance_relative'] = {
                **_bounded(balance, 0.05, 'No fixed-temperature boundary triangles'),
                'signConvention': 'positive is heat leaving the solid through the fixed-temperature face'}
            checks['fixed_face_flux_W_m2'] = None if q_right is None else q_right / area
            checks['expected_flux_W_m2'] = generation * length
            checks['peak_rise_K'] = max(t[0] for t in temps) - fixed
            checks['peak_rise_expected_K'] = peak_expected - fixed
            checks['peak_temperature_K'] = max(t[0] for t in temps)
            checks['peak_temperature_expected_K'] = peak_expected
            checks['insulated_face_flux_W'] = q_left
            checks['fixed_face_outward_flux_W'] = q_right
            checks['generated_heat_W'] = q_generated
            checks['raw_history'] = [{
                'frame': frame_time,
                'peak_temperature_K': max(value[0] for value in frame_fields['TEMPERATURE']),
            } for frame_time, frame_fields in _read_vtk_history(files) if 'TEMPERATURE' in frame_fields]
        else:
            generation = next(a['values']['value'] for a in recipe['assignments'] if a['conditionId'] == 'heatFlux')
            fixed = next(a['values']['value'] for a in recipe['assignments'] if a['conditionId'] == 'temperature')
            peak_expected = fixed + generation * length ** 2 / (8 * conductivity)
            peak_error = abs(max(t[0] for t in temps) - peak_expected)
            profile_error = max(abs(t[0] - (fixed + generation / (2 * conductivity) * (v[0] - xmin) * (xmax - v[0]))) for v, t in zip(p, temps))
            checks['generation_peak_temperature_error_K'] = {'measured': peak_error, 'maximum': 0.5}
            checks['generation_profile_error_K'] = {'measured': profile_error, 'maximum': 0.5}
            checks['generation_peak_temperature_K'] = max(t[0] for t in temps)
            checks['generation_peak_expected_K'] = peak_expected
            q_left, q_right, q_generated = _heat_balance(p, cells, temps, conductivity, generation)
            scale = max(abs(q_generated), 1e-12)
            balance = None if q_left is None or q_right is None else abs(q_left + q_right - q_generated) / scale
            checks['generated_heat_balance_relative'] = _bounded(balance, 0.05, 'Missing end-face triangles')
            checks['heat_flux_left_W'] = q_left
            checks['heat_flux_right_W'] = q_right
            checks['generated_heat_W'] = q_generated
            checks['check_status'] = {
                'generation_peak_temperature_error_K': 'passed' if peak_error <= 0.5 else 'failed',
                'generation_profile_error_K': 'passed' if profile_error <= 0.5 else 'failed',
                'generated_heat_balance_relative': checks['generated_heat_balance_relative']['status'],
            }
            checks['raw_history'] = [{
                'time': frame_time,
                'peak_temperature_K': max(value[0] for value in frame_fields['TEMPERATURE']),
                'mean_temperature_K': sum(value[0] for value in frame_fields['TEMPERATURE']) / len(frame_fields['TEMPERATURE']),
            } for frame_time, frame_fields in _read_vtk_history(files)]
    elif case == 'plate-hole':
        # Quarter plate (50 x 100 mm, hole r = 10 mm at the corner) in plane
        # stress under 100 MPa traction on the +X cut edge. Kirsch/Heywood:
        # gross-section Kt(d/W) with d/W = 0.2 (full width 100 mm).
        recipe = json.loads((directory / 'recipe.json').read_text())
        sigma = abs(next(a['values']['value'] for a in recipe['assignments'] if a['conditionId'] == 'surfacePressure'))
        radius = 0.010
        ratio = 0.02 / 0.1
        kt = 3 - 3.13 * ratio + 3.66 * ratio ** 2 - 1.53 * ratio ** 3
        expected_peak = kt * sigma
        vm = fields['VON_MISES_STRESS']
        peak = max(t[0] for t in vm)
        check('peak_von_mises_relative_error', abs(peak - expected_peak) / expected_peak, 0.30)
        checks['peak_von_mises_Pa'] = peak
        checks['peak_von_mises_expected_Pa'] = expected_peak
        checks['stress_concentration_factor'] = peak / sigma
        peak_at = p[max(range(len(p)), key=lambda i: vm[i][0])]
        peak_radius = math.hypot(peak_at[0], peak_at[1])
        check('peak_stress_radius_m', peak_radius, 0.013)
        check_min('peak_stress_min_radius_m', peak_radius, 0.009)
        reaction = fields['REACTION']
        applied = sigma * max(v[1] for v in p)  # quarter section height, per unit thickness (plane stress)
        rx = sum(r[0] for v, r in zip(p, reaction) if abs(v[0]) < 1e-9 and v[1] > radius * 1.01)
        ry = sum(r[1] for v, r in zip(p, reaction) if abs(v[1]) < 1e-9 and v[0] > radius * 1.01)
        check('symmetry_reaction_balance_relative_error', abs(abs(rx) - applied) / applied, 0.05)
        check('symmetry_shear_reaction_residual_relative', abs(ry) / applied, 0.02)
        checks['symmetry_reaction_x_N'] = rx
        checks['symmetry_reaction_y_N'] = ry
        xmax = max(v[0] for v in p)
        load_ux = [d[0] for v, d in zip(p, fields['DISPLACEMENT']) if abs(v[0] - xmax) < 1e-9]
        check_min('load_face_mean_ux_m', sum(load_ux) / len(load_ux), 1e-6)
    elif case in ('thermal-stress-clamped', 'thermal-stress-free'):
        # Uniform +50 K over the reference temperature. Clamped: interior
        # stress is -E*alpha*dT (mid-slice mean, away from end restraint).
        # Free: tip expansion is alpha*dT*L and the interior is stress-free.
        recipe = json.loads((directory / 'recipe.json').read_text())
        mat = recipe['materials'][0]['values']
        young, alpha = mat['YOUNG_MODULUS'], mat['THERMAL_EXPANSION_COEFFICIENT']
        delta_t = (next(a['values']['value'] for a in recipe['assignments'] if a['conditionId'] == 'temperature')
                   - mat.get('REFERENCE_TEMPERATURE', 293.15))
        xmin, xmax = min(v[0] for v in p), max(v[0] for v in p)
        length = xmax - xmin
        mid = (xmin + xmax) / 2
        band = [t[0] / 1e6 for v, t in zip(p, fields['VON_MISES_STRESS']) if abs(v[0] - mid) < 0.001]
        if case == 'thermal-stress-clamped':
            expected = young * alpha * delta_t / 1e6
            measured = sum(band) / len(band)
            check('clamped_bar_stress_relative_error', abs(measured - expected) / expected, 0.15)
            checks['clamped_bar_stress_MPa'] = measured
            checks['clamped_bar_expected_MPa'] = expected
            check('clamped_bar_max_axial_displacement_m', max(abs(d[0]) for d in fields['DISPLACEMENT']), 2e-6)
        else:
            tip = [d[0] for v, d in zip(p, fields['DISPLACEMENT']) if abs(v[0] - xmax) < 1e-9]
            measured = sum(tip) / len(tip)
            expected = alpha * delta_t * length
            check('free_bar_expansion_relative_error', abs(measured - expected) / expected, 0.10)
            checks['free_bar_tip_expansion_m'] = measured
            checks['free_bar_expected_m'] = expected
            check('free_bar_interior_stress_MPa', sum(band) / len(band), 2.0)
    elif case == 'thermal-stress-bimetal':
        # Timoshenko bimetal curvature for equal-thickness layers:
        # kappa = 6*dalpha*dT*(1+m)^2 / (h*(3*(1+m)^2 + (1+m*n)*(m^2 + 1/(m*n))))
        # with m = t1/t2 = 1, n = E1/E2 (steel/aluminium). Tip deflection of
        # the clamped strip is kappa*L^2/2, downward (aluminium on top).
        recipe = json.loads((directory / 'recipe.json').read_text())
        by_part = {m['smpPath']: m['values'] for m in recipe['materials']}
        steel, alu = by_part['Steel'], by_part['Alu']
        delta_t = (next(a['values']['value'] for a in recipe['assignments'] if a['conditionId'] == 'temperature')
                   - steel.get('REFERENCE_TEMPERATURE', 293.15))
        m_ratio = 1.0
        n_ratio = steel['YOUNG_MODULUS'] / alu['YOUNG_MODULUS']
        dalpha = alu['THERMAL_EXPANSION_COEFFICIENT'] - steel['THERMAL_EXPANSION_COEFFICIENT']
        total_h = 0.004
        kappa = (6 * dalpha * delta_t * (1 + m_ratio) ** 2
                 / (total_h * (3 * (1 + m_ratio) ** 2 + (1 + m_ratio * n_ratio) * (m_ratio ** 2 + 1 / (m_ratio * n_ratio)))))
        xmax = max(v[0] for v in p)
        length = xmax - min(v[0] for v in p)
        tip_uy = [d[1] for v, d in zip(p, fields['DISPLACEMENT']) if abs(v[0] - xmax) < 1e-9]
        measured = sum(tip_uy) / len(tip_uy)
        expected = kappa * length ** 2 / 2
        check('bimetal_tip_deflection_relative_error', abs(abs(measured) - expected) / expected, 0.30)
        check_min('bimetal_tip_downward_m', -measured, 2e-4)
        checks['bimetal_tip_deflection_m'] = measured
        checks['bimetal_expected_deflection_m'] = -expected
    elif case == 'fluid':
        recipe = json.loads((directory / 'recipe.json').read_text())
        obstacle = recipe['obstacle']
        width = obstacle['widthMm'] / 1000
        height = obstacle['heightMm'] / 1000
        cx, cy = (v / 1000 for v in obstacle['centerMm'])
        radius = obstacle['radiusMm'] / 1000
        inlet_speed = next(a['values']['modulus'] for a in recipe['assignments'] if a['conditionId'] == 'inlet')
        density = next(m['values']['DENSITY'] for m in recipe['materials'])
        viscosity = next(m['values']['DYNAMIC_VISCOSITY'] for m in recipe['materials'])
        reynolds = density * inlet_speed * (2 * radius) / viscosity
        mdpa = (directory / 'mesh_case.mdpa').read_text()
        for name in ('Domain', 'Inlet', 'Outlet', 'Walls', 'Obstacle'):
            assert f'Begin SubModelPart {name}\n' in mdpa, f'Missing named region {name} in generated MDPA'
        velocity, pressure = fields['VELOCITY'], fields['PRESSURE']
        check('inlet_velocity_error_m_per_s', max(math.dist(v, [inlet_speed, 0, 0]) for xyz, v in zip(p, velocity) if abs(xyz[0]) < 1e-8), 1e-6)
        check('outlet_pressure_error_Pa', max(abs(v[0]) for xyz, v in zip(p, pressure) if abs(xyz[0] - width) < 1e-8), 1e-6)
        def flux(x):
            boundary = sorted((xyz[1], v[0]) for xyz, v in zip(p, velocity) if abs(xyz[0] - x) < 1e-8)
            assert len(boundary) >= 2
            return sum((b[0] - a[0]) * (a[1] + b[1]) / 2 for a, b in zip(boundary, boundary[1:]))
        check('flux_imbalance_m2_per_s', abs(flux(0) - flux(width)), 0.001)
        checks['inlet_flux_m2_per_s'] = flux(0)
        checks['outlet_flux_m2_per_s'] = flux(width)
        obstacle_nodes = [v for xyz, v in zip(p, velocity) if abs(math.hypot(xyz[0] - cx, xyz[1] - cy) - radius) <= 0.0015]
        assert len(obstacle_nodes) >= 24, f'Obstacle boundary has only {len(obstacle_nodes)} sampled result nodes'
        check('obstacle_no_slip_speed_m_per_s', max(math.sqrt(v[0]**2 + v[1]**2) for v in obstacle_nodes), 2e-5)
        wake = [v[0] for xyz, v in zip(p, velocity)
                if cx + 1.5 * radius <= xyz[0] <= cx + 5 * radius and abs(xyz[1] - cy) <= 0.35 * radius]
        assert wake, 'The refined near-wake sample contains no result nodes'
        check_min('near_wake_velocity_deficit_m_per_s', inlet_speed - min(wake), 0.025)
        check_min('pressure_range_Pa', max(v[0] for v in pressure) - min(v[0] for v in pressure), 0.05)
        checks['reynolds_number'] = reynolds
        checks['obstacle_boundary_nodes'] = len(obstacle_nodes)
        checks['wake_sample_nodes'] = len(wake)
        checks['minimum_near_wake_axial_velocity_m_per_s'] = min(wake)
        checks['pressure_minimum_Pa'] = min(v[0] for v in pressure)
        checks['pressure_maximum_Pa'] = max(v[0] for v in pressure)
    elif case == 'potential-flow':
        potential = fields['VELOCITY_POTENTIAL']
        errors = []


        for cell in cells:
            assert len(cell) == 3
            a, b, c = [p[i] for i in cell]
            fa, fb, fc = [potential[i][0] for i in cell]
            dx1, dy1, dx2, dy2 = b[0]-a[0], b[1]-a[1], c[0]-a[0], c[1]-a[1]
            det = dx1*dy2-dx2*dy1
            gradient = [((fb-fa)*dy2-(fc-fa)*dy1)/det, (dx1*(fc-fa)-dx2*(fb-fa))/det]
            errors.append(math.dist(gradient, [10.2, 0]))
        check('potential_gradient_error_m_per_s', max(errors), 0.001)
    elif case == 'shallow-water':
        check('depth_error_m', max(abs(v[0]-1) for v in fields['HEIGHT']), 1e-6)
        check('momentum_m2_per_s', max(math.sqrt(sum(x*x for x in v)) for v in fields['MOMENTUM']), 1e-6)
        volume = 0
        for cell in cells:
            assert len(cell) == 3
            a, b, c = [p[i] for i in cell]
            area = abs((b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1]))/2
            volume += area * sum(fields['HEIGHT'][i][0] for i in cell)/3
        check('water_volume_error_m3', abs(volume-4), 1e-6)
        checks['water_volume_m3'] = volume
    else:
        raise ValueError(case)
    recipe = json.loads((directory / 'recipe.json').read_text()) if (directory / 'recipe.json').exists() else {}
    return {'case': case, 'python': platform.python_version(), 'kratos': importlib.metadata.version('KratosMultiphysics'),
            'threads': 2, 'nodes': len(p), 'elements': len(cells), 'fields': list(fields),
            'result': str(files[-1].relative_to(directory)), 'frames': len(files),
            'end_time': parameters['problem_data']['end_time'],
            **({'verificationFamily': recipe['verificationFamily'], 'verificationLevel': recipe['verificationLevel'],
                'meshSize': recipe.get('options', {}).get('sizeMin')} if recipe.get('verificationFamily') else {}),
            'checks': checks}


# Why each limit is where it is. Every bounded check must have an entry (verify() fails otherwise), and the text is recorded
# beside the measured value in verification.json, so a limit is never a bare number.
_EXACT_INLET = 'The inlet velocity is a Dirichlet condition the solver imposes exactly; anything above round-off means it was not applied.'
_EXACT_OUTLET = 'The outlet pressure is a Dirichlet condition (zero) the solver imposes exactly; anything above round-off means it was not applied.'
_WAKE = 'Flow past a bluff body must leave a velocity deficit behind it; a missing deficit means the obstacle had no effect.'
_PRESSURE = 'A flow past an obstacle needs a pressure difference to drive it; a flat field means the flow physics did not run.'
LIMIT_REASONS = {
    'beam_displacement_relative_error': 'Euler-Bernoulli theory ignores shear and the 3D clamped end, so a short 4 x 5 x 18 mm solid cannot match it exactly; 25 % still separates the right physics from a wrong load, support or modulus.',
    'tip_deflection_relative_error': 'The two-arm frame formula neglects shear deformation and treats the solid 20x20 mm corner block as a frame joint (which stiffens the real bracket), together worth tens of percent on these stubby arms; 35 % still separates the right load path from a wrong support, load or modulus — the coarse cycle sits far outside it.',
    'peak_frequency_relative_error': 'The sweep steps are about 517 Hz (4 % of the mode), so the sampled peak can sit at most about one step from the eigenfrequency; 5 % still separates the right mode from its neighbour 20 % away.',
    'eigenfrequency_2_relative_error': 'The pre-stage eigenvalue must reproduce the eigen tutorial\u2019s vertical-bending frequency on this mesh (same geometry and mesh settings); 5 % bounds eigensolver tolerance.',
    'amplification_ratio_error': 'The sampled peak misses the exact resonance by up to half a sweep step and the modal basis truncates at 20 modes, together worth tens of percent against 1/(2*zeta); 35 % still separates the set damping from none (peak limited only by step offset, ~2x too high) or double.',
    'low_frequency_static_ratio_error': 'At 0.1x the mode frequency the dynamic amplification is 1/(1-r^2) = 1.01 with the other modes contributing their quasi-static share; 35 % bounds modal truncation of the residual flexibility.',
    'corner_refinement_factor': 'Error-driven adaptation must concentrate elements at the re-entrant corner: the smallest corner element at least 2.5x finer than the coarse cycle proves the indicator drove refinement there, not uniform growth.',
    'deflection_change_ratio': 'Successive cycle changes must shrink as the mesh converges: a growing change means the adaptation is not converging the quantity.',
    'peak_stress_growth_factor': 'The re-entrant corner is a stress singularity, so the recovered peak von Mises stress must not decrease under refinement; growth confirms the corner field is being captured rather than smoothed away.',
    'linear_temperature_error_K': 'Steady conduction between two fixed-temperature faces with constant conductivity is exactly linear; the solve must reproduce it to well under a millikelvin.',
    'coupling_unconverged_steps': 'ConjugateHeatTransferSolver prints "Converged in N iterations" per accepted step; a step without that line ended on the iteration cap. The tutorial case is only credible if the partitioned coupling converged every step (3000 of 3000 when published).',
    'nan_coupling_residuals': 'A NaN relative residual is the signature of the unstable coupling (temperatures exploding between iterations); the published run has none.',
    'fluid_nonconvergences': 'The fluid Newton iteration must converge every step: its failures precede the coupling blow-up seen in development when the Boussinesq force is left on. Zero is required; the published run has none.',
    'fluid_temperature_undershoot_K': 'Galerkin wiggle on a 25 mm mesh lets the coldest fluid nodes dip a few kelvin below the 300 K inlet; 8 K bounds numerical wiggle while still catching a genuinely diverging thermal solve.',
    'fluid_max_temperature_K': 'The fluid can only be heated by the 350 K slab through the interface; exceeding 320 K somewhere proves the heat wave arrived (the published run peaks at ~329 K at the interface).',
    'solid_min_temperature_K': 'After 60 s the heat wave (sqrt(alpha t) ~ 67 mm) has warmed the whole 100 mm slab past the air temperature; a minimum below 300 K would mean unphysical cooling or a dead solid solve.',
    'solid_temperature_overshoot_K': 'The slab is bounded by its 350 K base condition and a ~300-330 K interface; anything above 350.5 K is solver overshoot, not physics.',
    'interface_mean_temperature_K': 'The solid-side interface mean temperature is the heat-arrival evidence: ~329 K when published, against a 310 K floor that still separates "wave arrived" from "interface still cold".',
    'mass_flux_imbalance_relative': 'For incompressible flow the face-mean axial velocity at outlet must match the imposed inlet value; 2% bounds node-mean quadrature on a developing profile.',
    'inlet_reynolds_number': 'The duct Reynolds number (~1000) confirms the laminar regime the slip-wall channel model assumes; above 2300 the case would need a turbulence model it does not carry.',
    'outlet_bulk_rise_K': 'Node-mean outlet temperature minus the imposed 300 K inlet: the air must measurably warm (published ~2.6 K on this estimator). The warm layer hugs the interface, so the estimator is crude — hence a 0.5 K floor, not a balance claim.',
    'nusselt_relative_error': 'Referenced to the de Vahl Davis square-cavity benchmark (Nu = 8.82 at Ra = 1e6, Pr = 0.71) scaled to this Ra: the Boussinesq model is stretched at DeltaT/T ~ 0.19, the boundary layer is a few elements thick, and the plume is unsteady (hence the time average); 25% still separates developed convection from conduction-only (Nu ~ 1) or a wrong-side gravity. The MacGregor-Emery correlation reads ~50% higher at this Ra and is not used.',
    'wall_heat_balance_relative': 'Time-averaged over the last 200 frames with adiabatic top/bottom walls, the heat in at the hot wall must leave at the cold wall; 15% bounds gradient recovery on a coarse boundary-layer mesh.',
    'temperature_overshoot_K': 'A bounded natural-convection solve stays between the wall temperatures (2 K for contact/Galerkin wiggle); excursion far beyond that is the signature of the unstable coupling reported during development.',
    'max_velocity_m_per_s': 'A developed cavity plume at Ra ~ 8e5 moves at cm/s scale; below 0.01 m/s the buoyancy force is effectively not acting (wrong gravity sign/magnitude or missing Boussinesq process).',
    'convective_end_temperature_error_K': 'Series conduction-plus-convection resistance is exact for this prismatic bar with insulated sides; half a kelvin separates the right coefficient from a missing or wrong condition.',
    'convective_profile_error_K': 'With uniform h and insulated sides the exact profile is linear between the fixed end and the series-resistance surface temperature; half a kelvin bounds discretisation error only.',
    'generation_peak_temperature_error_K': 'Uniform generation between isothermal ends has the exact peak T0 + qL²/(8k); half a kelvin separates the right source strength from a missing or mis-scaled one.',
    'generation_profile_error_K': 'The exact profile is the parabola T0 + q/(2k)(x-xmin)(xmax-x); half a kelvin bounds discretisation error only.',
    'end_deflection_relative_error': 'Mean downward end displacement versus FL³/(3EI). The 25% allowance covers tetrahedral stiffness, transverse shear and clamp effects.',
    'support_force_balance_relative': 'The integrated traction and the summed support reactions must balance; 5% allows finite-element reaction recovery error while detecting a missing or misdirected load/support.',
    'support_moment_balance_relative': 'The moment of the integrated traction about the support centroid must balance the support reaction moment; 8% allows coarse surface and nodal integration error.',
    'beam_displacement_relative_error': 'Euler-Bernoulli theory neglects shear and end effects in the 3D solid; 25% is a broad analytical sanity bound, not a calibrated prediction.',
    'generated_heat_balance_relative': 'At steady state, outward conductive heat through the two end faces equals volumetric generation integrated over the domain; 5% allows face-gradient recovery error.',
    'heated_slab_peak_temperature_error_K': 'For uniform generation, an insulated face and a fixed-temperature face give a peak rise qL²/(2k); 2 K separates the declared source and conductivity from a missing load while allowing coarse-mesh error.',
    'heated_slab_profile_error_K': 'The one-dimensional insulated/fixed slab solution is T_fixed + q(L²-x²)/(2k); 2 K is a discretization allowance, not a fitted reference.',
    'insulated_face_flux_relative': 'The insulated boundary has zero normal conductive flux; 5% of total generated heat bounds finite-element gradient recovery while exposing an incorrectly assigned thermal boundary.',
    'fixed_face_heat_balance_relative': 'At steady state the fixed-temperature face removes the heat generated in the slab; the sign is outward-positive and 5% allows boundary-gradient recovery error.',
    'peak_von_mises_relative_error': 'Nodal-averaged von Mises stress at a curved hole surface overshoots the continuum peak with linear triangles (measured +17-23 % over refinement), and Heywood\'s chart value itself carries a few percent; 30 % still separates the right Kt from a missing hole (peak = remote stress) or a wrong load.',
    'peak_stress_radius_m': 'The stress peak must sit on the hole surface at the crown, 10 mm from the centre; a peak far from the hole means the concentration is somewhere else entirely.',
    'peak_stress_min_radius_m': 'The stress peak must sit on the hole surface at the crown, 10 mm from the centre; a peak far from the hole means the concentration is somewhere else entirely.',
    'symmetry_reaction_balance_relative_error': 'Equilibrium: the symmetry-plane reaction balances the applied traction on the quarter section; 5 % bounds nodal reaction recovery error.',
    'symmetry_shear_reaction_residual_relative': 'By symmetry the net shear reaction on the horizontal cut plane is zero; 2 % of the applied load bounds recovery error.',
    'load_face_mean_ux_m': 'Positive mean displacement of the loaded face proves the traction is tensile (pulling out), not compressive; a sign error flips this.',
    'clamped_bar_stress_relative_error': 'A fully clamped bar heated uniformly carries -E*alpha*dT in its interior; 15 % covers the triaxial end restraint decaying from the fixed faces at this 6:1 aspect, and separates the right expansion coefficient from a missing thermal law (zero stress).',
    'clamped_bar_max_axial_displacement_m': 'Both ends are fixed, so axial displacement vanishes everywhere in the exact solution; 2 micrometres bounds solver and recovery noise.',
    'free_bar_expansion_relative_error': 'A bar free to expand lengthens by alpha*dT*L exactly; 10 % separates the right coefficient and temperature rise from a missing thermal law (no movement).',
    'free_bar_interior_stress_MPa': 'Away from the fixed end the free bar is stress-free; 2 MPa bounds the end-restraint field that decays within about one section depth.',
    'bimetal_tip_deflection_relative_error': 'Timoshenko bimetal curvature assumes perfect bonding and plane sections; the clamped end restrains curvature over about one strip thickness and shear deformation softens the strip, together measured at about 20 % here — 30 % still separates the right sign, layer order and expansion mismatch from any of those wrong.',
    'bimetal_tip_downward_m': 'The aluminium layer on top expands more, so the strip must curl downward; an upward tip means the layers or the sign of the mismatch are swapped.',
    'inlet_velocity_error_m_per_s': _EXACT_INLET,
    'inlet_profile_error_m_per_s': _EXACT_INLET,
    'outlet_pressure_error_Pa': _EXACT_OUTLET,
    'flux_imbalance_m2_per_s': 'An incompressible steady flow conserves volume flux; inlet and outlet fluxes differ only by the boundary-node trapezoid sum.',
    'obstacle_no_slip_speed_m_per_s': 'No-slip is imposed on the obstacle; the allowance covers solver tolerance and result nodes sampled within 1.5 mm of the circle.',
    'near_wake_velocity_deficit_m_per_s': _WAKE,
    'pressure_range_Pa': _PRESSURE,
    'potential_gradient_error_m_per_s': 'A uniform stream has a linear potential, so every element gradient equals the freestream velocity; 1 mm/s is far below any modelling difference.',
    'depth_error_m': 'A still basin keeps its initial depth; any change beyond 1 micrometre is a numerical artefact.',
    'momentum_m2_per_s': 'A still basin has no momentum; the limit is solver round-off.',
    'water_volume_error_m3': 'Water in a closed basin is conserved: depth times area must stay at the initial 4 m3.',
    'inlet_face_mean_m_per_s': 'Interior inlet nodes carry the imposed profile; the allowance covers the two corner nodes that follow the moving wall (no-slip coupling).',
    'ale_mass_balance_error': 'Net flux through inlet and outlet equals minus the volume change of the moving fluid domain; the trapezoid rule over a few samples of a fast transient is coarse, hence 35 %.',
    'peak_structure_displacement_m': 'Proves the structure moved at all; a coupled run with a frozen structure would pass every flow check.',
    'peak_structure_displacement_limit_m': 'Bounds the deflection to a physically sensible 20 mm; more signals divergence.',
    'ale_area_balance_error': 'The 2D counterpart of the ALE balance, integrated over the whole run; 2 % bounds the trapezoid and mesh-motion error.',
    'tip_ux_peak_m_minimum': 'Proves the wall deflected at all.',
    'tip_ux_peak_vs_published_error_m': 'Compared with the published ~8.3 cm peak; 20 mm is the spread a different discretisation and time step earn.',
    'tip_ux_final_vs_published_error_m': 'Compared with the published ~6.2 cm at 25 s; 15 mm is the spread a different discretisation earns.',
    'mean_wall_y_plus': 'Wall functions need the first cell in the log layer: y+ at least 30.',
    'mean_wall_y_plus_limit': 'Wall functions need the first cell in the log layer: y+ at most 300.',
    'turbulent_kinetic_energy_maximum': 'Turbulence must be produced somewhere; an all-zero field means the model was inactive.',
    'turbulent_kinetic_energy_undershoot_ratio': 'k is non-negative by definition; 10 % of the peak bounds numerical undershoot.',
    'turbulent_viscosity_maximum': 'Eddy viscosity must be positive somewhere for the model to act.',
    'turbulent_viscosity_minimum': 'Eddy viscosity cannot be negative; the limit is round-off.',
    'drag_x_N_per_m': 'Drag opposes the flow, so its streamwise component is positive.',
    'drag_coefficient_minimum': 'A band that catches orders-of-magnitude errors in the drag monitor, not a calibration against a benchmark.',
    'drag_coefficient_maximum': 'A band that catches orders-of-magnitude errors in the drag monitor, not a calibration against a benchmark.',
    'drag_vs_momentum_relative_error': 'The monitored drag must agree with the momentum budget of the channel to 15 %; the budget neglects wall shear.',
    'column_area_error_at_start': 'The level set must reproduce the initial water column area (0.8 m2) to 1 %.',
    'water_area_drift': 'Level-set advection conserves the water area to 2 % over the run.',
    'front_advance_m': 'A dam break must advance; a stationary front means the flow never started.',
    'peak_speed_m_per_s': 'Speeds stay bounded for a dam break at this scale; larger values signal blow-up.',
    'wall_y_plus_ratio_limit': 'Measured over planned wall y+: a sphere boundary layer is not the flat plate the plan assumes, so only order-of-magnitude agreement is asked.',
    'wall_y_plus_ratio_minimum': 'Measured over planned wall y+: the secant reconstruction under-reads a logarithmic profile, so 0.4 is the floor of order-of-magnitude agreement.',
    'flux_imbalance_relative': 'Mass balance of the 3D tunnel: tetrahedral inlet and outlet faces earn a few percent, so 5 % catches a missing boundary, not discretisation error.',
    'drag_x_N': 'Drag opposes the flow, so its streamwise component is positive.',
    'first_lateral_frequency_relative_error': 'The 18 x 4 x 5 mm solid has a 6:1 length aspect, so shear and rotary inertia move it off Euler-Bernoulli by several percent; the tolerance is per mesh level in the recipe (coarse 30 %, published and fine 10 %).',
    'second_vertical_frequency_relative_error': 'The 18 x 4 x 5 mm solid has a 6:1 length aspect, so shear and rotary inertia move it off Euler-Bernoulli by several percent; the tolerance is per mesh level in the recipe (coarse 30 %, published and fine 10 %).',
    'first_lateral_timoshenko_relative_error': 'Timoshenko theory adds shear deformation and rotary inertia to Euler-Bernoulli; the tolerance is per mesh level (coarse 30 %, published 10 %, fine 5 %) and the three levels converge toward this reference.',
    'second_vertical_timoshenko_relative_error': 'Timoshenko theory adds shear deformation and rotary inertia to Euler-Bernoulli; the tolerance is per mesh level (coarse 30 %, published 10 %, fine 5 %) and the three levels converge toward this reference.',
    'rigid_modes_reported_count': 'The pinned shift-invert eigensolver does not return the six rigid-body modes of a free-free body (at sigma=0 it returns garbage from the singular stiffness; shifted, elastic modes only) — zero reported is the documented, probed behaviour this pins.',
    'freefree_first_bending_relative_error': 'Free-free first bending (beta*L = 4.7300) with the Timoshenko correction, large at this 6:1 aspect; 15 % separates the right mode identification from a wrong one.',
    'freefree_second_bending_relative_error': 'Free-free strong-axis first bending (beta*L = 4.7300) with the Timoshenko correction; 15 % separates the right mode identification from a wrong one.',
    'freefree_axial_relative_error': 'The first axial rod mode (1/(2L))sqrt(E/rho) must appear in the returned set; lateral-inertia (Rayleigh-Love) corrections at this aspect are a few percent, hence 5 %.',
}


def verify(case, directory):
    """Run the case's checks and attach the reason for every limit (no bounded check may lack one)."""
    report = _verify(case, directory)
    missing = []
    for name, row in report['checks'].items():
        if isinstance(row, dict) and ('maximum' in row or 'minimum' in row):
            if name in LIMIT_REASONS:
                row.setdefault('reason', LIMIT_REASONS[name])
            else:
                missing.append(name)
    assert not missing, f'limits without a stated reason: {", ".join(missing)} (add them to LIMIT_REASONS)'
    return report


def _scale_displacement(points, cells, fields):
    fields['DISPLACEMENT'] = [[3 * c for c in row] for row in fields['DISPLACEMENT']]


def _warm_one_node(points, cells, fields):
    fields['TEMPERATURE'][0][0] += 0.01


def _tilt_potential(points, cells, fields):
    for xyz, row in zip(points, fields['VELOCITY_POTENTIAL']):
        row[0] += 0.5 * xyz[0]


def _raise_depth(points, cells, fields):
    for row in fields['HEIGHT']:
        row[0] += 0.01


def _warm_everything(points, cells, fields):
    for row in fields['TEMPERATURE']:
        row[0] += 5.0


def _cool_fluid(points, cells, fields):
    # Only the fluid series carries VELOCITY; the solid's TEMPERATURE is untouched.
    if 'VELOCITY' in fields:
        for row in fields['TEMPERATURE']:
            row[0] -= 20.0


def _halve_velocity(points, cells, fields):
    if 'VELOCITY' not in fields:
        return
    for row in fields['VELOCITY']:
        for i in range(3):
            row[i] *= 0.5


def _sixteenth_velocity(points, cells, fields):
    for row in fields['VELOCITY']:
        for i in range(3):
            row[i] /= 16.0


def _shift_distance(points, cells, fields):
    if 'DISTANCE' in fields:
        for row in fields['DISTANCE']:
            row[0] += 0.05


def _scale_eigenvalues(text, path):
    def repl(m):
        vals = [float(x) * 1.44 for x in m.group(1).replace(',', ' ').split()]
        return 'Eigenvalues = [' + ', '.join(repr(v) for v in vals) + ']'
    return re.sub(r'Eigenvalues = \[(.*?)\]', repl, text)


def _inject_rigid_mode(text, path):
    def repl(m):
        vals = sorted(float(x) for x in m.group(1).replace(',', ' ').split())
        vals[0] = 1.0
        return 'Eigenvalues = [' + ', '.join(repr(v) for v in vals) + ']'
    return re.sub(r'Eigenvalues = \[(.*?)\]', repl, text)


def _lift_outlet_pressure(points, cells, fields):
    xmax = max(xyz[0] for xyz in points)
    for xyz, row in zip(points, fields['PRESSURE']):
        if abs(xyz[0] - xmax) < 1e-8:
            row[0] += 1.0


# case -> (what is wrong with the data, the check that must catch it, perturbation). Post-processing controls: each one
# proves the named check fails on wrong data. Solver-side controls (coarse mesh, dropped condition, one iteration) need a re-solve
# and are not run here.
NEGATIVE_CONTROLS = {
    'structural': ('displacement three times too large', 'beam_displacement_relative_error', _scale_displacement),
    'thermal': ('one node 10 mK off the linear profile', 'linear_temperature_error_K', _warm_one_node),
    'potential-flow': ('potential tilted by 0.5 m/s', 'potential_gradient_error_m_per_s', _tilt_potential),
    'shallow-water': ('basin 1 cm too deep', 'depth_error_m', _raise_depth),
    'fluid': ('outlet pressure lifted by 1 Pa (condition dropped)', 'outlet_pressure_error_Pa', _lift_outlet_pressure),
    'buoyancy-cavity': ('every temperature shifted +5 K', 'temperature_overshoot_K', _warm_everything),
    'conjugate-channel': ('fluid temperatures cooled 20 K (interface heat lost)', 'fluid_temperature_undershoot_K', _cool_fluid),
    'shake-table': ('displacement amplified threefold at every frequency', 'amplification_ratio_error', _scale_displacement),
    'rans': ('velocity halved everywhere (inlet condition effectively dropped)', 'inlet_velocity_error_m_per_s', _halve_velocity),
    'wind-tunnel': ('velocity scaled to 1/16 everywhere (wall gradient lost)', 'wall_y_plus_ratio_minimum', _sixteenth_velocity),
    'fsi': ('fluid velocity halved everywhere (inlet condition effectively dropped)', 'inlet_velocity_error_m_per_s', _halve_velocity),
    'cosim': ('fluid velocity halved everywhere (inlet condition effectively dropped)', 'inlet_velocity_error_m_per_s', _halve_velocity),
    'fsi-mok': ('fluid velocity halved everywhere (inlet profile effectively dropped)', 'inlet_profile_error_m_per_s', _halve_velocity),
    'eigen': ('eigenvalues scaled by 1.44 in the solver log (frequencies 1.2x)', 'first_lateral_frequency_relative_error', None, _scale_eigenvalues),
    'two-fluids': ('level set shifted +0.05 m (column shrunk)', 'column_area_error_at_start', _shift_distance),
    'eigen-free-free': ('a rigid-body mode injected at ~0 Hz in the solver log', 'rigid_modes_reported_count', None, _inject_rigid_mode),
}


def negative_controls(case, directory):
    """Each control must make exactly its named check fail; anything else (passing, or failing elsewhere) is an error.

    A control spec is (what, expected check, field mutation[, log mutation]).
    The fsi case dispatches on recipe['mok'], so its mok control registers
    under 'fsi-mok' and is resolved here. A log mutation rewrites solver.log
    reads for the duration of the run (the eigen verifier reads only the log).
    """
    global _MUTATE
    entry_case = case
    if case == 'fsi':
        recipe_path = pathlib.Path(directory) / 'recipe.json'
        if recipe_path.exists() and json.loads(recipe_path.read_text()).get('mok'):
            entry_case = 'fsi-mok'
    assert entry_case in NEGATIVE_CONTROLS, f'no negative control for case {case}'
    spec = NEGATIVE_CONTROLS[entry_case]
    what, expected = spec[0], spec[1]
    mutate = spec[2] if len(spec) > 2 else None
    mutate_log = spec[3] if len(spec) > 3 else None
    _MUTATE = mutate
    orig_read = pathlib.Path.read_text
    if mutate_log is not None:
        def patched(self, *args, **kwargs):
            text = orig_read(self, *args, **kwargs)
            return mutate_log(text, self) if self.name == 'solver.log' else text
        pathlib.Path.read_text = patched
    try:
        verify(case, directory)
    except AssertionError as err:
        message = str(err)
        assert message.startswith(expected), f'control "{what}" failed the wrong check: {message}'
        return {'case': case, 'control': what, 'expected': expected, 'detected': True, 'message': message}
    finally:
        _MUTATE = None
        pathlib.Path.read_text = orig_read
    raise AssertionError(f'control "{what}" was NOT detected: {expected} still passed')


if __name__ == '__main__':
    if sys.argv[1] == '--controls':
        print(json.dumps(negative_controls(sys.argv[2], sys.argv[3]), indent=2))
    else:
        print(json.dumps(verify(sys.argv[1], sys.argv[2]), indent=2))

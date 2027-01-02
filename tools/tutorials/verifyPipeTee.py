"""Mass balance and pressure loss of a pipe tee, from the results that pipeTee.mjs computes."""

import argparse
import json
import math
from pathlib import Path

RADIUS = 0.01
DENSITY = 1000.0
VISCOSITY = 0.02
# The open ends: the axis that the pipe follows, where it ends, and the sign of the flow into the tee along that axis.
ENDS = {'Run': (0, -0.05, 1), 'Branch': (1, 0.05, -1), 'Out': (0, 0.12, -1)}
FACES = {
    4: [(0, 2, 1), (0, 1, 3), (0, 3, 2), (1, 2, 3)],
    8: [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)],
}
MAX_IMBALANCE = 0.005
MAX_DIFFERENCE = 0.025
MAX_GRADIENT_ERROR = 0.06
MAX_CHANGE = 0.001


def read_vtk(path):
    """Points, cells, velocity and pressure of a legacy text VTK file."""
    lines = Path(path).read_text().split('\n')
    starts = {line.split()[0]: i for i, line in enumerate(lines) if line[:1].isalpha()}

    def rows(key):
        i = starts[key]
        return lines[i + 1:i + 1 + count]

    count = int(lines[starts['POINTS']].split()[1])
    points = [tuple(map(float, line.split())) for line in rows('POINTS')]
    velocity = [tuple(map(float, line.split())) for line in rows('VELOCITY')]
    pressure = [float(line) for line in rows('PRESSURE')]
    count = int(lines[starts['CELLS']].split()[1])
    cells = [tuple(map(int, line.split()[1:])) for line in rows('CELLS')]
    return points, cells, velocity, pressure


def integrate(corners, values):
    """Area of a flat face, and the integral over it of values given at its corners."""
    def cross(a, b):
        return math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])

    if len(corners) == 3:
        a, b, c = corners
        area = cross([q - p for p, q in zip(a, b)], [q - p for p, q in zip(a, c)]) / 2
        return area, area * sum(values) / 3
    area = total = 0.0
    g = 1 / math.sqrt(3)
    for s in (-g, g):
        for t in (-g, g):
            shape = [(1 - s) * (1 - t) / 4, (1 + s) * (1 - t) / 4, (1 + s) * (1 + t) / 4, (1 - s) * (1 + t) / 4]
            ds = [-(1 - t) / 4, (1 - t) / 4, (1 + t) / 4, -(1 + t) / 4]
            dt = [-(1 - s) / 4, -(1 + s) / 4, (1 + s) / 4, (1 - s) / 4]
            weight = cross([sum(d * p[k] for d, p in zip(ds, corners)) for k in range(3)],
                           [sum(d * p[k] for d, p in zip(dt, corners)) for k in range(3)])
            area += weight
            total += weight * sum(n * v for n, v in zip(shape, values))
    return area, total


def measure(frame):
    points, cells, velocity, pressure = frame
    if not all(math.isfinite(v) for v in pressure) or not all(math.isfinite(c) for v in velocity for c in v):
        raise ValueError('The result holds values that are not finite')
    flow, area, mean = {}, {}, {}
    for name, (axis, at, sign) in ENDS.items():
        on = {i for i, p in enumerate(points) if abs(p[axis] - at) < 1e-9}
        a = q = p = 0.0
        for cell in cells:
            if sum(i in on for i in cell) < 3:
                continue
            for face in FACES[len(cell)]:
                ids = [cell[k] for k in face]
                if all(i in on for i in ids):
                    corners = [points[i] for i in ids]
                    part, through = integrate(corners, [sign * velocity[i][axis] for i in ids])
                    a += part
                    q += through
                    p += integrate(corners, [pressure[i] for i in ids])[1]
        if not a:
            raise ValueError(f'No cell ends at {name}')
        flow[name], area[name], mean[name] = q, a, p / a
    entering = flow['Run'] + flow['Branch']
    if not entering > 0:
        raise ValueError('Nothing flows into the tee')
    # Well past the tee, the pressure along the wall falls as in a straight pipe.
    wall = [(p[0], pressure[i]) for i, p in enumerate(points)
            if abs(math.hypot(p[1], p[2]) - RADIUS) < 1e-6 and 0.079 < p[0] < 0.111]
    x, y = (sum(v) / len(wall) for v in zip(*wall))
    gradient = -sum((a - x) * (b - y) for a, b in wall) / sum((a - x)**2 for a, _ in wall)
    poiseuille = 8 * VISCOSITY * -flow['Out'] / (math.pi * RADIUS**4)
    return dict(
        cells={n: sum(len(c) == n for c in cells) for n in FACES},
        nodes=len(points),
        flow={name: DENSITY * q for name, q in flow.items()},
        imbalance=abs(-flow['Out'] / entering - 1),
        bore=area['Out'] / (math.pi * RADIUS**2) - 1,
        loss={name: mean[name] - mean['Out'] for name in ('Run', 'Branch')},
        gradient_error=gradient / poiseuille - 1,
    )


def run(directory):
    """The last two saved steps of a run, so that a flow that still changes is noticed."""
    files = sorted(Path(directory).glob('vtk_output/*_0_*.vtk'), key=lambda f: int(f.stem.rsplit('_', 1)[1]))
    if len(files) < 2:
        raise ValueError(f'{directory} holds fewer than two saved steps')
    before, last = (measure(read_vtk(f)) for f in files[-2:])
    last['change'] = max(abs(last['loss'][k] / before['loss'][k] - 1) for k in last['loss'])
    return last


def checks(hexahedra, tetrahedra, control):
    """Each series runs from the coarse to the fine mesh. The control leaves out the orthogonal subscales."""
    runs = hexahedra + tetrahedra
    apart = [max(abs(h['loss'][k] / t['loss'][k] - 1) for k in h['loss']) for h, t in zip(hexahedra, tetrahedra)]
    series = [[abs(r['gradient_error']) for r in s] for s in (hexahedra, tetrahedra)]
    return dict(
        mass_balance=all(r['imbalance'] <= MAX_IMBALANCE for r in runs),
        steady=all(r['change'] <= MAX_CHANGE for r in runs + [control]),
        cells_not_mixed=all(r['cells'][4] == 0 for r in hexahedra) and all(r['cells'][8] == 0 for r in tetrahedra),
        same_loss=apart[-1] <= MAX_DIFFERENCE and apart == sorted(apart, reverse=True),
        straight_pipe=all(s[-1] <= MAX_GRADIENT_ERROR and s == sorted(s, reverse=True) for s in series),
        lost_mass_detected=control['imbalance'] > MAX_IMBALANCE,
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--hexahedra', nargs='+', required=True, help='run folders, coarse to fine')
    parser.add_argument('--tetrahedra', nargs='+', required=True, help='run folders, coarse to fine')
    parser.add_argument('--control', required=True, help='run folder without orthogonal subscales')
    parser.add_argument('--report', type=Path)
    args = parser.parse_args()
    hexahedra, tetrahedra = ([run(d) for d in s] for s in (args.hexahedra, args.tetrahedra))
    control = run(args.control)
    verdict = checks(hexahedra, tetrahedra, control)
    for directory, r in zip(args.hexahedra + args.tetrahedra + [args.control], hexahedra + tetrahedra + [control]):
        print(f"{Path(directory).name}: {sum(r['cells'].values())} cells, in {1000 * (r['flow']['Run'] + r['flow']['Branch']):.4f} g/s, "
              f"imbalance {r['imbalance']:.3%}, loss {r['loss']['Run']:.3f} and {r['loss']['Branch']:.3f} Pa, "
              f"gradient {r['gradient_error']:+.2%}, bore {r['bore']:+.2%}, last step {r['change']:.1e}")
    if args.report:
        args.report.write_text(json.dumps(dict(hexahedra=hexahedra, tetrahedra=tetrahedra, control=control, checks=verdict), indent=2) + '\n')
    print(json.dumps(verdict))
    if not all(verdict.values()):
        raise SystemExit('The pipe-tee study is outside its limits: ' + ', '.join(k for k, ok in verdict.items() if not ok))


if __name__ == '__main__':
    main()

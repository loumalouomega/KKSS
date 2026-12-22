//! Uniform 2D bucket grid over bounding boxes. Queries return a superset of the
//! overlapping boxes in ascending index order, so callers keep the "lowest
//! matching index wins" and summation-order behaviour of a plain linear scan.

/// `[xmin, ymin, xmax, ymax]`.
pub(crate) type Box2 = [f64; 4];

pub(crate) fn triangle_box(tri: &[[f64; 2]; 3]) -> Box2 {
    [
        tri[0][0].min(tri[1][0]).min(tri[2][0]),
        tri[0][1].min(tri[1][1]).min(tri[2][1]),
        tri[0][0].max(tri[1][0]).max(tri[2][0]),
        tri[0][1].max(tri[1][1]).max(tri[2][1]),
    ]
}

pub(crate) fn boxes_overlap(a: &Box2, b: &Box2) -> bool {
    a[2] >= b[0] && b[2] >= a[0] && a[3] >= b[1] && b[3] >= a[1]
}

pub(crate) struct Grid {
    origin: [f64; 2],
    inverse: [f64; 2],
    size: [usize; 2],
    starts: Vec<u32>,
    items: Vec<u32>,
    seen: Vec<bool>,
}

/// The cell map is monotone, so two boxes that overlap always share a cell.
/// Float-to-int casts saturate, which clamps points left of the origin.
fn cell(value: f64, origin: f64, inverse: f64, size: usize) -> usize {
    (((value - origin) * inverse) as usize).min(size - 1)
}

impl Grid {
    pub(crate) fn new(boxes: &[Box2]) -> Self {
        let mut all = [f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY];
        for b in boxes {
            all = [all[0].min(b[0]), all[1].min(b[1]), all[2].max(b[2]), all[3].max(b[3])];
        }
        let extent = [all[2] - all[0], all[3] - all[1]];
        // About one cell per box, split by the aspect ratio of the domain.
        let target = boxes.len().clamp(1, 4096) as f64;
        let columns = (target * extent[0] / extent[1]).sqrt();
        let nx = if columns.is_finite() { columns.clamp(1.0, target) } else { target };
        let mut size = [nx as usize, ((target / nx) as usize).max(1)];
        // Large boxes cover many cells. Coarsen until the lists stay small.
        loop {
            let scale = |i: usize| if extent[i] > 0.0 { size[i] as f64 / extent[i] } else { 0.0 };
            let mut grid = Grid {
                origin: [all[0], all[1]],
                inverse: [scale(0), scale(1)],
                size,
                starts: vec![0; size[0] * size[1] + 1],
                items: Vec::new(),
                seen: vec![false; boxes.len()],
            };
            let mut total = 0usize;
            for b in boxes {
                let [x0, y0, x1, y1] = grid.range(b);
                total += (x1 - x0 + 1) * (y1 - y0 + 1);
            }
            if total <= 16 * boxes.len() || size == [1, 1] {
                grid.fill(boxes, total);
                return grid;
            }
            size = [(size[0] / 2).max(1), (size[1] / 2).max(1)];
        }
    }

    fn range(&self, b: &Box2) -> [usize; 4] {
        [
            cell(b[0], self.origin[0], self.inverse[0], self.size[0]),
            cell(b[1], self.origin[1], self.inverse[1], self.size[1]),
            cell(b[2], self.origin[0], self.inverse[0], self.size[0]),
            cell(b[3], self.origin[1], self.inverse[1], self.size[1]),
        ]
    }

    fn fill(&mut self, boxes: &[Box2], total: usize) {
        for b in boxes {
            let [x0, y0, x1, y1] = self.range(b);
            for y in y0..=y1 {
                for x in x0..=x1 {
                    self.starts[y * self.size[0] + x + 1] += 1;
                }
            }
        }
        for i in 1..self.starts.len() {
            self.starts[i] += self.starts[i - 1];
        }
        let mut next = self.starts.clone();
        self.items = vec![0; total];
        for (index, b) in boxes.iter().enumerate() {
            let [x0, y0, x1, y1] = self.range(b);
            for y in y0..=y1 {
                for x in x0..=x1 {
                    let slot = &mut next[y * self.size[0] + x];
                    self.items[*slot as usize] = index as u32;
                    *slot += 1;
                }
            }
        }
    }

    fn list(&self, x: usize, y: usize) -> &[u32] {
        let c = y * self.size[0] + x;
        &self.items[self.starts[c] as usize..self.starts[c + 1] as usize]
    }

    /// Ascending candidates whose box may contain the point.
    pub(crate) fn at(&self, point: [f64; 2]) -> &[u32] {
        self.list(
            cell(point[0], self.origin[0], self.inverse[0], self.size[0]),
            cell(point[1], self.origin[1], self.inverse[1], self.size[1]),
        )
    }

    /// Ascending, unique candidates whose box may overlap `b`.
    pub(crate) fn query(&mut self, b: &Box2, out: &mut Vec<u32>) {
        out.clear();
        let [x0, y0, x1, y1] = self.range(b);
        for y in y0..=y1 {
            for x in x0..=x1 {
                let c = y * self.size[0] + x;
                for k in self.starts[c] as usize..self.starts[c + 1] as usize {
                    let index = self.items[k];
                    if !std::mem::replace(&mut self.seen[index as usize], true) {
                        out.push(index);
                    }
                }
            }
        }
        for &index in out.iter() {
            self.seen[index as usize] = false;
        }
        out.sort_unstable();
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub(crate) fn random(seed: &mut u64) -> f64 {
        *seed ^= *seed << 13;
        *seed ^= *seed >> 7;
        *seed ^= *seed << 17;
        (*seed >> 11) as f64 / (1u64 << 53) as f64
    }

    #[test]
    fn matches_brute_force() {
        let mut seed = 42;
        for case in 0..60 {
            let n = 1 + case * 7;
            let boxes: Vec<Box2> = (0..n)
                .map(|i| {
                    // Mix points, slivers, lattice-aligned touching boxes and huge boxes.
                    let (x, y) = if i % 3 == 0 {
                        ((random(&mut seed) * 8.0).floor(), (random(&mut seed) * 8.0).floor())
                    } else {
                        (random(&mut seed) * 8.0 - 3.0, random(&mut seed) * 8.0)
                    };
                    let (w, h) = match i % 5 {
                        0 => (1.0, 1.0),
                        1 => (0.0, random(&mut seed)),
                        2 => (0.0, 0.0),
                        3 => (random(&mut seed) * 9.0, 0.01),
                        _ => (0.2, 0.3),
                    };
                    [x, y, x + w, if case == 5 { y } else { y + h }]
                })
                .collect();
            let mut grid = Grid::new(&boxes);
            let mut found = Vec::new();
            for b in &boxes {
                grid.query(b, &mut found);
                assert!(found.windows(2).all(|w| w[0] < w[1]));
                let hits: Vec<u32> = found.iter().copied().filter(|&i| boxes_overlap(b, &boxes[i as usize])).collect();
                let expected: Vec<u32> = (0..n as u32).filter(|&i| boxes_overlap(b, &boxes[i as usize])).collect();
                assert_eq!(hits, expected);
                let point = [b[0], b[3]];
                let at = [point[0], point[1], point[0], point[1]];
                let hits: Vec<u32> = grid.at(point).iter().copied().filter(|&i| boxes_overlap(&at, &boxes[i as usize])).collect();
                let expected: Vec<u32> = (0..n as u32).filter(|&i| boxes_overlap(&at, &boxes[i as usize])).collect();
                assert_eq!(hits, expected);
            }
        }
    }
}

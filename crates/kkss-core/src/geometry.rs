//! Shared 2D triangle clipping and the nonmatching-interface overlap sweep.

use crate::grid::{boxes_overlap, triangle_box, Box2, Grid};
use crate::run_kernel;

pub(crate) type Vec2 = [f64; 2];
pub(crate) type Tri2 = [Vec2; 3];

fn cross2(a: Vec2, b: Vec2) -> f64 {
    a[0] * b[1] - a[1] * b[0]
}

fn polygon_signed_area2(points: &[Vec2]) -> f64 {
    let mut area = 0.0f64;
    let n = points.len();
    for i in 0..n {
        area += cross2(points[i], points[(i + 1) % n]);
    }
    area
}

/// Sutherland-Hodgman clipping of one convex polygon by the left half-plane of
/// directed edge a->b. A triangle clipped by a triangle has at most 6 vertices;
/// 16 leaves generous slack without heap allocation in the pair loop.
fn clip_polygon_edge(polygon: &mut [Vec2; 16], count: usize, a: Vec2, b: Vec2) -> usize {
    if count == 0 {
        return 0;
    }
    let mut output = [[0.0f64; 2]; 16];
    let mut out_len = 0usize;
    let eps = 1e-14f64;
    let ba = [b[0] - a[0], b[1] - a[1]];
    for i in 0..count {
        let p = polygon[i];
        let q = polygon[(i + 1) % count];
        let pa = [p[0] - a[0], p[1] - a[1]];
        let qa = [q[0] - a[0], q[1] - a[1]];
        let dp = cross2(ba, pa);
        let dq = cross2(ba, qa);
        let inside_p = dp >= -eps;
        let inside_q = dq >= -eps;
        if inside_p {
            if out_len < 16 {
                output[out_len] = p;
                out_len += 1;
            }
        }
        if inside_p != inside_q {
            let denominator = dp - dq;
            if denominator.abs() > 1e-30 {
                let t = dp / denominator;
                if out_len < 16 {
                    output[out_len] = [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])];
                    out_len += 1;
                }
            }
        }
    }
    polygon[..out_len].copy_from_slice(&output[..out_len]);
    out_len
}

pub(crate) fn triangle_intersection_area2(a: &Tri2, b: &Tri2) -> f64 {
    let mut polygon = [[0.0f64; 2]; 16];
    polygon[0] = a[0];
    polygon[1] = a[1];
    polygon[2] = a[2];
    let mut count = 3usize;
    let clip_area2 = polygon_signed_area2(b);
    let order = if clip_area2 < 0.0 { [2usize, 1, 0] } else { [0, 1, 2] };
    for i in 0..3 {
        if count == 0 {
            return 0.0;
        }
        let va = b[order[i]];
        let vb = b[order[(i + 1) % 3]];
        count = clip_polygon_edge(&mut polygon, count, va, vb);
    }
    if count < 3 {
        return 0.0;
    }
    polygon_signed_area2(&polygon[..count]).abs() / 2.0
}

fn project_triangle(coords: &[f64], basis: &[f64]) -> Tri2 {
    let e1 = [basis[0], basis[1], basis[2]];
    let e2 = [basis[3], basis[4], basis[5]];
    let origin = [basis[6], basis[7], basis[8]];
    let mut tri = [[0.0f64; 2]; 3];
    for i in 0..3 {
        let base = i * 3;
        let rel_x = coords[base] - origin[0];
        let rel_y = coords[base + 1] - origin[1];
        let rel_z = coords[base + 2] - origin[2];
        tri[i] = [
            rel_x * e1[0] + rel_y * e1[1] + rel_z * e1[2],
            rel_x * e2[0] + rel_y * e2[1] + rel_z * e2[2],
        ];
    }
    tri
}

fn read_offsets(input: &[f64], start: usize, facets: usize, triangles: usize) -> Option<Vec<usize>> {
    let mut offsets = Vec::with_capacity(facets + 1);
    for i in 0..=facets {
        let value = *input.get(start + i)?;
        if !value.is_finite() || value < 0.0 || value.fract() != 0.0 || value > triangles as f64 {
            return None;
        }
        let offset = value as usize;
        if let Some(previous) = offsets.last() {
            if offset < *previous {
                return None;
            }
        }
        offsets.push(offset);
    }
    if *offsets.last()? != triangles {
        return None;
    }
    Some(offsets)
}

/// Input: `[basis(9), sourceFacetOffsets(ns+1), targetFacetOffsets(nt+1),
/// sourceTriangleCoords(nst*9), targetTriangleCoords(ntt*9)]`.
/// Output: `[overlapArea, sourceFacetOverlap(ns), targetFacetOverlap(nt)]`.
#[no_mangle]
pub extern "C" fn interface_overlap_kernel(ns: usize, nt: usize, nst: usize, ntt: usize) -> i32 {
    run_kernel(|input, output| {
        if ns < 1 || nt < 1 || ns > 2000 || nt > 2000 {
            return None;
        }
        let source_offsets_start = 9usize;
        let target_offsets_start = source_offsets_start + ns + 1;
        let source_tri_start = target_offsets_start + nt + 1;
        let source_tri_doubles = nst.checked_mul(9)?;
        let target_tri_start = source_tri_start + source_tri_doubles;
        let target_tri_doubles = ntt.checked_mul(9)?;
        let expected = target_tri_start + target_tri_doubles;
        if input.len() < expected {
            return None;
        }
        let basis = &input[..9];
        let source_offsets = read_offsets(input, source_offsets_start, ns, nst)?;
        let target_offsets = read_offsets(input, target_offsets_start, nt, ntt)?;
        let mut source_tris: Vec<Tri2> = Vec::with_capacity(nst);
        for t in 0..nst {
            let start = source_tri_start + t * 9;
            source_tris.push(project_triangle(&input[start..start + 9], basis));
        }
        let mut target_tris: Vec<Tri2> = Vec::with_capacity(ntt);
        for t in 0..ntt {
            let start = target_tri_start + t * 9;
            target_tris.push(project_triangle(&input[start..start + 9], basis));
        }
        let mut target_facet = vec![0usize; ntt];
        for g in 0..nt {
            target_facet[target_offsets[g]..target_offsets[g + 1]].fill(g);
        }
        let target_boxes: Vec<Box2> = target_tris.iter().map(triangle_box).collect();
        let mut grid = Grid::new(&target_boxes);
        let mut candidates = Vec::new();
        let mut areas = vec![0.0f64; nt];
        let mut touched: Vec<usize> = Vec::new();
        let mut source_totals = vec![0.0f64; ns];
        let mut target_totals = vec![0.0f64; nt];
        let mut total = 0.0f64;
        for f in 0..ns {
            for source in &source_tris[source_offsets[f]..source_offsets[f + 1]] {
                let source_box = triangle_box(source);
                grid.query(&source_box, &mut candidates);
                for &t in &candidates {
                    let t = t as usize;
                    if boxes_overlap(&source_box, &target_boxes[t]) {
                        areas[target_facet[t]] += triangle_intersection_area2(source, &target_tris[t]);
                        touched.push(target_facet[t]);
                    }
                }
            }
            // Add facet pairs in target order, like the TypeScript sweep.
            touched.sort_unstable();
            touched.dedup();
            for g in touched.drain(..) {
                let area = std::mem::take(&mut areas[g]);
                source_totals[f] += area;
                target_totals[g] += area;
                total += area;
            }
        }
        output.push(total);
        output.extend_from_slice(&source_totals);
        output.extend_from_slice(&target_totals);
        Some(output.len())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn unit_square_triangle_overlap() {
        let a: Tri2 = [[0.0, 0.0], [1.1, 0.0], [0.0, 1.1]];
        let b: Tri2 = [[0.0, 0.0], [1.0, 0.0], [0.0, 1.0]];
        assert!((triangle_intersection_area2(&a, &b) - 0.5).abs() < 1e-12);
        let left: Tri2 = [[0.0, 0.0], [0.5, 0.0], [0.5, 1.0]];
        let right: Tri2 = [[0.5, 0.0], [1.0, 0.0], [0.5, 1.0]];
        assert!(triangle_intersection_area2(&left, &right).abs() < 1e-12);
        let half: Tri2 = [[0.0, 0.0], [0.5, 0.0], [0.0, 0.5]];
        assert!((triangle_intersection_area2(&left, &half) - 1.0 / 12.0).abs() < 1e-12);
    }
}

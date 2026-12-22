//! Field-differences kernel on dissimilar 2D P1 triangle meshes: overlap by
//! triangle clipping plus the two direction sweeps (three interior samples per
//! element, grid lookup of the lowest containing element in the other mesh, weighted norms and
//! gradient-jump interpolation error).

use crate::geometry::{triangle_intersection_area2, Tri2};
use crate::grid::{boxes_overlap, triangle_box, Box2, Grid};
use crate::run_kernel;

#[derive(Clone, Copy)]
struct Elem {
    tri: Tri2,
    values: [f64; 3],
    area: f64,
    jump: f64,
}

struct RunData<'a> {
    coords: &'a [f64],
    values: &'a [f64],
    node_ids: &'a [f64],
    areas: &'a [f64],
    jumps: &'a [f64],
    count: usize,
}

impl<'a> RunData<'a> {
    fn elems(&self) -> Option<Vec<Elem>> {
        let mut elems = Vec::with_capacity(self.count);
        let coordinate_count = self.coords.len() / 2;
        for i in 0..self.count {
            let mut tri = [[0.0f64; 2]; 3];
            let mut values = [0.0f64; 3];
            for k in 0..3 {
                let raw = self.node_ids[i * 3 + k];
                if !raw.is_finite() || raw < 0.0 || raw.fract() != 0.0 || raw >= coordinate_count as f64 {
                    return None;
                }
                let node = raw as usize;
                tri[k] = [self.coords[node * 2], self.coords[node * 2 + 1]];
                values[k] = self.values[node];
            }
            let area = self.areas[i];
            let jump = self.jumps[i];
            if !area.is_finite() || !jump.is_finite() {
                return None;
            }
            elems.push(Elem { tri, values, area, jump });
        }
        Some(elems)
    }
}

fn locate_point(point: [f64; 2], vertices: &Tri2) -> Option<[f64; 3]> {
    let [p0, p1, p2] = *vertices;
    let det = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p2[0] - p0[0]) * (p1[1] - p0[1]);
    if det.abs() <= 1e-18 {
        return None;
    }
    let l1 = ((point[0] - p0[0]) * (p2[1] - p0[1]) - (p2[0] - p0[0]) * (point[1] - p0[1])) / det;
    let l2 = ((p1[0] - p0[0]) * (point[1] - p0[1]) - (point[0] - p0[0]) * (p1[1] - p0[1])) / det;
    let l0 = 1.0 - l1 - l2;
    let eps = 1e-11;
    if l0 < -eps || l1 < -eps || l2 < -eps {
        return None;
    }
    Some([l0, l1, l2])
}

const SAMPLE_WEIGHTS: [[f64; 3]; 3] = [
    [2.0 / 3.0, 1.0 / 6.0, 1.0 / 6.0],
    [1.0 / 6.0, 2.0 / 3.0, 1.0 / 6.0],
    [1.0 / 6.0, 1.0 / 6.0, 2.0 / 3.0],
];

fn sample_point(element: &Elem, weights: [f64; 3]) -> [f64; 2] {
    [
        weights[0] * element.tri[0][0] + weights[1] * element.tri[1][0] + weights[2] * element.tri[2][0],
        weights[0] * element.tri[0][1] + weights[1] * element.tri[1][1] + weights[2] * element.tri[2][1],
    ]
}

/// `locate_point` accepts points a hair outside an element, so its box needs a
/// margin before point lookups.
fn padded_box(element: &Elem) -> Box2 {
    let b = triangle_box(&element.tri);
    let scale = b.iter().fold(0.0f64, |m, v| m.max(v.abs()));
    let margin = 1e-9 * (b[2] - b[0]).max(b[3] - b[1]) + 1e-12 * scale;
    [b[0] - margin, b[1] - margin, b[2] + margin, b[3] + margin]
}

fn direction(from: &[Elem], to: &[Elem], to_grid: &Grid, out: &mut Vec<f64>) {
    let mut mapped_samples = 0.0f64;
    let mut unmapped_samples = 0.0f64;
    let mut mapped_weight = 0.0f64;
    let mut unmapped_weight = 0.0f64;
    let mut sum_w_diff = 0.0f64;
    let mut sum_w_abs = 0.0f64;
    let mut sum_w_diff2 = 0.0f64;
    let mut sum_w_interp2 = 0.0f64;
    let mut max_abs = -1.0f64;
    let mut has_max = 0.0f64;
    let mut max_point = [0.0f64; 2];
    let mut max_from_value = 0.0f64;
    let mut max_to_value = 0.0f64;
    let mut max_difference = 0.0f64;
    let mut interp_max = 0.0f64;
    let mut from_interp_sum2 = 0.0f64;
    let mut from_interp_weight = 0.0f64;
    let mut to_interp_sum2 = 0.0f64;
    let mut to_interp_weight = 0.0f64;
    let mut examples: Vec<[f64; 3]> = Vec::with_capacity(10);

    for (from_index, element) in from.iter().enumerate() {
        for weights in SAMPLE_WEIGHTS {
            let point = sample_point(element, weights);
            let sample_weight = element.area / 3.0;
            let from_value = weights[0] * element.values[0]
                + weights[1] * element.values[1]
                + weights[2] * element.values[2];
            let mut located: Option<(usize, f64)> = None;
            for &to_index in to_grid.at(point) {
                let to_index = to_index as usize;
                let to_element = &to[to_index];
                if let Some(lambdas) = locate_point(point, &to_element.tri) {
                    let value = lambdas[0] * to_element.values[0]
                        + lambdas[1] * to_element.values[1]
                        + lambdas[2] * to_element.values[2];
                    located = Some((to_index, value));
                    break;
                }
            }
            let Some((to_index, to_value)) = located else {
                unmapped_samples += 1.0;
                unmapped_weight += sample_weight;
                if examples.len() < 10 {
                    examples.push([point[0], point[1], from_index as f64]);
                }
                continue;
            };
            let difference = from_value - to_value;
            let abs_diff = difference.abs();
            mapped_samples += 1.0;
            mapped_weight += sample_weight;
            sum_w_diff += sample_weight * difference;
            sum_w_abs += sample_weight * abs_diff;
            sum_w_diff2 += sample_weight * difference * difference;
            if abs_diff > max_abs {
                max_abs = abs_diff;
                has_max = 1.0;
                max_point = point;
                max_from_value = from_value;
                max_to_value = to_value;
                max_difference = difference;
            }
            let to_element = &to[to_index];
            let e_from = element.jump;
            let e_to = to_element.jump;
            let e_interp = (0.5 * (e_from * e_from + e_to * e_to)).sqrt();
            sum_w_interp2 += sample_weight * e_interp * e_interp;
            if e_interp > interp_max {
                interp_max = e_interp;
            }
            from_interp_sum2 += sample_weight * e_from * e_from;
            from_interp_weight += sample_weight;
            to_interp_sum2 += sample_weight * e_to * e_to;
            to_interp_weight += sample_weight;
        }
    }

    out.extend_from_slice(&[
        mapped_samples, unmapped_samples, mapped_weight, unmapped_weight,
        sum_w_diff, sum_w_abs, sum_w_diff2, sum_w_interp2,
        max_abs, interp_max, from_interp_sum2, from_interp_weight, to_interp_sum2, to_interp_weight,
    ]);
    out.extend_from_slice(&[
        has_max, max_point[0], max_point[1], max_from_value, max_to_value, max_difference,
    ]);
    out.push(examples.len() as f64);
    let mut example_block = [0.0f64; 30];
    for (i, example) in examples.iter().enumerate() {
        example_block[i * 3] = example[0];
        example_block[i * 3 + 1] = example[1];
        example_block[i * 3 + 2] = example[2];
    }
    out.extend_from_slice(&example_block);
}

/// Input layout: `[A coords(2*na), A values(na), A element node ids(3*ea),
/// A element areas(ea), A element jumps(ea), B coords(2*nb), B values(nb),
/// B element node ids(3*eb), B element areas(eb), B element jumps(eb)]`.
/// Output: `[overlapArea, direction A->B(51), direction B->A(51)]`.
#[no_mangle]
pub extern "C" fn field_differences_kernel(
    na: usize,
    nb: usize,
    ea: usize,
    eb: usize,
    bbox_tolerance: f64,
) -> i32 {
    run_kernel(|input, output| {
        if na < 3 || nb < 3 || ea < 1 || eb < 1 || na > 5000 || nb > 5000 || ea > 2000 || eb > 2000 {
            return None;
        }
        let a_coords = na.checked_mul(2)?;
        let mut offset = 0usize;
        let take = |len: usize, offset: &mut usize| -> Option<&[f64]> {
            let slice = input.get(*offset..*offset + len)?;
            *offset += len;
            Some(slice)
        };
        let a_coord_slice = take(a_coords, &mut offset)?;
        let a_values = take(na, &mut offset)?;
        let a_ids = take(ea * 3, &mut offset)?;
        let a_areas = take(ea, &mut offset)?;
        let a_jumps = take(ea, &mut offset)?;
        let b_coord_slice = take(nb * 2, &mut offset)?;
        let b_values = take(nb, &mut offset)?;
        let b_ids = take(eb * 3, &mut offset)?;
        let b_areas = take(eb, &mut offset)?;
        let b_jumps = take(eb, &mut offset)?;
        let a = RunData { coords: a_coord_slice, values: a_values, node_ids: a_ids, areas: a_areas, jumps: a_jumps, count: ea };
        let b = RunData { coords: b_coord_slice, values: b_values, node_ids: b_ids, areas: b_areas, jumps: b_jumps, count: eb };
        let a_elems = a.elems()?;
        let b_elems = b.elems()?;

        let a_grid = Grid::new(&a_elems.iter().map(padded_box).collect::<Vec<_>>());
        let mut b_grid = Grid::new(&b_elems.iter().map(padded_box).collect::<Vec<_>>());
        let b_boxes: Vec<Box2> = b_elems.iter().map(|e| triangle_box(&e.tri)).collect();
        let mut candidates = Vec::new();
        let mut overlap_area = 0.0f64;
        for element in &a_elems {
            let b = triangle_box(&element.tri);
            let grown = [b[0] - bbox_tolerance, b[1] - bbox_tolerance, b[2] + bbox_tolerance, b[3] + bbox_tolerance];
            b_grid.query(&grown, &mut candidates);
            for &i in &candidates {
                if boxes_overlap(&grown, &b_boxes[i as usize]) {
                    overlap_area += triangle_intersection_area2(&element.tri, &b_elems[i as usize].tri);
                }
            }
        }
        output.push(overlap_area);
        direction(&a_elems, &b_elems, &b_grid, output);
        direction(&b_elems, &a_elems, &a_grid, output);
        Some(output.len())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn locate_inside_and_outside_triangle() {
        let tri: Tri2 = [[0.0, 0.0], [1.0, 0.0], [0.0, 1.0]];
        let inside = locate_point([0.2, 0.3], &tri).expect("inside");
        assert!((inside[0] - 0.5).abs() < 1e-12);
        assert!((inside[1] - 0.2).abs() < 1e-12);
        assert!((inside[2] - 0.3).abs() < 1e-12);
        assert!(locate_point([0.8, 0.8], &tri).is_none());
    }
}

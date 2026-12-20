//! Closed-surface orientation/edge audit for load resultants.

use crate::run_kernel;

fn dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn cross(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn sub(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

fn scale(a: [f64; 3], s: f64) -> [f64; 3] {
    [a[0] * s, a[1] * s, a[2] * s]
}

fn magnitude(a: [f64; 3]) -> f64 {
    (a[0] * a[0] + a[1] * a[1] + a[2] * a[2]).sqrt()
}

struct EdgeStat {
    forward: u32,
    backward: u32,
}

/// Input: `[coords(3*nodeCount), facetInfos(facetCount*5)]`, where each facet
/// info is `[nodeCount, id0, id1, id2, id3]`. Output: `[edgeCount,
/// unpairedEdgeCount, windingMismatchEdgeCount, signedVolume]`.
#[no_mangle]
pub extern "C" fn closed_surface_kernel(node_count: usize, facet_count: usize) -> i32 {
    run_kernel(|input, output| {
        if node_count < 3 || node_count > 100000 || facet_count < 1 || facet_count > 100000 {
            return None;
        }
        let coord_len = node_count.checked_mul(3)?;
        let info_len = facet_count.checked_mul(5)?;
        if input.len() < coord_len + info_len {
            return None;
        }
        let coords = &input[..coord_len];
        let infos = &input[coord_len..coord_len + info_len];

        let mut edges: Vec<(u64, bool)> = Vec::with_capacity(facet_count * 4);
        let mut signed_volume = 0.0f64;
        for f in 0..facet_count {
            let base = f * 5;
            let raw_count = infos[base];
            if !raw_count.is_finite() || raw_count.fract() != 0.0 || !(raw_count == 3.0 || raw_count == 4.0) {
                return None;
            }
            let count = raw_count as usize;
            let mut ids = [0usize; 4];
            for k in 0..count {
                let raw = infos[base + 1 + k];
                if !raw.is_finite() || raw < 0.0 || raw.fract() != 0.0 || raw >= node_count as f64 {
                    return None;
                }
                ids[k] = raw as usize;
            }
            for i in 0..count {
                let a = ids[i];
                let b = ids[(i + 1) % count];
                if a == b {
                    continue;
                }
                let forward = a < b;
                let (lo, hi) = if forward { (a, b) } else { (b, a) };
                edges.push((((lo as u64) << 32) | hi as u64, forward));
            }
            let mut facet_volume = 0.0f64;
            for i in 1..count - 1 {
                let p0_idx = ids[0];
                let p1_idx = ids[i];
                let p2_idx = ids[i + 1];
                let p0 = [
                    coords[p0_idx * 3],
                    coords[p0_idx * 3 + 1],
                    coords[p0_idx * 3 + 2],
                ];
                let p1 = [
                    coords[p1_idx * 3],
                    coords[p1_idx * 3 + 1],
                    coords[p1_idx * 3 + 2],
                ];
                let p2 = [
                    coords[p2_idx * 3],
                    coords[p2_idx * 3 + 1],
                    coords[p2_idx * 3 + 2],
                ];
                let e1 = sub(p1, p0);
                let e2 = sub(p2, p0);
                let area_vec = scale(cross(e1, e2), 0.5);
                let area = magnitude(area_vec);
                let scale_edges = magnitude(e1) * magnitude(e2);
                if !(area > 0.0) || !area.is_finite() || !(scale_edges > 0.0) || area <= scale_edges * 1e-12 {
                    continue;
                }
                facet_volume += dot(p0, cross(p1, p2)) / 6.0;
            }
            signed_volume += facet_volume;
        }
        edges.sort_unstable_by(|a, b| a.0.cmp(&b.0));
        let mut edge_count = 0usize;
        let mut unpaired = 0usize;
        let mut mismatch = 0usize;
        let mut i = 0usize;
        while i < edges.len() {
            let key = edges[i].0;
            let mut stats = EdgeStat { forward: 0, backward: 0 };
            while i < edges.len() && edges[i].0 == key {
                if edges[i].1 {
                    stats.forward += 1;
                } else {
                    stats.backward += 1;
                }
                i += 1;
            }
            edge_count += 1;
            let count = stats.forward + stats.backward;
            if count != 2 {
                unpaired += 1;
            } else if stats.forward != 1 || stats.backward != 1 {
                mismatch += 1;
            }
        }
        output.extend_from_slice(&[
            edge_count as f64,
            unpaired as f64,
            mismatch as f64,
            signed_volume,
        ]);
        Some(output.len())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn magnitude_basic() {
        assert!((magnitude([3.0, 4.0, 0.0]) - 5.0).abs() < 1e-12);
    }
}

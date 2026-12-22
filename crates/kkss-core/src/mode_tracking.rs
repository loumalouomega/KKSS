//! Mass-weighted Modal Assurance Criterion matrix for mode tracking.

use crate::run_kernel;

/// Dot products of `a` with four equally long vectors.
#[cfg(target_arch = "wasm32")]
#[target_feature(enable = "simd128")]
fn dot4(a: &[f64], b: [&[f64]; 4]) -> [f64; 4] {
    use core::arch::wasm32::*;
    let n = a.len();
    assert!(b.iter().all(|v| v.len() == n));
    let mut sums = [f64x2_splat(0.0); 4];
    let mut i = 0;
    while i + 2 <= n {
        // SAFETY: i + 1 < n, and every slice has length n.
        unsafe {
            let x = v128_load(a.as_ptr().add(i).cast());
            for (sum, v) in sums.iter_mut().zip(b) {
                *sum = f64x2_add(*sum, f64x2_mul(x, v128_load(v.as_ptr().add(i).cast())));
            }
        }
        i += 2;
    }
    let mut out = [0.0; 4];
    for k in 0..4 {
        out[k] = f64x2_extract_lane::<0>(sums[k]) + f64x2_extract_lane::<1>(sums[k]);
        if i < n {
            out[k] += a[i] * b[k][i];
        }
    }
    out
}

#[cfg(not(target_arch = "wasm32"))]
fn dot4(a: &[f64], b: [&[f64]; 4]) -> [f64; 4] {
    b.map(|v| a.iter().zip(v).map(|(x, y)| x * y).sum())
}

/// Input: `[weights(nd), referenceShapes(nr*nd), candidateShapes(nc*nd)]`.
/// Output: `mac(nr*nc)` in row-major reference-then-candidate order, with
/// MAC = clamp(<r,c>^2 / (<r,r><c,c>), 0, 1).
#[no_mangle]
pub extern "C" fn mac_matrix_kernel(nd: usize, nr: usize, nc: usize) -> i32 {
    run_kernel(|input, output| {
        if nd < 1 || nd > 2000 || nr < 1 || nr > 500 || nc < 1 || nc > 500 {
            return None;
        }
        let expected = nd.checked_add(nr.checked_mul(nd)?)?.checked_add(nc.checked_mul(nd)?)?;
        if input.len() < expected {
            return None;
        }
        let weights = &input[..nd];
        if weights.iter().any(|w| !w.is_finite() || *w <= 0.0) {
            return None;
        }
        let ref_start = nd;
        let cand_start = ref_start + nr * nd;
        let mut ref_norms = vec![0.0f64; nr];
        for r in 0..nr {
            let base = ref_start + r * nd;
            let mut sum = 0.0f64;
            for d in 0..nd {
                let value = input[base + d];
                if !value.is_finite() {
                    return None;
                }
                sum += weights[d] * value * value;
            }
            if !(sum > 0.0) {
                return None;
            }
            ref_norms[r] = sum;
        }
        let mut cand_norms = vec![0.0f64; nc];
        for c in 0..nc {
            let base = cand_start + c * nd;
            let mut sum = 0.0f64;
            for d in 0..nd {
                let value = input[base + d];
                if !value.is_finite() {
                    return None;
                }
                sum += weights[d] * value * value;
            }
            if !(sum > 0.0) {
                return None;
            }
            cand_norms[c] = sum;
        }
        output.resize(nr * nc, 0.0);
        let mut weighted = input[ref_start..cand_start].to_vec();
        for shape in weighted.chunks_exact_mut(nd) {
            for (value, weight) in shape.iter_mut().zip(weights) {
                *value *= weight;
            }
        }
        // Keep a small block of candidates in cache while every reference passes.
        const BLOCK: usize = 16;
        for (block, shapes) in input[cand_start..expected].chunks(BLOCK * nd).enumerate() {
            for (r, reference) in weighted.chunks_exact(nd).enumerate() {
                for (group, four) in shapes.chunks(4 * nd).enumerate() {
                    let count = four.len() / nd;
                    let at = |k: usize| {
                        let k = k.min(count - 1);
                        &four[k * nd..(k + 1) * nd]
                    };
                    let dots = dot4(reference, [at(0), at(1), at(2), at(3)]);
                    for (k, dot) in dots.iter().take(count).enumerate() {
                        let c = block * BLOCK + group * 4 + k;
                        output[r * nc + c] = (dot * dot / (ref_norms[r] * cand_norms[c])).clamp(0.0, 1.0);
                    }
                }
            }
        }
        Some(output.len())
    })
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mac_matrix_identity_and_partial_correlation() {
        let ptr = crate::reserve(8);
        unsafe {
            std::slice::from_raw_parts_mut(ptr, 8).copy_from_slice(&[1.0, 1.0, 1.0, 2.0, 2.0, 4.0, 1.0, 0.0]);
        }
        assert_eq!(mac_matrix_kernel(2, 1, 2), 2);
        let out = unsafe { std::slice::from_raw_parts(crate::output(), 2) };
        assert!((out[0] - 1.0).abs() < 1e-12);
        assert!((out[1] - 0.2).abs() < 1e-12);
    }

    #[test]
    fn blocks_cover_every_pair() {
        // Odd lengths and counts exercise the tails of each loop.
        let (nd, nr, nc) = (5, 3, 39);
        let value = |i: usize| ((i * 37 % 101) as f64 - 50.0) / 10.0;
        let shapes: Vec<f64> = (0..(nr + nc) * nd).map(value).collect();
        let weights: Vec<f64> = (0..nd).map(|d| 1.0 + d as f64).collect();
        let input = [weights.clone(), shapes.clone()].concat();
        let ptr = crate::reserve(input.len());
        unsafe { std::slice::from_raw_parts_mut(ptr, input.len()).copy_from_slice(&input) };
        assert_eq!(mac_matrix_kernel(nd, nr, nc) as usize, nr * nc);
        let out = unsafe { std::slice::from_raw_parts(crate::output(), nr * nc) };
        let dot = |a: usize, b: usize| -> f64 {
            (0..nd).map(|d| weights[d] * shapes[a * nd + d] * shapes[b * nd + d]).sum()
        };
        for r in 0..nr {
            for c in 0..nc {
                let expected = dot(r, nr + c).powi(2) / (dot(r, r) * dot(nr + c, nr + c));
                assert!((out[r * nc + c] - expected).abs() < 1e-12, "{r} {c}");
            }
        }
    }
}

//! Mass-weighted Modal Assurance Criterion matrix for mode tracking.

use crate::run_kernel;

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
        output.reserve(nr * nc);
        for r in 0..nr {
            let rbase = ref_start + r * nd;
            for c in 0..nc {
                let cbase = cand_start + c * nd;
                let mut dot = 0.0f64;
                for d in 0..nd {
                    dot += weights[d] * input[rbase + d] * input[cbase + d];
                }
                let mac = (dot * dot) / (ref_norms[r] * cand_norms[c]);
                output.push(mac.min(1.0).max(0.0));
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
}

//! Periodic scalar-profile kernel: single pass over the grid for sum/min/max,
//! peak index, circular first moment and peak-relative front crossings.

use crate::run_kernel;

fn find_crossing(
    values: &[f64],
    peak_index: usize,
    peak_value: f64,
    direction: i64,
    level: f64,
    dx: f64,
) -> Option<f64> {
    let n = values.len() as i64;
    let mut previous = peak_value;
    for step in 1..n {
        let idx = (peak_index as i64 + direction * step).rem_euclid(n) as usize;
        let value = values[idx];
        if previous >= level && value < level {
            let fraction = (previous - level) / (previous - value);
            return Some(((step - 1) as f64 + fraction) * dx);
        }
        previous = value;
    }
    None
}

/// Input layout: `values(n)`. Output: 12 raw metrics
/// `[sum, min, max, peakIndex, centroidReal, centroidImag, centroidAbsSum,
///   leftLowDistance, leftHighDistance, rightHighDistance, rightLowDistance,
///   failedCrossing(0 none, 1 leftLow, 2 leftHigh, 3 rightHigh, 4 rightLow)]`.
/// Missing crossings are NaN.
#[no_mangle]
pub extern "C" fn scalar_profile_kernel(
    n: usize,
    dx: f64,
    domain_length: f64,
    low_fraction: f64,
    high_fraction: f64,
) -> i32 {
    run_kernel(|input, output| {
        if n < 1 || n > 100000 || input.len() < n || !(dx.is_finite() && dx > 0.0) {
            return None;
        }
        let values = &input[..n];
        let mut sum = 0.0f64;
        let mut min = values[0];
        let mut max = values[0];
        let mut peak_index = 0usize;
        let mut real = 0.0f64;
        let mut imag = 0.0f64;
        let mut abs_sum = 0.0f64;
        let two_pi = 2.0 * std::f64::consts::PI;
        let step = two_pi / n as f64;
        let step_cos = step.cos();
        let step_sin = step.sin();
        let (mut cs, mut sn) = (1.0f64, 0.0f64);
        for (j, &value) in values.iter().enumerate() {
            sum += value;
            if value < min {
                min = value;
            }
            if value > max {
                max = value;
                peak_index = j;
            }
            if j % 1024 == 0 {
                let angle = step * j as f64;
                cs = angle.cos();
                sn = angle.sin();
            }
            real += value * cs;
            imag += value * sn;
            abs_sum += value.abs();
            let next_cs = cs * step_cos - sn * step_sin;
            sn = cs * step_sin + sn * step_cos;
            cs = next_cs;
        }
        let mut left_low = f64::NAN;
        let mut left_high = f64::NAN;
        let mut right_high = f64::NAN;
        let mut right_low = f64::NAN;
        let mut failed = 0usize;
        if max > 0.0 {
            let crossings = [
                find_crossing(values, peak_index, max, -1, low_fraction * max, dx),
                find_crossing(values, peak_index, max, -1, high_fraction * max, dx),
                find_crossing(values, peak_index, max, 1, high_fraction * max, dx),
                find_crossing(values, peak_index, max, 1, low_fraction * max, dx),
            ];
            for (i, crossing) in crossings.iter().enumerate() {
                if crossing.is_none() && failed == 0 {
                    failed = i + 1;
                }
            }
            left_low = crossings[0].unwrap_or(f64::NAN);
            left_high = crossings[1].unwrap_or(f64::NAN);
            right_high = crossings[2].unwrap_or(f64::NAN);
            right_low = crossings[3].unwrap_or(f64::NAN);
        }
        let _ = domain_length;
        output.extend_from_slice(&[
            sum,
            min,
            max,
            peak_index as f64,
            real,
            imag,
            abs_sum,
            left_low,
            left_high,
            right_high,
            right_low,
            failed as f64,
        ]);
        Some(output.len())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pulse_crossings() {
        let values = [0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0];
        let dx = 1.0;
        let expected = [(Some(0.9), -1, 0.1), (Some(0.1), -1, 0.9), (Some(0.1), 1, 0.9), (Some(0.9), 1, 0.1)];
        for (value, direction, level) in expected {
            let got = find_crossing(&values, 1, 1.0, direction, level, dx).unwrap();
            assert!((got - value.unwrap()).abs() < 1e-12);
        }
    }
}

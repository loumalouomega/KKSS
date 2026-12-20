//! Wake-history numeric kernel: sampling diagnostics, block means, Hann-FFT
//! dominant frequency and normalized autocorrelation. The TypeScript module
//! validates inputs and assembles the report; this kernel owns the O(n log n)
//! and O(n) numeric loops.

use crate::run_kernel;

fn magnitude(re: f64, im: f64) -> f64 {
    let a = re.abs();
    let b = im.abs();
    let m = a.max(b);
    if m == 0.0 {
        0.0
    } else if !(1e-150..=1e150).contains(&m) {
        m * ((a / m) * (a / m) + (b / m) * (b / m)).sqrt()
    } else {
        (re * re + im * im).sqrt()
    }
}

fn next_pow2(n: usize) -> usize {
    let mut p = 1usize;
    while p < n {
        p <<= 1;
    }
    p
}

fn fft(re: &mut [f64], im: &mut [f64], inverse: bool) {
    let n = re.len();
    let mut j = 0usize;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j ^= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    if n <= 1 {
        return;
    }
    // Indices are bounded by the power-of-two transform length: every
    // butterfly addresses i and i + len/2 below n. Raw pointers keep the
    // release build free of per-store bounds checks in the hot loop.
    let rp = re.as_mut_ptr();
    let ip = im.as_mut_ptr();
    let mut len = 2usize;
    while len <= n {
        let angle = (2.0 * std::f64::consts::PI / len as f64) * if inverse { 1.0 } else { -1.0 };
        let w_len_r = angle.cos();
        let w_len_i = angle.sin();
        let half = len >> 1;
        let mut start = 0usize;
        while start < n {
            let mut w_r = 1.0f64;
            let mut w_i = 0.0f64;
            for k in 0..half {
                let i = start + k;
                let i2 = i + half;
                unsafe {
                    let u_r = *rp.add(i);
                    let u_i = *ip.add(i);
                    let r2 = *rp.add(i2);
                    let i_2 = *ip.add(i2);
                    let v_r = r2 * w_r - i_2 * w_i;
                    let v_i = r2 * w_i + i_2 * w_r;
                    *rp.add(i) = u_r + v_r;
                    *ip.add(i) = u_i + v_i;
                    *rp.add(i2) = u_r - v_r;
                    *ip.add(i2) = u_i - v_i;
                }
                let next_wr = w_r * w_len_r - w_i * w_len_i;
                w_i = w_r * w_len_i + w_i * w_len_r;
                w_r = next_wr;
            }
            start += len;
        }
        len <<= 1;
    }
    if inverse {
        for i in 0..n {
            re[i] /= n as f64;
            im[i] /= n as f64;
        }
    }
}

fn dominant_frequency(centered: &[f64], fs: f64) -> Option<(f64, f64, f64)> {
    let n = centered.len();
    if n < 8 {
        return None;
    }
    let m = next_pow2((n * 8).max(256));
    let mut re = vec![0.0f64; m];
    let mut im = vec![0.0f64; m];
    let mut window_sum = 0.0f64;
    for (i, &value) in centered.iter().enumerate() {
        let w = if n > 1 {
            0.5 * (1.0 - (2.0 * std::f64::consts::PI * i as f64 / (n - 1) as f64).cos())
        } else {
            1.0
        };
        window_sum += w;
        re[i] = value * w;
    }
    fft(&mut re, &mut im, false);
    let half = m >> 1;
    let mut best = 1usize;
    let mut best_mag = 0.0f64;
    for k in 1..half {
        let mag = magnitude(re[k], im[k]);
        if mag > best_mag {
            best_mag = mag;
            best = k;
        }
    }
    if !(best_mag > 0.0) {
        return None;
    }
    let mut delta = 0.0f64;
    if best > 1 && best < half - 1 {
        let a = magnitude(re[best - 1], im[best - 1]).max(f64::MIN_POSITIVE).ln();
        let b = magnitude(re[best], im[best]).max(f64::MIN_POSITIVE).ln();
        let c = magnitude(re[best + 1], im[best + 1]).max(f64::MIN_POSITIVE).ln();
        let denom = a - 2.0 * b + c;
        if denom.is_finite() && denom.abs() > 1e-18 {
            delta = (0.5 * (a - c) / denom).clamp(-0.5, 0.5);
        }
    }
    let zero_padded_resolution_hz = fs / m as f64;
    let frequency_hz = (best as f64 + delta) * zero_padded_resolution_hz;
    let amplitude = (2.0 * best_mag) / window_sum.max(f64::MIN_POSITIVE);
    let samples_per_cycle = if frequency_hz > 0.0 { fs / frequency_hz } else { 0.0 };
    Some((frequency_hz, amplitude, samples_per_cycle))
}

struct Autocorrelation {
    values: Vec<f64>,
    shown: usize,
    first_zero: Option<f64>,
    first_min: Option<f64>,
    integral_time: Option<f64>,
}

fn autocorrelation(centered: &[f64], fs: f64, lag_limit: usize) -> Option<Autocorrelation> {
    let n = centered.len();
    let m = next_pow2((n * 2).max(2));
    let mut re = vec![0.0f64; m];
    let mut im = vec![0.0f64; m];
    re[..n].copy_from_slice(centered);
    fft(&mut re, &mut im, false);
    for i in 0..m {
        re[i] = re[i] * re[i] + im[i] * im[i];
        im[i] = 0.0;
    }
    fft(&mut re, &mut im, true);
    let zero = re[0];
    if !(zero > 0.0) {
        return None;
    }
    let mut values = vec![0.0f64; n];
    for (lag, value) in values.iter_mut().enumerate() {
        *value = re[lag] / zero;
    }
    let mut first_zero = None;
    for lag in 1..n {
        if values[lag] <= 0.0 && values[lag - 1] > 0.0 {
            let fraction = values[lag - 1] / (values[lag - 1] - values[lag]);
            first_zero = Some(((lag - 1) as f64 + fraction) / fs);
            break;
        }
    }
    let mut first_min = None;
    for lag in 1..n.saturating_sub(1) {
        if values[lag] < values[lag - 1] && values[lag] <= values[lag + 1] && values[lag] < 0.0 {
            first_min = Some(lag as f64 / fs);
            break;
        }
    }
    let mut integral = 0.0f64;
    let dt = 1.0 / fs;
    for lag in 0..n {
        if lag > 0 && values[lag] <= 0.0 {
            break;
        }
        let next = if lag + 1 < n { values[lag + 1] } else { values[lag] };
        integral += ((values[lag] + next) / 2.0) * dt;
    }
    let shown = lag_limit.min(n).max(1);
    Some(Autocorrelation {
        values,
        shown,
        first_zero,
        first_min,
        integral_time: first_zero.map(|_| integral.max(0.0)),
    })
}

/// Input layout: `[times(n), values(n)]`.
#[no_mangle]
pub extern "C" fn wake_kernel(n: usize, block_count: usize, lag_limit: usize) -> i32 {
    run_kernel(|input, output| {
        if n < 4 || block_count < 1 || block_count > 20 || lag_limit < 1 || lag_limit > 1000 {
            return None;
        }
        if input.len() < n * 2 {
            return None;
        }
        let times = &input[..n];
        let values = &input[n..n * 2];

        let mut sum = 0.0f64;
        let mut sum_sq = 0.0f64;
        let mut min = f64::INFINITY;
        let mut max = f64::NEG_INFINITY;
        for &value in values {
            sum += value;
            sum_sq += value * value;
            if value < min {
                min = value;
            }
            if value > max {
                max = value;
            }
        }
        let mean = sum / n as f64;
        let mut centered = Vec::with_capacity(n);
        let mut centered_sq = 0.0f64;
        for &value in values {
            let c = value - mean;
            centered.push(c);
            centered_sq += c * c;
        }
        let std = (centered_sq / n as f64).sqrt();
        let rms = (sum_sq / n as f64).sqrt();

        let mut dts = Vec::with_capacity(n - 1);
        for i in 1..n {
            dts.push(times[i] - times[i - 1]);
        }
        let mut sorted_dts = dts.clone();
        sorted_dts.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        let median_dt = sorted_dts[(n - 1) / 2];
        let mean_dt = (times[n - 1] - times[0]) / (n - 1) as f64;
        let tolerance_fraction = 0.02f64;
        let jitter_fraction = if median_dt > 0.0 {
            dts.iter()
                .map(|dt| (dt - median_dt).abs() / median_dt)
                .fold(f64::NEG_INFINITY, f64::max)
        } else {
            f64::INFINITY
        };
        let uniform = median_dt > 0.0 && jitter_fraction <= tolerance_fraction;

        let mut block_means = Vec::with_capacity(block_count);
        for b in 0..block_count {
            let from = (b * n) / block_count;
            let to = ((b + 1) * n) / block_count;
            let mut block_sum = 0.0f64;
            for &value in &values[from..to] {
                block_sum += value;
            }
            block_means.push(block_sum / (to - from) as f64);
        }

        let fs = if uniform { 1.0 / mean_dt } else { f64::NAN };
        let spectrum = if uniform && std > 0.0 && n >= 8 {
            dominant_frequency(&centered, fs)
        } else {
            None
        };
        let autocorr = if spectrum.is_some() {
            autocorrelation(&centered, fs, lag_limit)
        } else {
            None
        };

        // Header: 17 scalars, then block means, then the displayed autocorrelation values.
        output.push(mean);
        output.push(std);
        output.push(rms);
        output.push(min);
        output.push(max);
        output.push(median_dt);
        output.push(mean_dt);
        output.push(jitter_fraction);
        match spectrum {
            Some((freq, amp, spc)) => {
                output.push(1.0);
                output.push(freq);
                output.push(amp);
                output.push(spc);
            }
            None => {
                output.push(0.0);
                output.push(f64::NAN);
                output.push(f64::NAN);
                output.push(f64::NAN);
            }
        }
        match &autocorr {
            Some(ac) => {
                output.push(1.0);
                output.push(ac.first_zero.unwrap_or(f64::NAN));
                output.push(ac.first_min.unwrap_or(f64::NAN));
                output.push(ac.integral_time.unwrap_or(f64::NAN));
                output.push(ac.shown as f64);
            }
            None => {
                output.push(0.0);
                output.push(f64::NAN);
                output.push(f64::NAN);
                output.push(f64::NAN);
                output.push(0.0);
            }
        }
        output.extend_from_slice(&block_means);
        if let Some(ac) = &autocorr {
            output.extend_from_slice(&ac.values[..ac.shown]);
        }
        Some(output.len())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn next_pow2_and_fft_inverse() {
        assert_eq!(next_pow2(1), 1);
        assert_eq!(next_pow2(9), 16);
        let mut re = vec![1.0, 2.0, 3.0, 4.0];
        let mut im = vec![0.0; 4];
        fft(&mut re, &mut im, false);
        fft(&mut re, &mut im, true);
        assert!((re[0] - 1.0).abs() < 1e-12);
        assert!((re[3] - 4.0).abs() < 1e-12);
    }
}

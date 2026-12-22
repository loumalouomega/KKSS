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

type Complex = [f64; 2];

fn mul(a: Complex, b: Complex) -> Complex {
    [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]
}
fn add(a: Complex, b: Complex) -> Complex {
    [a[0] + b[0], a[1] + b[1]]
}
fn sub(a: Complex, b: Complex) -> Complex {
    [a[0] - b[0], a[1] - b[1]]
}

/// `exp(-2 pi i k / n)` for `k < n / 2`. Built by doubling, so rounding grows
/// with log2(n) rather than n.
struct Twiddles {
    n: usize,
    values: Vec<Complex>,
}

impl Twiddles {
    fn new(n: usize) -> Self {
        let mut values = Vec::with_capacity(n / 2);
        values.push([1.0, 0.0]);
        while values.len() < n / 2 {
            let half = values.len();
            let angle = -2.0 * std::f64::consts::PI * half as f64 / n as f64;
            let step = [angle.cos(), angle.sin()];
            for k in 0..half {
                values.push(mul(values[k], step));
            }
        }
        Twiddles { n, values }
    }
}

/// Forward DFT of `m` real values given in `z` as `x[2k] + i x[2k + 1]` for the
/// first entries; the rest of the input is zero. Returns bins `0..m / 2`.
/// `m` is a power of two, at least 4, that divides the table size.
fn real_fft(z: &[Complex], m: usize, tw: &Twiddles) -> Vec<Complex> {
    let h = m / 2;
    let bits = h.trailing_zeros();
    // Zero padding leaves one nonzero entry in each bit-reversed run of
    // `run` values, so the first stages only copy it.
    let run = h / next_pow2(z.len());
    let mut out = vec![[0.0f64; 2]; h];
    for (k, &value) in z.iter().enumerate() {
        let start = if bits == 0 { 0 } else { ((k as u32).reverse_bits() >> (32 - bits)) as usize };
        out[start..start + run].fill(value);
    }
    let mut len = run;
    // One radix-2 stage when an odd number remain, then radix-4 stages.
    if (h / len).trailing_zeros() % 2 == 1 {
        let stride = tw.n / (2 * len);
        for block in out.chunks_exact_mut(2 * len) {
            let (a, b) = block.split_at_mut(len);
            for (k, (a, b)) in a.iter_mut().zip(b).enumerate() {
                let v = mul(*b, tw.values[k * stride]);
                (*a, *b) = (add(*a, v), sub(*a, v));
            }
        }
        len *= 2;
    }
    while len < h {
        let stride = tw.n / (4 * len);
        for block in out.chunks_exact_mut(4 * len) {
            let (a, rest) = block.split_at_mut(len);
            let (b, rest) = rest.split_at_mut(len);
            let (c, d) = rest.split_at_mut(len);
            for (k, (((a, b), c), d)) in a.iter_mut().zip(b).zip(c).zip(d).enumerate() {
                let w1 = tw.values[k * stride];
                let w2 = tw.values[2 * k * stride];
                let (vb, vd) = (mul(*b, w2), mul(*d, w2));
                let (a0, a1) = (add(*a, vb), sub(*a, vb));
                let c0 = mul(add(*c, vd), w1);
                let t = mul(sub(*c, vd), w1);
                let c1 = [t[1], -t[0]];
                (*a, *c) = (add(a0, c0), sub(a0, c0));
                (*b, *d) = (add(a1, c1), sub(a1, c1));
            }
        }
        len *= 4;
    }
    // Split the packed transform into the bins of the real signal.
    let stride = tw.n / m;
    let first = out[0];
    out[0] = [first[0] + first[1], 0.0];
    for k in 1..=h / 2 {
        let (p, q) = (out[k], out[h - k]);
        let even = [(p[0] + q[0]) / 2.0, (p[1] - q[1]) / 2.0];
        let odd = [(p[1] + q[1]) / 2.0, (q[0] - p[0]) / 2.0];
        let t = mul(odd, tw.values[k * stride]);
        out[k] = add(even, t);
        out[h - k] = [even[0] - t[0], t[1] - even[1]];
    }
    out
}

/// Pack a real signal for `real_fft`.
fn pack(values: impl Iterator<Item = f64>) -> Vec<Complex> {
    let mut z = Vec::with_capacity(values.size_hint().0 / 2 + 1);
    for (i, value) in values.enumerate() {
        if i % 2 == 0 {
            z.push([value, 0.0]);
        } else {
            z[i / 2][1] = value;
        }
    }
    z
}

fn spectrum_size(n: usize) -> usize {
    next_pow2((n * 8).max(256))
}

fn dominant_frequency(centered: &[f64], fs: f64, tw: &Twiddles) -> Option<(f64, f64, f64)> {
    let n = centered.len();
    let m = spectrum_size(n);
    let mut window = vec![0.0f64; n];
    for i in 0..n.div_ceil(2) {
        let w = 0.5 * (1.0 - (2.0 * std::f64::consts::PI * i as f64 / (n - 1) as f64).cos());
        window[i] = w;
        window[n - 1 - i] = w;
    }
    let window_sum = window.iter().fold(0.0, |sum, w| sum + w);
    let bins = real_fft(&pack(centered.iter().zip(&window).map(|(v, w)| v * w)), m, tw);
    let at = |k: usize| magnitude(bins[k][0], bins[k][1]);
    let half = m >> 1;
    let mut best = 1usize;
    let mut best_square = 0.0f64;
    for (k, bin) in bins.iter().enumerate().skip(1) {
        let square = bin[0] * bin[0] + bin[1] * bin[1];
        if square > best_square {
            best_square = square;
            best = k;
        }
    }
    if !(1e-280..=1e280).contains(&best_square) {
        // The squares left the safe range: compare scaled magnitudes instead.
        best = (1..half).fold(1, |best, k| if at(k) > at(best) { k } else { best });
    }
    let best_mag = at(best);
    if !(best_mag > 0.0) {
        return None;
    }
    let mut delta = 0.0f64;
    if best > 1 && best < half - 1 {
        let log = |k: usize| at(k).max(f64::MIN_POSITIVE).ln();
        let (a, b, c) = (log(best - 1), log(best), log(best + 1));
        let denom = a - 2.0 * b + c;
        if denom.is_finite() && denom.abs() > 1e-18 {
            delta = (0.5 * (a - c) / denom).clamp(-0.5, 0.5);
        }
    }
    let frequency_hz = (best as f64 + delta) * (fs / m as f64);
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

fn autocorrelation(centered: &[f64], fs: f64, lag_limit: usize, tw: &Twiddles) -> Option<Autocorrelation> {
    let n = centered.len();
    let m = next_pow2((n * 2).max(2));
    let bins = real_fft(&pack(centered.iter().copied()), m, tw);
    // The Nyquist bin is the alternating sum; the transform does not return it.
    let nyquist = centered.iter().enumerate().fold(0.0, |sum, (i, v)| if i % 2 == 0 { sum + v } else { sum - v });
    let power = |k: usize| {
        let k = k.min(m - k);
        if k == m / 2 { nyquist * nyquist } else { bins[k][0] * bins[k][0] + bins[k][1] * bins[k][1] }
    };
    // The power spectrum is real and even, so a forward transform inverts it.
    let correlation = real_fft(&pack((0..m).map(power)), m, tw);
    let zero = correlation[0][0];
    if !(zero > 0.0) {
        return None;
    }
    let values: Vec<f64> = correlation[..n].iter().map(|c| c[0] / zero).collect();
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
        let mut unsorted = dts.clone();
        let median_dt = *unsorted.select_nth_unstable_by((n - 1) / 2, f64::total_cmp).1;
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
        let (mut spectrum, mut autocorr) = (None, None);
        if uniform && std > 0.0 && n >= 8 {
            let tw = Twiddles::new(spectrum_size(n));
            spectrum = dominant_frequency(&centered, fs, &tw);
            if spectrum.is_some() {
                autocorr = autocorrelation(&centered, fs, lag_limit, &tw);
            }
        }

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
    fn real_fft_matches_direct_dft() {
        assert_eq!(next_pow2(1), 1);
        assert_eq!(next_pow2(9), 16);
        let mut seed = 7;
        for m in [4usize, 8, 16, 64, 128, 512] {
            for n in [1, 3, m / 8, m / 2, m - 1, m] {
                if n < 1 || n > m {
                    continue;
                }
                let x: Vec<f64> = (0..n).map(|_| crate::grid::tests::random(&mut seed) - 0.5).collect();
                // A table for a larger size must work too.
                for table in [m, 4 * m] {
                    let bins = real_fft(&pack(x.iter().copied()), m, &Twiddles::new(table));
                    assert_eq!(bins.len(), m / 2);
                    for (k, bin) in bins.iter().enumerate() {
                        let mut expected = [0.0, 0.0];
                        for (i, v) in x.iter().enumerate() {
                            let angle = -2.0 * std::f64::consts::PI * ((k * i) % m) as f64 / m as f64;
                            expected = add(expected, [v * angle.cos(), v * angle.sin()]);
                        }
                        assert!((bin[0] - expected[0]).abs() < 1e-12 && (bin[1] - expected[1]).abs() < 1e-12, "m={m} n={n} k={k}");
                    }
                }
            }
        }
    }
}

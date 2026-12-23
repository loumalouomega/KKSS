//! Uniaxial rainflow counting and S-N damage kernel. Input validation and
//! report text live in the TypeScript wrapper; this module owns the turning
//! point compression, four-point rainflow stack, S-N log-log lookup and
//! controlling-cycle ordering.

use crate::run_kernel;

#[derive(Clone, Copy)]
struct Point {
    value: f64,
    index: usize,
}

#[derive(Clone, Copy)]
struct Cycle {
    range: f64,
    mean: f64,
    count: f64,
    start: usize,
    end: usize,
}

struct OutOfRange {
    cycle: Cycle,
    effective_range: f64,
    code: f64,
}

struct Scored {
    cycle: Cycle,
    effective_range: f64,
    life: f64,
    damage: f64,
}

fn turning_points(values: &[f64]) -> Vec<Point> {
    let mut compressed: Vec<Point> = Vec::with_capacity(values.len());
    for (i, &value) in values.iter().enumerate() {
        if let Some(last) = compressed.last_mut() {
            if last.value == value {
                last.index = i;
                continue;
            }
        }
        compressed.push(Point { value, index: i });
    }
    if compressed.len() <= 2 {
        return compressed;
    }
    let mut out = Vec::with_capacity(compressed.len());
    out.push(compressed[0]);
    for i in 1..compressed.len() - 1 {
        let a = compressed[i - 1].value;
        let b = compressed[i].value;
        let c = compressed[i + 1].value;
        if (b - a) * (c - b) < 0.0 {
            out.push(compressed[i]);
        }
    }
    out.push(compressed[compressed.len() - 1]);
    out
}

fn rainflow(values: &[f64]) -> Vec<Cycle> {
    if values.len() < 2 {
        return Vec::new();
    }
    let mut stack: Vec<Point> = Vec::new();
    let mut cycles: Vec<Cycle> = Vec::new();
    for point in turning_points(values) {
        stack.push(point);
        while stack.len() >= 4 {
            let n = stack.len();
            let a = stack[n - 4];
            let b = stack[n - 3];
            let c = stack[n - 2];
            let d = stack[n - 1];
            let x = (b.value - a.value).abs();
            let y = (c.value - b.value).abs();
            let z = (d.value - c.value).abs();
            if !(y <= x && y <= z) {
                break;
            }
            cycles.push(Cycle {
                range: y,
                mean: (b.value + c.value) / 2.0,
                count: 1.0,
                start: b.index,
                end: c.index,
            });
            let d = stack.pop().expect("stack has four points");
            stack.pop();
            stack.pop();
            stack.push(d);
        }
    }
    for i in 0..stack.len().saturating_sub(1) {
        let a = stack[i];
        let b = stack[i + 1];
        cycles.push(Cycle {
            range: (b.value - a.value).abs(),
            mean: (a.value + b.value) / 2.0,
            count: 0.5,
            start: a.index,
            end: b.index,
        });
    }
    cycles
}

struct SnCurve<'a> {
    ranges: &'a [f64],
    cycles: &'a [f64],
    log_ranges: Vec<f64>,
    log_cycles: Vec<f64>,
}

impl<'a> SnCurve<'a> {
    fn new(ranges: &'a [f64], cycles: &'a [f64]) -> Self {
        let logs = |values: &[f64]| values.iter().map(|v| v.log10()).collect();
        SnCurve { ranges, cycles, log_ranges: logs(ranges), log_cycles: logs(cycles) }
    }

    /// Log-log interpolation between the points around `range`, never beyond them.
    fn cycles_to_failure(&self, range: f64) -> Option<f64> {
        if !range.is_finite() || range <= 0.0 {
            return None;
        }
        let i = self.ranges.partition_point(|&r| r < range);
        if *self.ranges.get(i)? == range {
            return Some(self.cycles[i]);
        }
        let a = i.checked_sub(1)?;
        let fraction = (range.log10() - self.log_ranges[a]) / (self.log_ranges[i] - self.log_ranges[a]);
        Some(10f64.powf(self.log_cycles[a] + fraction * (self.log_cycles[i] - self.log_cycles[a])))
    }
}

/// Input layout: `[values(n), snRanges(m), snCycles(m)]`.
/// Output: 12-value header (full, half, total, zeroRange, outOfRangeCount,
/// complete, partialDamage, rangeMin, rangeMax, returnedCycles,
/// returnedControlling, reserved), then the first `returnedCycles` cycles
/// (5 values each), all out-of-range cycles (7 values each: cycle + effective
/// range + reason code), and the top `returnedControlling` cycles (8 values
/// each: cycle + effective range + life + damage).
#[no_mangle]
pub extern "C" fn fatigue_kernel(n: usize, m: usize, limit: usize, method: i32, ultimate: f64) -> i32 {
    run_kernel(|input, output| {
        if n < 2 || n > 200000 || m < 2 || m > 100 || limit < 1 || !(0..=2).contains(&method) {
            return None;
        }
        if input.len() < n + 2 * m {
            return None;
        }
        let values = &input[..n];
        let ranges = &input[n..n + m];
        let curve = SnCurve::new(ranges, &input[n + m..n + 2 * m]);
        let mut range_min = values[0];
        let mut range_max = values[0];
        for &value in values {
            if value < range_min {
                range_min = value;
            }
            if value > range_max {
                range_max = value;
            }
        }

        let all = rainflow(values);
        let mut nonzero: Vec<Cycle> = Vec::new();
        let mut zero_range = 0usize;
        let mut full_cycles = 0usize;
        let mut half_cycles = 0usize;
        for cycle in all {
            if cycle.range > 0.0 {
                if cycle.count == 1.0 {
                    full_cycles += 1;
                } else {
                    half_cycles += 1;
                }
                nonzero.push(cycle);
            } else {
                zero_range += 1;
            }
        }
        let mut out_of_range: Vec<OutOfRange> = Vec::new();
        let mut scored: Vec<Scored> = Vec::new();
        let mut partial_damage = 0.0f64;
        for &cycle in &nonzero {
            let mut effective_range = cycle.range;
            let mut invalid_mean = false;
            if method == 1 || method == 2 {
                let amplitude = cycle.range / 2.0;
                let ratio = cycle.mean / ultimate;
                let denominator = if method == 1 { 1.0 - ratio } else { 1.0 - ratio * ratio };
                if !(denominator > 0.0) {
                    invalid_mean = true;
                } else {
                    effective_range = 2.0 * (amplitude / denominator);
                    if !effective_range.is_finite() {
                        invalid_mean = true;
                    }
                }
            }
            if invalid_mean {
                out_of_range.push(OutOfRange { cycle, effective_range: 0.0, code: 3.0 });
                continue;
            }
            match curve.cycles_to_failure(effective_range) {
                Some(life) => {
                    let damage = cycle.count / life;
                    partial_damage += damage;
                    scored.push(Scored { cycle, effective_range, life, damage });
                }
                None => {
                    let code = if effective_range < ranges[0] { 1.0 } else { 2.0 };
                    out_of_range.push(OutOfRange { cycle, effective_range, code });
                }
            }
        }
        let complete = out_of_range.is_empty();
        let returned_cycles = limit.min(nonzero.len());
        let by_damage = |a: &Scored, b: &Scored| {
            b.damage
                .total_cmp(&a.damage)
                .then_with(|| b.cycle.range.total_cmp(&a.cycle.range))
                .then_with(|| a.cycle.start.cmp(&b.cycle.start))
        };
        // Only the returned cycles need an order.
        let returned_controlling = limit.min(scored.len());
        if returned_controlling < scored.len() {
            scored.select_nth_unstable_by(returned_controlling, by_damage);
        }
        scored[..returned_controlling].sort_unstable_by(by_damage);

        output.push(full_cycles as f64);
        output.push(half_cycles as f64);
        output.push(nonzero.len() as f64);
        output.push(zero_range as f64);
        output.push(out_of_range.len() as f64);
        output.push(if complete { 1.0 } else { 0.0 });
        output.push(partial_damage);
        output.push(range_min);
        output.push(range_max);
        output.push(returned_cycles as f64);
        output.push(returned_controlling as f64);
        output.push(0.0);
        for cycle in &nonzero[..returned_cycles] {
            output.extend_from_slice(&[
                cycle.range,
                cycle.mean,
                cycle.count,
                cycle.start as f64,
                cycle.end as f64,
            ]);
        }
        for entry in &out_of_range {
            output.extend_from_slice(&[
                entry.cycle.range,
                entry.cycle.mean,
                entry.cycle.count,
                entry.cycle.start as f64,
                entry.cycle.end as f64,
                entry.effective_range,
                entry.code,
            ]);
        }
        for entry in &scored[..returned_controlling] {
            output.extend_from_slice(&[
                entry.cycle.range,
                entry.cycle.mean,
                entry.cycle.count,
                entry.cycle.start as f64,
                entry.cycle.end as f64,
                entry.effective_range,
                entry.life,
                entry.damage,
            ]);
        }
        Some(output.len())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn interpolates_only_inside_the_curve() {
        let curve = SnCurve::new(&[10.0, 100.0, 200.0], &[1e4, 1e2, 10.0]);
        assert_eq!(curve.cycles_to_failure(10.0), Some(1e4));
        assert_eq!(curve.cycles_to_failure(100.0), Some(1e2));
        assert_eq!(curve.cycles_to_failure(200.0), Some(10.0));
        assert!((curve.cycles_to_failure(1000f64.sqrt()).unwrap() - 1e3).abs() < 1e-9);
        assert_eq!(curve.cycles_to_failure(9.9), None);
        assert_eq!(curve.cycles_to_failure(200.1), None);
    }

    #[test]
    fn rainflow_repeats_fulls_and_halves() {
        let cycles = rainflow(&[10.0, -10.0, 10.0, -10.0, 10.0]);
        assert_eq!(cycles.len(), 3);
        assert_eq!(cycles[0].count, 1.0);
        assert_eq!(cycles[0].range, 20.0);
        assert_eq!(cycles[1].count, 0.5);
        assert_eq!(cycles[2].count, 0.5);
        assert!(rainflow(&[4.0, 4.0, 4.0]).is_empty());
    }
}

//! Synchronous, single-instance scratch buffers. The host writes only into
//! input, then copies the output before another call can resize either Vec.
use serde::Deserialize;
use std::cell::RefCell;

mod fatigue;
mod experimental;
mod field_diff;
mod geometry;
mod grid;
mod load_resultants;
mod manufactured;
mod mode_tracking;
mod rank_stats;
mod scalar;
mod wake;

#[derive(Default)]
struct Scratch {
    input: Vec<f64>,
    output: Vec<f64>,
}
thread_local! { static BUFFERS: RefCell<Scratch> = RefCell::default(); }

/// Shared entry point for numeric kernels: clears output, lends the host's
/// input buffer and output Vec to `f`, and reports its length (-1 on invalid
/// input). The host always validates the full payload shape before calling.
pub(crate) fn run_kernel(
    f: impl FnOnce(&[f64], &mut Vec<f64>) -> Option<usize>,
) -> i32 {
    BUFFERS.with_borrow_mut(|s| {
        s.output.clear();
        let Scratch { input, output } = s;
        match f(input, output) {
            Some(n) => n as i32,
            None => -1,
        }
    })
}

#[no_mangle]
pub extern "C" fn reserve(doubles: usize) -> *mut f64 {
    BUFFERS.with_borrow_mut(|s| {
        s.input.resize(doubles, 0.0);
        s.input.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn output() -> *const f64 {
    BUFFERS.with_borrow(|s| s.output.as_ptr())
}

// Only accept unambiguous v2 steps. Other records (including end markers,
// mixed versions and malformed rows) need the full TypeScript state machine.
#[derive(Deserialize)]
struct Step<'a> {
    adapter: &'a str,
    version: u8,
    event: &'a str,
    iteration: f64,
    time: f64,
    converged: serde_json::Value,
    residual: Option<f64>,
}

fn parse(input: &[u8], adapter: &[u8], out: &mut Vec<f64>) -> Option<()> {
    for line in input.split(|&b| b == b'\n') {
        if line.iter().all(u8::is_ascii_whitespace) {
            continue;
        }
        let row: Step = serde_json::from_slice(line).ok()?;
        if row.adapter.as_bytes() != adapter
            || row.version != 2
            || row.event != "step"
            || row.iteration.fract() != 0.0
            || row.iteration.abs() > 9007199254740991.0
            || !row.time.is_finite()
            || !(row.converged.is_boolean() || row.converged.is_null())
        {
            return None;
        }
        out.push(row.iteration);
        out.push(row.residual.filter(|x| *x >= 0.0).unwrap_or(f64::NAN));
    }
    Some(())
}

#[no_mangle]
pub extern "C" fn guard(bytes: usize, adapter_len: usize) -> i32 {
    BUFFERS.with_borrow_mut(|s| {
        s.output.clear();
        if bytes > s.input.len() * 8 || adapter_len > bytes {
            return -1;
        }
        // SAFETY: input is initialized and the byte count was checked above.
        let data = unsafe { std::slice::from_raw_parts(s.input.as_ptr().cast::<u8>(), bytes) };
        let (adapter, lines) = data.split_at(adapter_len);
        if parse(lines, adapter, &mut s.output).is_none() {
            return -1;
        }
        s.output.len() as i32
    })
}

// Select the first, lowest, highest and last finite point in each horizontal
// bucket. A negative encoded index tells the renderer to start a new line.
fn select(values: &[f64], width: usize, out: &mut Vec<f64>) {
    let mut broken = false;
    for (bucket, chunk) in values.chunks(width).enumerate() {
        let mut min = f64::INFINITY;
        let mut max = f64::NEG_INFINITY;
        let mut gaps = false;
        let mut first = None;
        let (mut lo, mut hi, mut last) = (0, 0, 0);
        for (i, &v) in chunk.iter().enumerate() {
            if !v.is_finite() {
                gaps = true;
                continue;
            }
            if v < min {
                min = v;
                lo = i;
            }
            if v > max {
                max = v;
                hi = i;
            }
            first.get_or_insert(i);
            last = i;
        }
        let Some(first) = first else {
            broken = true;
            continue;
        };
        let mut start = 0;
        for i in [first, lo.min(hi), lo.max(hi), last] {
            if i < start {
                continue;
            }
            let index = (bucket * width + i) as f64;
            out.push(
                if broken || (gaps && chunk[start..i].iter().any(|v| !v.is_finite())) {
                    -index - 1.0
                } else {
                    index
                },
            );
            start = i + 1;
            broken = false;
        }
        broken = last + 1 < chunk.len();
    }
}

#[no_mangle]
pub extern "C" fn envelope(width: usize) -> usize {
    BUFFERS.with_borrow_mut(|s| {
        s.output.clear();
        select(&s.input, width.max(1), &mut s.output);
        s.output.len()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn extrema_and_gaps() {
        let mut out = vec![];
        select(&[1., 3., f64::NAN, 0., 1., f64::NAN, 2.], 5, &mut out);
        assert_eq!(out, [0., 1., -4., 4., -7.]);
    }

    #[test]
    fn guard_projection() {
        let row = br#"{"version":2,"adapter":"a","iteration":1,"time":0,"converged":null,"event":"step","residual":0.2}"#;
        let mut out = vec![];
        assert!(parse(row, b"a", &mut out).is_some());
        assert_eq!(out, [1., 0.2]);
        assert!(parse(row, b"b", &mut out).is_none());
        assert!(parse(b"{}", b"a", &mut out).is_none());
    }
}

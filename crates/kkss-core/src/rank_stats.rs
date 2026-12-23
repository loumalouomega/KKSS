//! Rank correlations and binned conditional-mean variance for uncertainty
//! analysis. Every column is ranked once. Sums run in sample order, so results
//! are bit-identical to the TypeScript oracle.

use crate::run_kernel;

struct Ranked {
    /// Average ranks minus their mean.
    centered: Vec<f64>,
    squares: f64,
}

/// Sort key with the numeric order of finite doubles; both zeros compare equal.
fn key(value: f64) -> u64 {
    let bits = (value + 0.0).to_bits();
    if bits >> 63 == 1 { !bits } else { bits | 1 << 63 }
}

fn rank(values: &[f64], order: &mut Vec<(u64, u32)>) -> Ranked {
    let n = values.len();
    order.clear();
    order.extend(values.iter().enumerate().map(|(i, &v)| (key(v), i as u32)));
    order.sort_unstable();
    let mut ranks = vec![0.0f64; n];
    let mut i = 0;
    while i < n {
        let mut j = i + 1;
        while j < n && order[j].0 == order[i].0 {
            j += 1;
        }
        let average = (i + j - 1) as f64 / 2.0 + 1.0;
        for &(_, index) in &order[i..j] {
            ranks[index as usize] = average;
        }
        i = j;
    }
    let mean = ranks.iter().fold(0.0, |sum, r| sum + r) / n as f64;
    let mut squares = 0.0;
    for r in ranks.iter_mut() {
        *r -= mean;
        squares += *r * *r;
    }
    Ranked { centered: ranks, squares }
}

/// Input: `[x columns (nx*n), y columns (ny*n)]`. Output for each y then x:
/// Spearman rho (NaN when a column is constant); then, when `bins > 0`, the
/// variance of the y bin means over equal-count bins of x.
#[no_mangle]
pub extern "C" fn rank_stats_kernel(n: usize, nx: usize, ny: usize, bins: usize) -> i32 {
    run_kernel(|input, output| {
        if !(2..=100_000).contains(&n) || !(1..=50).contains(&nx) || !(1..=50).contains(&ny) || bins > 50 {
            return None;
        }
        let input = input.get(..n * (nx + ny))?;
        if input.iter().any(|v| !v.is_finite()) {
            return None;
        }
        let (x, y) = input.split_at(n * nx);
        let mut order = Vec::with_capacity(n);
        let mut bin_of = vec![0u8; if bins > 0 { n * nx } else { 0 }];
        let mut x_ranks = Vec::with_capacity(nx);
        for (d, column) in x.chunks_exact(n).enumerate() {
            x_ranks.push(rank(column, &mut order));
            if bins > 0 {
                for (position, &(_, index)) in order.iter().enumerate() {
                    bin_of[d * n + index as usize] = (position * bins / n) as u8;
                }
            }
        }
        output.resize(nx * ny * if bins > 0 { 2 } else { 1 }, 0.0);
        for (o, column) in y.chunks_exact(n).enumerate() {
            let ranked = rank(column, &mut order);
            // Four accumulators at once: each keeps its own sample order.
            for (chunk_index, chunk) in x_ranks.chunks(4).enumerate() {
                let at = |i: usize| &chunk[i.min(chunk.len() - 1)].centered[..n];
                let (a, b, c, d) = (at(0), at(1), at(2), at(3));
                let mut products = [0.0f64; 4];
                for (i, &dy) in ranked.centered.iter().enumerate() {
                    products[0] += a[i] * dy;
                    products[1] += b[i] * dy;
                    products[2] += c[i] * dy;
                    products[3] += d[i] * dy;
                }
                for (k, column) in chunk.iter().enumerate() {
                    output[o * nx + chunk_index * 4 + k] = if column.squares <= 1e-24 || ranked.squares <= 1e-24 {
                        f64::NAN
                    } else {
                        (products[k] / (column.squares * ranked.squares).sqrt()).clamp(-1.0, 1.0)
                    };
                }
            }
            if bins == 0 {
                continue;
            }
            let mean = column.iter().fold(0.0, |sum, v| sum + v) / n as f64;
            for d in 0..nx {
                let mut sums = [0.0f64; 256];
                let mut counts = [0u32; 256];
                for (&value, &bin) in column.iter().zip(&bin_of[d * n..(d + 1) * n]) {
                    sums[bin as usize] += value;
                    counts[bin as usize] += 1;
                }
                let mut between = 0.0;
                for b in 0..bins {
                    if counts[b] > 0 {
                        let difference = sums[b] / counts[b] as f64 - mean;
                        between += counts[b] as f64 / n as f64 * (difference * difference);
                    }
                }
                output[nx * ny + o * nx + d] = between;
            }
        }
        Some(output.len())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranks_ties_and_signed_zeros() {
        let ranked = rank(&[3.0, -0.0, 0.0, -2.0], &mut Vec::new());
        assert_eq!(ranked.centered, [1.5, 0.0, 0.0, -1.5]);
        assert_eq!(ranked.squares, 4.5);
        assert_eq!(rank(&[1.0; 5], &mut Vec::new()).squares, 0.0);
    }
}

//! One mesh level of the 1D manufactured-solution study: P1 load assembly,
//! tridiagonal solve and independent sixth-order error integration.

use crate::run_kernel;

/// `[kind (0 poly, 1 sin, 2 cos), coefficient, power or wave number]`.
struct Term {
    kind: u8,
    coefficient: f64,
    parameter: f64,
}

/// Returns `(u, u', u'')`.
fn exact(terms: &[Term], x: f64) -> (f64, f64, f64) {
    let (mut u, mut first, mut second) = (0.0, 0.0, 0.0);
    for t in terms {
        let (c, k) = (t.coefficient, t.parameter);
        if t.kind == 0 {
            let p = k as i32;
            u += c * x.powi(p);
            if p >= 1 {
                first += c * k * x.powi(p - 1);
            }
            if p >= 2 {
                second += c * k * (k - 1.0) * x.powi(p - 2);
            }
            continue;
        }
        let (sin, cos) = (k * x).sin_cos();
        let (value, slope) = if t.kind == 1 { (sin, cos) } else { (cos, -sin) };
        u += c * value;
        first += c * k * slope;
        second -= c * k * k * value;
    }
    (u, first, second)
}

const ERROR_NODES: [f64; 6] = [
    0.03376524289842399, 0.16939530676686774, 0.38069040695840155,
    0.6193095930415985, 0.8306046932331322, 0.966234757101576,
];
const ERROR_WEIGHTS: [f64; 6] = [
    0.08566224618958517, 0.1803807865240693, 0.23395696728634552,
    0.23395696728634552, 0.1803807865240693, 0.08566224618958517,
];

/// Input: `terms * 3` values, then `points * 2` quadrature nodes and weights.
/// Output: `[l2Sq, energySq, exactL2Sq, exactEnergySq, cross, solutionL2Sq]`.
#[no_mangle]
pub extern "C" fn manufactured_level_kernel(
    terms: usize,
    points: usize,
    elements: usize,
    length: f64,
    coefficient: f64,
    sign: f64,
) -> i32 {
    run_kernel(|input, output| {
        if !(1..=20).contains(&terms) || !(1..=3).contains(&points) || !(1..=20_000).contains(&elements) {
            return None;
        }
        let input = input.get(..terms * 3 + points * 2)?;
        let (raw_terms, rule) = input.split_at(terms * 3);
        let terms: Vec<Term> = raw_terms
            .chunks_exact(3)
            .map(|t| Term { kind: t[0] as u8, coefficient: t[1], parameter: t[2] })
            .collect();
        let h = length / elements as f64;
        let mut load = vec![0.0f64; elements + 1];
        for e in 0..elements {
            let x0 = e as f64 * h;
            for point in rule.chunks_exact(2) {
                let (xi, weight) = (point[0], point[1]);
                let source = sign * (-coefficient * exact(&terms, x0 + xi * h).2);
                load[e] += source * (1.0 - xi) * h * weight;
                load[e + 1] += source * xi * h * weight;
            }
        }
        let mut nodes = vec![0.0f64; elements + 1];
        nodes[0] = exact(&terms, 0.0).0;
        nodes[elements] = exact(&terms, length).0;
        let interior = elements - 1;
        if interior > 0 {
            let off = -coefficient / h;
            let diagonal = 2.0 * coefficient / h;
            load[1] += coefficient / h * nodes[0];
            load[interior] += coefficient / h * nodes[elements];
            let mut upper = vec![0.0f64; elements];
            upper[1] = off / diagonal;
            nodes[1] = load[1] / diagonal;
            for i in 2..=interior {
                let denominator = diagonal - off * upper[i - 1];
                upper[i] = off / denominator;
                nodes[i] = (load[i] - off * nodes[i - 1]) / denominator;
            }
            for i in (1..interior).rev() {
                nodes[i] -= upper[i] * nodes[i + 1];
            }
        }
        let mut sums = [0.0f64; 6];
        for e in 0..elements {
            let x0 = e as f64 * h;
            let slope = (nodes[e + 1] - nodes[e]) / h;
            for (xi, weight) in ERROR_NODES.iter().zip(ERROR_WEIGHTS) {
                let w = weight * h;
                let (u, first, _) = exact(&terms, x0 + xi * h);
                let approximate = nodes[e] * (1.0 - xi) + nodes[e + 1] * xi;
                let error = approximate - u;
                let gradient = slope - first;
                sums[0] += w * error * error;
                sums[1] += w * coefficient * gradient * gradient;
                sums[2] += w * u * u;
                sums[3] += w * coefficient * first * first;
                sums[4] += w * approximate * u;
                sums[5] += w * approximate * approximate;
            }
        }
        output.extend_from_slice(&sums);
        Some(output.len())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn differentiates_terms() {
        let terms = [
            Term { kind: 0, coefficient: 2.0, parameter: 3.0 },
            Term { kind: 1, coefficient: 1.0, parameter: 2.0 },
            Term { kind: 2, coefficient: 1.0, parameter: 1.0 },
        ];
        let (u, first, second) = exact(&terms, 0.5);
        assert!((u - (0.25 + 1f64.sin() + 0.5f64.cos())).abs() < 1e-14);
        assert!((first - (1.5 + 2.0 * 1f64.cos() - 0.5f64.sin())).abs() < 1e-14);
        assert!((second - (6.0 - 4.0 * 1f64.sin() - 0.5f64.cos())).abs() < 1e-14);
    }
}

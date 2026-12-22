//! Sensor CSV parser kernel for experimental alignment: fast path for the
//! common header/time/value(/uncertainty) table. Invalid or unusual input
//! returns -1 so the TypeScript implementation raises the exact diagnostic.

use crate::run_kernel;
use std::cmp::Ordering;

fn parse_cells(line: &str) -> Option<Vec<String>> {
    let mut cells: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut quoted = false;
    let mut chars = line.chars().peekable();
    while let Some(ch) = chars.next() {
        if quoted {
            if ch == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    current.push('"');
                } else {
                    quoted = false;
                }
            } else {
                current.push(ch);
            }
        } else if ch == '"' {
            quoted = true;
        } else if ch == ',' {
            cells.push(current.trim().to_string());
            current.clear();
        } else {
            current.push(ch);
        }
    }
    if quoted {
        return None;
    }
    cells.push(current.trim().to_string());
    Some(cells)
}

fn parse_number(text: &str) -> Option<f64> {
    if text.is_empty() {
        return Some(0.0);
    }
    let value: f64 = text.parse().ok()?;
    if value.is_finite() {
        Some(value)
    } else {
        None
    }
}

/// Input: UTF-8 sensor CSV bytes. Output: sorted `[time, value, uncertainty]`
/// triples; an absent uncertainty column is encoded as -1.
#[no_mangle]
pub extern "C" fn sensor_csv_kernel(bytes: usize) -> i32 {
    run_kernel(|input, output| {
        if bytes == 0 || bytes > 64 * 1024 * 1024 || bytes > input.len() * 8 {
            return None;
        }
        // The host wrote UTF-8 bytes into the shared input Vec.
        let data = unsafe { std::slice::from_raw_parts(input.as_ptr().cast::<u8>(), bytes) };
        let text = std::str::from_utf8(data).ok()?;
        let text = text.strip_prefix('\u{FEFF}').unwrap_or(text);
        let mut lines: Vec<&str> = Vec::new();
        let mut start = 0usize;
        let bytes_slice = text.as_bytes();
        for i in 0..bytes_slice.len() {
            if bytes_slice[i] == b'\n' {
                let end = if i > start && bytes_slice[i - 1] == b'\r' { i - 1 } else { i };
                let line = &text[start..end];
                if !line.trim().is_empty() {
                    lines.push(line);
                }
                start = i + 1;
            }
        }
        if start <= text.len() {
            let line = &text[start..];
            if !line.trim().is_empty() {
                lines.push(line);
            }
        }
        if lines.len() < 2 || lines.len() > 100_001 {
            return None;
        }
        let header: Vec<String> = parse_cells(lines[0])?.iter().map(|cell| cell.to_lowercase()).collect();
        let time_index = header.iter().position(|cell| cell == "time")?;
        let value_index = header.iter().position(|cell| cell == "value")?;
        let uncertainty_index = header.iter().position(|cell| cell == "uncertainty");
        let mut rows: Vec<(f64, f64, f64)> = Vec::with_capacity(lines.len() - 1);
        for line in lines.iter().skip(1) {
            let mut picked = [None; 3];
            let mut pick = |i: usize, cell: &'_ str| -> Option<()> {
                if i == time_index {
                    picked[0] = Some(parse_number(cell)?);
                } else if i == value_index {
                    picked[1] = Some(parse_number(cell)?);
                } else if Some(i) == uncertainty_index && !cell.is_empty() {
                    picked[2] = Some(parse_number(cell)?);
                }
                Some(())
            };
            if line.contains('"') {
                for (i, cell) in parse_cells(line)?.iter().enumerate() {
                    pick(i, cell)?;
                }
            } else {
                for (i, cell) in line.split(',').enumerate() {
                    pick(i, cell.trim())?;
                }
            }
            // The host must raise the row-specific missing-column error.
            let (time, value) = (picked[0]?, picked[1]?);
            let uncertainty = match uncertainty_index {
                Some(_) => picked[2].filter(|u| *u >= 0.0)?,
                None => -1.0,
            };
            rows.push((time, value, uncertainty));
        }
        rows.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(Ordering::Equal));
        for i in 1..rows.len() {
            if rows[i].0 <= rows[i - 1].0 {
                return None;
            }
        }
        output.reserve(rows.len() * 3);
        for (time, value, uncertainty) in rows {
            output.push(time);
            output.push(value);
            output.push(uncertainty);
        }
        Some(output.len())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_sorts_and_handles_quotes() {
        let text = b"time,value,uncertainty\r\n1,\"2.5\",0.1\r\n0,1,0.2\r\n";
        let ptr = crate::reserve((text.len() + 7) / 8);
        unsafe {
            std::slice::from_raw_parts_mut(ptr.cast::<u8>(), text.len()).copy_from_slice(text);
        }
        assert_eq!(sensor_csv_kernel(text.len()), 6);
        let out = unsafe { std::slice::from_raw_parts(crate::output(), 6) };
        assert_eq!(out, &[0.0, 1.0, 0.2, 1.0, 2.5, 0.1]);
    }
}

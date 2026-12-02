//! Check a sheet body's flat pattern (`sheet.flat_pattern`'s reply) against one SendCutSend
//! material's published limits. Flat patterns are in millimetres, SendCutSend's limits in inches.

use crate::data::Material;
use serde::Serialize;
use serde_json::Value;

const MM_PER_IN: f64 = 25.4;
/// How far a thickness or radius may be from SendCutSend's and still count as theirs (in).
const MATCH_IN: f64 = 0.0015;

#[derive(Serialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Outcome {
    Pass,
    Fail,
    Info,
}

#[derive(Serialize, Debug)]
pub struct Row {
    pub check: String,
    pub result: Outcome,
    pub value: String,
    pub limit: String,
}

fn row(check: impl Into<String>, result: Outcome, value: impl Into<String>, limit: impl Into<String>) -> Row {
    Row { check: check.into(), result, value: value.into(), limit: limit.into() }
}

fn pass_if(ok: bool) -> Outcome {
    if ok { Outcome::Pass } else { Outcome::Fail }
}

fn inch(v: f64) -> String {
    format!("{v:.3} in")
}

type P = [f64; 2];

fn point(v: &Value) -> Option<P> {
    Some([v.get(0)?.as_f64()?, v.get(1)?.as_f64()?])
}

fn loops(v: &Value) -> Vec<Vec<P>> {
    v.as_array().into_iter().flatten().map(|l| l.as_array().into_iter().flatten().filter_map(point).collect()).collect()
}

fn sub(a: P, b: P) -> P {
    [a[0] - b[0], a[1] - b[1]]
}

fn dot(a: P, b: P) -> f64 {
    a[0] * b[0] + a[1] * b[1]
}

fn dist_to_segment(p: P, a: P, b: P) -> f64 {
    let ab = sub(b, a);
    let len2 = dot(ab, ab);
    let t = if len2 > 0.0 { (dot(sub(p, a), ab) / len2).clamp(0.0, 1.0) } else { 0.0 };
    let q = [a[0] + t * ab[0], a[1] + t * ab[1]];
    dot(sub(p, q), sub(p, q)).sqrt()
}

/// Distance from `p` to the nearest edge of any closed loop.
fn dist_to_loops(p: P, loops: &[Vec<P>]) -> f64 {
    let mut best = f64::INFINITY;
    for l in loops {
        for i in 0..l.len() {
            best = best.min(dist_to_segment(p, l[i], l[(i + 1) % l.len()]));
        }
    }
    best
}

/// Every check of `flat` (one body's flat pattern) against `m`. Rows in a fixed order: thickness,
/// bending, flat size, holes, then each bend.
pub fn check(m: &Material, flat: &Value) -> Vec<Row> {
    let mut rows = Vec::new();
    let t_mm = flat["thickness"].as_f64().or_else(|| flat["flat_size_mm"][2].as_f64()).unwrap_or(0.0);
    let t = t_mm / MM_PER_IN;
    let stock: f64 = m.thickness.parse().unwrap_or(f64::NAN);
    rows.push(row("Thickness", pass_if((t - stock).abs() <= MATCH_IN), inch(t), format!("{} in (SendCutSend stock)", m.thickness)));

    let bends = flat["bends"].as_array().cloned().unwrap_or_default();
    let bent = !bends.is_empty();
    if bent {
        match &m.bend {
            Some(_) => rows.push(row("Bending", Outcome::Pass, format!("{} bend(s)", bends.len()), "SendCutSend bends this material")),
            None => rows.push(row("Bending", Outcome::Fail, format!("{} bend(s)", bends.len()), "SendCutSend doesn't bend this material")),
        }
    }

    // Flat size: SendCutSend gives long side x short side.
    let mut dims = [flat["flat_size_mm"][0].as_f64().unwrap_or(0.0) / MM_PER_IN, flat["flat_size_mm"][1].as_f64().unwrap_or(0.0) / MM_PER_IN];
    dims.sort_by(|a, b| b.total_cmp(a));
    let size = format!("{:.3} x {:.3} in", dims[0], dims[1]);
    let (min, max, what) = match (&m.bend, bent) {
        (Some(b), true) => (b.min_flat, b.max_flat, "for bending"),
        _ => (m.cut.min_part, m.cut.max_part, "for cutting"),
    };
    if let Some(min) = min {
        rows.push(row("Flat size (smallest)", pass_if(dims[0] >= min[0] && dims[1] >= min[1]), &size, format!("at least {} x {} in {what}", min[0], min[1])));
    }
    if let Some(max) = max {
        rows.push(row("Flat size (largest)", pass_if(dims[0] <= max[0] && dims[1] <= max[1]), &size, format!("at most {} x {} in {what}", max[0], max[1])));
    }

    // Holes: the smallest round hole, and the cut-out closest to an outside edge.
    let outline = loops(&flat["outline"]);
    let shapes = flat["cutout_shapes"].as_array().cloned().unwrap_or_default();
    let cutouts = loops(&flat["cutouts"]);
    let circles: Vec<(P, f64)> =
        shapes.iter().filter_map(|s| Some((point(&s["circle"]["center"])?, s["circle"]["radius"].as_f64()?))).collect();
    if let (Some(min_hole), Some(smallest)) = (m.cut.min_hole, circles.iter().map(|c| 2.0 * c.1).reduce(f64::min)) {
        let d = smallest / MM_PER_IN;
        rows.push(row("Smallest hole", pass_if(d >= min_hole), format!("{d:.3} in dia"), format!("at least {min_hole} in")));
    }
    if let Some(min_edge) = m.cut.min_hole_to_edge {
        let mut closest = f64::INFINITY;
        for (i, l) in cutouts.iter().enumerate() {
            // A round hole's exact shape is its circle; other cut-outs are measured from their points.
            let d = match shapes.get(i).and_then(|s| Some((point(&s["circle"]["center"])?, s["circle"]["radius"].as_f64()?))) {
                Some((c, r)) => dist_to_loops(c, &outline) - r,
                None => l.iter().map(|&p| dist_to_loops(p, &outline)).fold(f64::INFINITY, f64::min),
            };
            closest = closest.min(d);
        }
        if closest.is_finite() {
            let d = closest / MM_PER_IN;
            rows.push(row("Cut-out to edge", pass_if(d >= min_edge), inch(d), format!("at least {min_edge} in")));
        }
    }

    // Each bend: angle, length, radius and the shorter of its two flanges.
    let lines: Vec<(P, P)> = bends.iter().filter_map(|b| Some((point(&b["start"])?, point(&b["end"])?))).collect();
    let points: Vec<P> = outline.iter().flatten().copied().collect();
    for (i, b) in bends.iter().enumerate() {
        let name = format!("Bend {}", b["bend"].as_u64().map_or(i + 1, |n| n as usize));
        let angle = b["angle_deg"].as_f64().unwrap_or(0.0);
        let Some(spec) = &m.bend else { continue };
        if let (Some(lo), Some(hi)) = (spec.min_angle, spec.max_angle) {
            rows.push(row(format!("{name} angle"), pass_if(angle >= lo - 1e-6 && angle <= hi + 1e-6), format!("{angle:.1}°"), format!("{lo}° to {hi}°")));
        }
        let length = b["length"].as_f64().unwrap_or(0.0) / MM_PER_IN;
        if let Some(max) = spec.max_bend_length {
            rows.push(row(format!("{name} length"), pass_if(length <= max), inch(length), format!("at most {max} in")));
        }
        let radius = b["radius"].as_f64().unwrap_or(0.0) / MM_PER_IN;
        if let Ok(want) = spec.radius.parse::<f64>() {
            rows.push(row(format!("{name} radius"), pass_if((radius - want).abs() <= MATCH_IN), inch(radius), format!("{want} in (SendCutSend's only radius)")));
        }
        let Some(&(start, end)) = lines.get(i) else { continue };
        let Some(flat_flange) = shorter_flange(start, end, &points, &lines, i) else { continue };
        let d = flat_flange / MM_PER_IN;
        if let Some(min) = spec.min_flange_before {
            rows.push(row(format!("{name} flange (flat)"), pass_if(d >= min), inch(d), format!("at least {min} in from the bend line")));
        }
        // The formed flange, outside: the flat length past the bend less half the bend allowance,
        // plus the outside setback (R + T) tan(angle / 2).
        let allowance = b["allowance"].as_f64().unwrap_or(0.0);
        let r_mm = b["radius"].as_f64().unwrap_or(0.0);
        let formed = (flat_flange - allowance / 2.0 + (r_mm + t_mm) * (angle.to_radians() / 2.0).tan()) / MM_PER_IN;
        if let Some(min) = spec.min_flange_after {
            rows.push(row(format!("{name} flange (formed)"), pass_if(formed >= min), inch(formed), format!("at least {min} in outside")));
        }
    }
    rows
}

/// The shorter of a bend's two flanges in the flat (mm): on each side of the bend line, how far
/// the outline reaches within the bend's span, stopping at the next parallel bend line.
fn shorter_flange(start: P, end: P, points: &[P], lines: &[(P, P)], me: usize) -> Option<f64> {
    let along = sub(end, start);
    let len = dot(along, along).sqrt();
    if len == 0.0 {
        return None;
    }
    let u = [along[0] / len, along[1] / len];
    let n = [-u[1], u[0]];
    let eps = 1e-6 * len.max(1.0);
    let (mut pos, mut neg) = (0.0f64, 0.0f64);
    for &p in points {
        let d = sub(p, start);
        let t = dot(d, u);
        if t < -eps || t > len + eps {
            continue;
        }
        let s = dot(d, n);
        if s > 0.0 { pos = pos.max(s) } else { neg = neg.max(-s) }
    }
    for (j, &(a, b)) in lines.iter().enumerate() {
        if j == me {
            continue;
        }
        let other = sub(b, a);
        let olen = dot(other, other).sqrt();
        if olen == 0.0 || (dot(other, u) / olen).abs() < 1.0 - 1e-6 {
            continue; // not parallel
        }
        let s = dot(sub(a, start), n);
        if s > eps { pos = pos.min(s) } else if s < -eps { neg = neg.min(-s) }
    }
    let sides: Vec<f64> = [pos, neg].into_iter().filter(|s| *s > 0.0).collect();
    sides.into_iter().reduce(f64::min)
}

pub fn passed(rows: &[Row]) -> bool {
    rows.iter().all(|r| r.result != Outcome::Fail)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn flat() -> Value {
        serde_json::from_str(include_str!("../testdata/flat-u-channel.json")).unwrap()
    }

    /// A made-up 1 mm sheet with SendCutSend-shaped limits, so the U channel's numbers are easy to follow.
    fn material(bend: bool) -> Material {
        let bend = bend.then(|| {
            json!({"rule": "SCS Test 1 mm", "k_factor": "0.45", "radius": "0.03937", "relief_depth": null,
                   "min_flange_before": 0.254, "min_flange_after": 0.286, "max_bend_length": 1.0,
                   "min_angle": 5, "max_angle": 130, "min_flat": [1.5, 0.375], "max_flat": [96, 30]})
        });
        serde_json::from_value(json!({
            "sku": "TEST-1", "name": "Test", "group": "Metals", "thickness": "0.03937", "gauge": null, "density_g_cm3": 2.7,
            "bend": bend,
            "cut": {"min_part": [0.373, 0.248], "max_part": [68, 44], "min_hole": 0.2, "min_hole_to_edge": 0.02}
        }))
        .unwrap()
    }

    fn get<'a>(rows: &'a [Row], check: &str) -> &'a Row {
        rows.iter().find(|r| r.check == check).unwrap_or_else(|| panic!("no row {check}: {rows:?}"))
    }

    #[test]
    fn u_channel_rows() {
        let rows = check(&material(true), &flat());
        assert_eq!(get(&rows, "Thickness").result, Outcome::Pass);
        assert_eq!(get(&rows, "Bending").result, Outcome::Pass);
        // 85.555 x 40 mm flat.
        assert_eq!(get(&rows, "Flat size (smallest)").value, "3.368 x 1.575 in");
        assert_eq!(get(&rows, "Flat size (smallest)").result, Outcome::Pass);
        // The 4 mm hole is under the made-up 0.2 in minimum; it sits 18 mm from the nearest edge.
        assert_eq!(get(&rows, "Smallest hole").result, Outcome::Fail);
        assert_eq!(get(&rows, "Cut-out to edge").value, "0.709 in");
        // 40 mm long bends over the made-up 1 in maximum.
        assert_eq!(get(&rows, "Bend 1 length").result, Outcome::Fail);
        assert_eq!(get(&rows, "Bend 1 radius").result, Outcome::Pass);
        // Bend 1's outside leg is 20.139 mm from its bend line (21 mm formed); the base side stops at bend 2.
        assert_eq!(get(&rows, "Bend 1 flange (flat)").value, "0.793 in");
        assert_eq!(get(&rows, "Bend 1 flange (formed)").value, "0.827 in");
        // Bend 2's lip: 5.139 mm flat, 6 mm formed, both under SendCutSend's minimums.
        assert_eq!(get(&rows, "Bend 2 flange (flat)").value, "0.202 in");
        assert_eq!(get(&rows, "Bend 2 flange (flat)").result, Outcome::Fail);
        assert_eq!(get(&rows, "Bend 2 flange (formed)").value, "0.236 in");
        assert_eq!(get(&rows, "Bend 2 flange (formed)").result, Outcome::Fail);
        assert!(!passed(&rows));
    }

    #[test]
    fn bending_a_material_sendcutsend_does_not_bend_fails() {
        let rows = check(&material(false), &flat());
        assert_eq!(get(&rows, "Bending").result, Outcome::Fail);
        assert!(rows.iter().all(|r| !r.check.starts_with("Bend 1")));
    }

    #[test]
    fn wrong_thickness_and_radius_fail() {
        let mut m = material(true);
        m.thickness = "0.048".into();
        if let Some(b) = m.bend.as_mut() {
            b.radius = "0.024".into();
        }
        let rows = check(&m, &flat());
        assert_eq!(get(&rows, "Thickness").result, Outcome::Fail);
        assert_eq!(get(&rows, "Bend 1 radius").result, Outcome::Fail);
    }
}

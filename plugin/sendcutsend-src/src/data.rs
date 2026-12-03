//! SendCutSend's sheet materials (bundled from their specs and catalog by scripts/make-pack.mjs)
//! and the SolidCraft command parameters made from them. No host calls here, so it tests natively.

use serde::Deserialize;
use serde_json::{Value, json};

const MM_PER_IN: f64 = 25.4;

/// The panel's Show choices: bendable materials, everything, a metal family (SendCutSend's
/// category) or one of SendCutSend's other material groups.
pub const FILTERS: [&str; 12] = [
    "Bendable",
    "All",
    "Aluminum",
    "Brass",
    "Copper",
    "Stainless Steel",
    "Steel",
    "Titanium",
    "Plastics",
    "Composites",
    "Wood and MDF",
    "Rubber and Gasket",
];
pub const DEFAULT_FILTER: &str = "Bendable";
/// The panel's Sort choices: material families together, or thinnest first.
pub const SORTS: [&str; 2] = ["Material", "Thickness"];
pub const DEFAULT_SORT: &str = "Material";

#[derive(Deserialize)]
pub struct Data {
    pub materials: Vec<Material>,
}

#[derive(Deserialize)]
pub struct Material {
    pub sku: String,
    pub name: String,
    pub group: String,
    /// Inches, as SendCutSend writes it ("0.040").
    pub thickness: String,
    pub gauge: Option<String>,
    pub density_g_cm3: Option<f64>,
    /// `{"appearance": name}` or `{"color": "#rrggbb"}`, as `material.create` takes it.
    pub look: Option<Value>,
    /// SolidCraft's schema-1 engineering card (SI), from SendCutSend's material properties.
    pub physical_card: Option<Value>,
    pub bend: Option<Bend>,
    pub cut: Cut,
}

/// SendCutSend's bending specs for one material and thickness. Lengths in inches, angles in degrees.
#[derive(Deserialize)]
pub struct Bend {
    /// The rule's name, the same as the rule pack's.
    pub rule: String,
    pub k_factor: String,
    pub radius: String,
    pub relief_depth: Option<String>,
    pub min_flange_before: Option<f64>,
    pub min_flange_after: Option<f64>,
    pub max_bend_length: Option<f64>,
    pub min_angle: Option<f64>,
    pub max_angle: Option<f64>,
    /// [long side, short side] of the flat part.
    pub min_flat: Option<[f64; 2]>,
    pub max_flat: Option<[f64; 2]>,
}

/// SendCutSend's cutting specs. Lengths in inches; part sizes are [long side, short side].
#[derive(Deserialize)]
pub struct Cut {
    pub min_part: Option<[f64; 2]>,
    pub max_part: Option<[f64; 2]>,
    pub min_hole: Option<f64>,
    pub min_hole_to_edge: Option<f64>,
}

pub fn load() -> Data {
    serde_json::from_str(include_str!("../data/materials.json")).expect("bundled materials.json is valid")
}

/// One row of the panel's material table. The rows are compiled in (`data/table.rs`, written with
/// materials.json) so listing them parses nothing: a workspace's on-enter hook gets 1,000,000 fuel,
/// and parsing materials.json takes more than ten times that.
pub struct Row {
    pub sku: &'static str,
    pub name: &'static str,
    pub group: &'static str,
    pub category: &'static str,
    /// "0.063 in (14 ga)", "(not bent)" when SendCutSend only cuts it.
    pub thickness: &'static str,
    pub bends: bool,
}

include!("../data/table.rs");

/// The rows a Show choice lists, in a Sort choice's order (material families together, or
/// thinnest first). Unknown choices fall back to the defaults.
pub fn rows(filter: &str, sort: &str) -> impl Iterator<Item = &'static Row> {
    let filter = if FILTERS.contains(&filter) { filter } else { DEFAULT_FILTER };
    let by_thickness = sort == "Thickness";
    (0..ROWS.len())
        .map(move |i| &ROWS[if by_thickness { BY_THICKNESS[i] as usize } else { i }])
        .filter(move |r| match filter {
            "Bendable" => r.bends,
            "All" => true,
            f => r.group == f || r.category == f,
        })
}

/// The material name (the dialogs' Material choice) of a SendCutSend SKU.
pub fn name_of(sku: &str) -> Option<&'static str> {
    ROWS.iter().find(|r| r.sku.eq_ignore_ascii_case(sku.trim())).map(|r| r.name)
}

/// Append `/materials/<i>/`, the prefix of row `i`'s cells in the panel data, without `format!`.
pub fn push_row_path(out: &mut String, i: usize) {
    let mut digits = [0u8; 20];
    let (mut n, mut at) = (i, digits.len());
    loop {
        at -= 1;
        digits[at] = b'0' + (n % 10) as u8;
        n /= 10;
        if n == 0 {
            break;
        }
    }
    out.push_str("/materials/");
    out.extend(digits[at..].iter().map(|&d| d as char));
    out.push('/');
}

fn inches_to_mm(s: &str) -> Option<f64> {
    s.trim().parse::<f64>().ok().map(|v| v * MM_PER_IN)
}

impl Data {
    pub fn find(&self, sku: &str) -> Option<&Material> {
        self.materials.iter().find(|m| m.sku.eq_ignore_ascii_case(sku.trim()))
    }
}

impl Material {
    pub fn thickness_mm(&self) -> Option<f64> {
        inches_to_mm(&self.thickness)
    }

    pub fn radius_mm(&self) -> Option<f64> {
        self.bend.as_ref().and_then(|b| inches_to_mm(&b.radius))
    }

    /// "5052 H32 Aluminum 0.040 in (18 ga)": what a person picks from.
    pub fn label(&self) -> String {
        match &self.gauge {
            Some(g) => format!("{} {} in ({g} ga)", self.name, self.thickness),
            None => format!("{} {} in", self.name, self.thickness),
        }
    }

    /// The SolidCraft physical material this one is assigned as: one per SendCutSend material,
    /// shared by its thicknesses.
    pub fn physical_name(&self) -> String {
        format!("SCS {}", self.name)
    }

    /// `material.create` parameters for the physical material (or, with `edit`, `material.edit`'s,
    /// which bring one made by an older plugin up to date): SendCutSend's density, a look that
    /// matches the material, and the engineering card. None when SendCutSend gives no density.
    pub fn physical_params(&self, edit: bool) -> Option<Value> {
        let density = self.density_g_cm3?;
        let mut p = if edit {
            json!({"material": self.physical_name(), "density_g_cm3": density})
        } else {
            json!({"name": self.physical_name(), "density_g_cm3": density})
        };
        if let Some(Value::Object(look)) = &self.look {
            for (k, v) in look {
                p[k] = v.clone();
            }
        }
        if let Some(card) = &self.physical_card {
            p["physical_card"] = card.clone();
        }
        Some(p)
    }

    /// `sheet.manage_rules` parameters that make (or update) this material's rule, with the
    /// pack's name and values; None when SendCutSend doesn't bend it.
    pub fn rule_params(&self, active: bool) -> Option<Value> {
        let b = self.bend.as_ref()?;
        let mut p = json!({
            "name": b.rule,
            "material": self.name,
            "thickness": format!("{} in", self.thickness),
            "k_factor": b.k_factor,
            "bend_radius": format!("{} in", b.radius),
            "unfold_method": "k_factor",
            "active": active,
        });
        if let Some(depth) = &b.relief_depth {
            p["relief_depth"] = json!(format!("{depth} in"));
        }
        Some(p)
    }
}

/// The timeline features whose rule makes a sheet body's sheet: base, contour, converted and
/// recognized sheets (`timeline.inspect`'s `type`). Their `rule` is what Apply to body changes.
pub const RULE_FEATURES: [&str; 5] = ["sheet_base", "sheet_contour", "sheet_convert", "sheet_surface_convert", "sheet_recognize"];

/// Whether a `timeline.inspect` reply is a feature that sets `body`'s sheet metal rule.
pub fn sets_rule_of(inspect: &Value, body: &str) -> bool {
    let kind = inspect["type"].as_str().unwrap_or_default();
    if !RULE_FEATURES.contains(&kind) || inspect["suppressed"].as_bool() == Some(true) {
        return false;
    }
    let def = &inspect["definition"];
    let named = |v: &Value| v.as_array().is_some_and(|names| names.iter().any(|n| n.as_str() == Some(body)));
    named(&def["body_names"]) || def["body"].as_str() == Some(body)
}

/// A selection field's body: `[{"type": "body", "name": "Plate"}]`, or a plain name from a script.
pub fn body_name(v: &Value) -> Option<String> {
    let first = match v {
        Value::Array(items) => items.first()?,
        other => other,
    };
    match first {
        Value::String(s) if !s.trim().is_empty() => Some(s.trim().to_string()),
        Value::Object(o) => o.get("name").and_then(Value::as_str).map(str::to_string),
        _ => None,
    }
}

/// The body of the first selected item in `document.inspect`'s `selection`: a body
/// (`{"type": "body", "name": …}`), or the body a selected face or edge is on (`{"body": …}`).
pub fn selected_body(selection: &Value) -> Option<&str> {
    selection.as_array()?.iter().find_map(|item| match item["type"].as_str()? {
        "body" => item["name"].as_str(),
        _ => item["body"].as_str(),
    })
}

/// A panel event's text value: `"Metals"`, or the typed form `{"text": "Metals"}`.
pub fn event_text(v: &Value) -> Option<&str> {
    match v {
        Value::String(s) => Some(s),
        Value::Object(o) => o.get("text").or_else(|| o.get("Text")).and_then(Value::as_str),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundled_data_loads_and_bendable_rules_match_the_pack_names() {
        let data = load();
        let al = data.find("alu-040").expect("5052 .040 is in the bundle");
        assert_eq!(al.label(), "5052 H32 Aluminum 0.040 in (18 ga)");
        let p = al.rule_params(true).unwrap();
        assert_eq!(p["name"], "SCS 5052 H32 Aluminum 0.040 in (18 ga)");
        assert_eq!(p["thickness"], "0.040 in");
        assert_eq!(p["bend_radius"], "0.024 in");
        assert_eq!(p["relief_depth"], "0.084 in");
        assert!((al.thickness_mm().unwrap() - 1.016).abs() < 1e-12);
    }

    #[test]
    fn a_material_sendcutsend_does_not_bend_has_no_rule() {
        let data = load();
        let al6061 = data.find("ALU6061-063").expect("6061 .063 is in the bundle");
        assert!(al6061.rule_params(true).is_none());
        assert_eq!(al6061.physical_name(), "SCS 6061 T6 Aluminum");
    }

    #[test]
    fn physical_material_carries_density_look_and_card() {
        let data = load();
        let al = data.find("ALU-040").unwrap();
        let create = al.physical_params(false).unwrap();
        assert_eq!(create["name"], "SCS 5052 H32 Aluminum");
        assert_eq!(create["appearance"], "Aluminum - Satin PBR");
        assert_eq!(create["physical_card"]["schema_version"], 1);
        assert!(create["physical_card"]["properties"].as_array().unwrap().iter().any(|p| p["data"]["kind"] == "elasticity"));
        let edit = al.physical_params(true).unwrap();
        assert_eq!(edit["material"], "SCS 5052 H32 Aluminum");
        assert!(edit.get("name").is_none());
        // A colour, not a library appearance, where SolidCraft has none that fits.
        let red = data.materials.iter().find(|m| m.name == "Acrylic-Red").unwrap();
        assert_eq!(red.physical_params(false).unwrap()["color"], "#c0392b");
    }

    #[test]
    fn table_matches_materials_and_filters() {
        let data = load();
        assert_eq!(ROWS.len(), data.materials.len());
        for (r, m) in ROWS.iter().zip(&data.materials) {
            assert_eq!((r.sku, r.name, r.group, r.bends), (m.sku.as_str(), m.name.as_str(), m.group.as_str(), m.bend.is_some()));
            assert!(r.thickness.starts_with(&format!("{} in", m.thickness)), "{}", m.sku);
        }
        let bendable = rows("Bendable", "Material").count();
        assert_eq!(bendable, data.materials.iter().filter(|m| m.bend.is_some()).count());
        assert_eq!(rows("All", "Material").count(), ROWS.len());
        assert!(rows("Aluminum", "Material").all(|r| r.category == "Aluminum") && rows("Aluminum", "Material").count() > 20);
        assert!(rows("Plastics", "Material").all(|r| r.group == "Plastics"));
        assert_eq!(rows("no such group", "Material").count(), bendable);
        // Material order keeps a family together; Thickness order is thinnest first and lists every row once.
        let aluminum: Vec<usize> = ROWS.iter().enumerate().filter(|(_, r)| r.category == "Aluminum").map(|(i, _)| i).collect();
        assert_eq!(aluminum.last().unwrap() - aluminum[0] + 1, aluminum.len());
        let inches = |r: &Row| r.thickness.split(' ').next().unwrap().parse::<f64>().unwrap();
        let thin: Vec<f64> = rows("All", "Thickness").map(inches).collect();
        assert_eq!(thin.len(), ROWS.len());
        assert!(thin.windows(2).all(|w| w[0] <= w[1]));
        assert_eq!(name_of("alu-040"), Some("5052 H32 Aluminum"));
        let mut path = String::new();
        for i in [0, 9, 10, 180] {
            push_row_path(&mut path, i);
        }
        assert_eq!(path, "/materials/0//materials/9//materials/10//materials/180/");
    }

    #[test]
    fn finds_the_features_that_set_a_bodys_rule() {
        let base = json!({"type": "sheet_base", "definition": {"body_names": ["Plate"]}});
        let convert = json!({"type": "sheet_convert", "definition": {"body": "Box"}});
        let edge = json!({"type": "sheet_edge", "definition": {"body_names": ["Plate"]}});
        let suppressed = json!({"type": "sheet_base", "suppressed": true, "definition": {"body_names": ["Plate"]}});
        assert!(sets_rule_of(&base, "Plate"));
        assert!(!sets_rule_of(&base, "Other"));
        assert!(sets_rule_of(&convert, "Box"));
        assert!(!sets_rule_of(&edge, "Plate"));
        assert!(!sets_rule_of(&suppressed, "Plate"));
    }

    #[test]
    fn selected_body_comes_from_a_body_or_its_face() {
        assert_eq!(selected_body(&json!([{"type": "body", "name": "Bracket"}])), Some("Bracket"));
        let face = json!([{"type": "profile", "sketch": 1, "index": 0}, {"type": "face", "body": "Plate", "index": 2, "point": [0, 0, 0]}]);
        assert_eq!(selected_body(&face), Some("Plate"));
        assert_eq!(selected_body(&json!([])), None);
    }

    #[test]
    fn reads_bodies_and_event_values_in_both_shapes() {
        assert_eq!(body_name(&json!([{"type": "body", "name": "Plate"}])).as_deref(), Some("Plate"));
        assert_eq!(body_name(&json!("Plate")).as_deref(), Some("Plate"));
        assert_eq!(body_name(&json!([])), None);
        assert_eq!(event_text(&json!("Metals")), Some("Metals"));
        assert_eq!(event_text(&json!({"text": "Metals"})), Some("Metals"));
    }
}

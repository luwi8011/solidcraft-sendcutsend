//! SendCutSend plugin for SolidCraft: a docked panel listing SendCutSend's sheet materials, and
//! Apply to body / Use for new sheet metal, which set the material's sheet metal rule and its
//! physical material (density). Data: SendCutSend's specs and catalog, bundled at build time.

pub mod data;

#[cfg(target_arch = "wasm32")]
mod plugin {
    wit_bindgen::generate!({ path: "wit", world: "panel-plugin" });

    use crate::data::{self, DEFAULT_FILTER, FILTERS, Material};
    use craft::plugin::types::{Datum, FieldFailure, PluginError, Value as Cell};
    use craft::plugin::ui::{
        self, ButtonSpec, Column, Declarations, DockZone, Field, FieldKind, FormSpec, Layout, Node, PanelSpec, SelectionMode, TableSpec,
        UiEvent, Widget,
    };
    use craft::plugin::{commands, forms, user_storage};
    use serde_json::{Value, json};

    const PANEL: &str = "sendcutsend";

    struct Plugin;

    impl exports::craft::plugin::entry::Guest for Plugin {
        fn execute(entry: String, params: String) -> Result<String, PluginError> {
            let params: Value = serde_json::from_str(&params).map_err(|e| invalid("params", e))?;
            let data = data::load();
            let reply = match entry.as_str() {
                "panel" => {
                    ui::show_panel(PANEL, true)?;
                    let filter = saved_filter()?;
                    let rows = show(&data, &filter)?;
                    status(&format!("SendCutSend specs of {}: {rows} materials shown.", data.date()))?;
                    json!({"filter": filter, "rows": rows})
                }
                "refresh" => {
                    let filter = saved_filter()?;
                    json!({"filter": filter, "rows": show(&data, &filter)?})
                }
                // The Show choice changed: remember it for this user and list its materials.
                "filter" => {
                    let wanted = data::event_text(&params["value"])
                        .or_else(|| params["filter"].as_str())
                        .ok_or_else(|| invalid("filter", "which materials to show"))?;
                    let filter = FILTERS.iter().find(|f| f.eq_ignore_ascii_case(wanted)).ok_or_else(|| {
                        invalid("filter", format!("`{wanted}` is not one of {}", FILTERS.join(", ")))
                    })?;
                    user_storage::set("filter", &json!(filter).to_string())?;
                    json!({"filter": filter, "rows": show(&data, filter)?})
                }
                // Apply to body…: open Apply's form with the material picked in the table; the
                // form's body field starts with the viewport's selected body.
                "pick" => {
                    let m = picked(&data, &params)?;
                    forms::open("apply", &json!({"material": m.sku, "rule": true, "physical_material": true}).to_string())?;
                    json!({"material": m.sku})
                }
                "use" => {
                    let m = picked(&data, &params)?;
                    let rule = m.rule_params(true).ok_or_else(|| not_bent(m))?;
                    commands::run("sheet.manage_rules", &rule.to_string())?;
                    let name = rule["name"].as_str().unwrap_or_default().to_string();
                    status(&format!("{name} is the active rule: new sheet metal uses it."))?;
                    json!({"material": m.sku, "rule": name, "active": true})
                }
                "apply" => apply(&data, &params)?,
                _ => return Err(invalid("entry", format!("no entry `{entry}`"))),
            };
            Ok(reply.to_string())
        }
    }

    /// Give `body` the material's sheet metal rule (the features that make its sheet switch to it)
    /// and its physical material. A material SendCutSend doesn't bend gets the physical material only.
    fn apply(data: &data::Data, params: &Value) -> Result<Value, PluginError> {
        let sku = params["material"].as_str().ok_or_else(|| invalid("material", "pick a SendCutSend material"))?;
        let m = data.find(sku).ok_or_else(|| invalid("material", format!("no SendCutSend material `{sku}`")))?;
        let body = data::body_name(&params["body"]).ok_or_else(|| invalid("body", "pick the body to apply it to"))?;
        let with_rule = params["rule"].as_bool().unwrap_or(true);
        let with_physical = params["physical_material"].as_bool().unwrap_or(true);
        let mut notes = Vec::new();
        let mut reply = json!({"material": m.sku, "body": body, "rule": null, "features": [], "physical_material": null});

        if with_rule {
            match m.rule_params(true) {
                Some(rule) => {
                    let name = rule["name"].as_str().unwrap_or_default().to_string();
                    commands::run("sheet.manage_rules", &rule.to_string())?;
                    let features = rule_features(&body)?;
                    for feature in &features {
                        commands::run("timeline.edit", &json!({"feature": feature, "set": {"rule": name}}).to_string())?;
                    }
                    if features.is_empty() {
                        notes.push(format!("{body} isn't sheet metal yet; {name} is now the active rule, so Convert to Sheet Metal uses it."));
                    } else {
                        notes.push(format!("{body} now uses {name}."));
                    }
                    reply["rule"] = json!(name);
                    reply["features"] = json!(features);
                }
                None => notes.push(format!("SendCutSend doesn't bend {}, so no sheet metal rule was set.", m.label())),
            }
        }
        if with_physical {
            match m.density_g_cm3 {
                Some(density) => {
                    let name = ensure_material(&m.physical_name(), density)?;
                    commands::run("material.assign", &json!({"bodies": [body], "material": name}).to_string())?;
                    notes.push(format!("Physical material {name} ({density} g/cm³)."));
                    reply["physical_material"] = json!(name);
                }
                None => notes.push(format!("SendCutSend gives no density for {}; physical material unchanged.", m.label())),
            }
        }
        let note = notes.join(" ");
        status(&note)?;
        reply["note"] = json!(note);
        Ok(reply)
    }

    /// The names of the features that set `body`'s sheet metal rule, oldest first.
    fn rule_features(body: &str) -> Result<Vec<String>, PluginError> {
        let doc = run_json("document.inspect", json!({"timeline": "summary", "bodies": false}))?;
        let mut found = Vec::new();
        for feature in doc["timeline"].as_array().into_iter().flatten() {
            let id = &feature["id"];
            let inspect = run_json("timeline.inspect", json!({"feature": id}))?;
            if data::sets_rule_of(&inspect, body) {
                found.push(inspect["name"].as_str().map(str::to_string).unwrap_or_else(|| id.to_string()));
            }
        }
        Ok(found)
    }

    /// Make (or bring up to date) the design's physical material `name` at `density`.
    fn ensure_material(name: &str, density: f64) -> Result<String, PluginError> {
        let list = run_json("material.list", json!({}))?;
        let existing = list["materials"].as_array().into_iter().flatten().find(|m| m["name"].as_str() == Some(name));
        match existing {
            None => {
                run_json("material.create", json!({"name": name, "density_g_cm3": density}))?;
            }
            Some(m) if (m["density_g_cm3"].as_f64().unwrap_or(0.0) - density).abs() > 1e-9 => {
                run_json("material.edit", json!({"material": name, "density_g_cm3": density}))?;
            }
            Some(_) => {}
        }
        Ok(name.to_string())
    }

    fn run_json(command: &str, args: Value) -> Result<Value, PluginError> {
        let reply = commands::run(command, &args.to_string())?;
        serde_json::from_str(&reply).map_err(|e| invalid(command, e))
    }

    /// The material a toolbar button is about: the table's selected row, or `material` from a script.
    fn picked<'a>(data: &'a data::Data, params: &Value) -> Result<&'a Material, PluginError> {
        let sku = params["row"]
            .as_str()
            .or_else(|| params["material"].as_str())
            .ok_or_else(|| invalid("row", "select a material in the SendCutSend table first"))?;
        data.find(sku).ok_or_else(|| invalid("row", format!("no SendCutSend material `{sku}`")))
    }

    fn not_bent(m: &Material) -> PluginError {
        invalid("material", format!("SendCutSend doesn't bend {}; pick a bendable material", m.label()))
    }

    fn saved_filter() -> Result<String, PluginError> {
        let saved = user_storage::get("filter")?.and_then(|s| serde_json::from_str::<String>(&s).ok());
        Ok(saved.filter(|f| FILTERS.contains(&f.as_str())).unwrap_or_else(|| DEFAULT_FILTER.to_string()))
    }

    /// Fill the panel: the Show choice and one table row per material it lists. Returns the row count.
    fn show(data: &data::Data, filter: &str) -> Result<usize, PluginError> {
        let rows = data.filtered(filter);
        let mut cells = vec![Datum { path: "/filter/show".into(), value: Cell::Text(filter.into()) }];
        let number = |v: Option<f64>| v.map_or(Cell::None, Cell::Number);
        for (i, m) in rows.iter().enumerate() {
            let mut cell = |key: &str, value: Cell| cells.push(Datum { path: format!("/materials/{i}/{key}"), value });
            cell("sku", Cell::Text(m.sku.clone()));
            cell("name", Cell::Text(m.name.clone()));
            cell("thickness", number(m.thickness_mm()));
            cell("gauge", m.gauge.clone().map_or(Cell::None, Cell::Text));
            cell("k_factor", m.bend.as_ref().map_or(Cell::Text("not bent".into()), |b| Cell::Text(b.k_factor.clone())));
            cell("radius", number(m.radius_mm()));
            cell("density", number(m.density_g_cm3));
        }
        ui::clear_data(PANEL)?;
        ui::set_data(PANEL, &cells)?;
        Ok(rows.len())
    }

    fn status(message: &str) -> Result<(), PluginError> {
        ui::set_data(PANEL, &[Datum { path: "/status/message".into(), value: Cell::Text(message.into()) }])
    }

    impl exports::craft::plugin::ui_provider::Guest for Plugin {
        /// The same panel as `runtime.ui` in plugin.json.
        fn describe() -> Declarations {
            let button = |label: &str, entry: &str| ButtonSpec { label: label.into(), icon: None, entry: entry.into() };
            let column = |key: &str, label: &str, unit: Option<&str>| Column { key: key.into(), label: label.into(), unit: unit.map(Into::into) };
            let show = Field {
                key: "show".into(),
                label: "Show".into(),
                kind: FieldKind::Choice,
                choices: FILTERS.iter().map(|f| f.to_string()).collect(),
                on_change: Some("filter".into()),
            };
            let message = Field { key: "message".into(), label: "Last action".into(), kind: FieldKind::Text, choices: vec![], on_change: None };
            let table = TableSpec {
                bind: "/materials".into(),
                row_id: "sku".into(),
                columns: vec![
                    column("name", "Material", None),
                    column("thickness", "Thickness", Some("length")),
                    column("gauge", "Gauge", None),
                    column("k_factor", "K", None),
                    column("radius", "Bend radius", Some("length")),
                    column("density", "g/cm³", None),
                ],
                select: SelectionMode::Single,
                on_select: None,
                on_edit: Some("pick".into()),
            };
            let nodes = vec![
                Node { widget: Widget::Group(vec![1, 2, 3, 4]) },
                Node { widget: Widget::Form(FormSpec { bind: "/filter".into(), fields: vec![show] }) },
                Node {
                    widget: Widget::Toolbar(vec![
                        button("Apply to body…", "pick"),
                        button("Use for new sheet metal", "use"),
                        button("Refresh", "refresh"),
                    ]),
                },
                Node { widget: Widget::Table(table) },
                Node { widget: Widget::Form(FormSpec { bind: "/status".into(), fields: vec![message] }) },
            ];
            let panel = PanelSpec {
                id: PANEL.into(),
                title: "SendCutSend".into(),
                zones: vec![DockZone::Right, DockZone::Left],
                layout: Layout { root: 0, nodes },
            };
            Declarations { ui_version: 1, panels: vec![panel], workspaces: vec![] }
        }

        fn on_event(_event: UiEvent) -> Result<(), PluginError> {
            Ok(())
        }

        fn on_enter(_workspace: String) -> Result<(), PluginError> {
            Ok(())
        }

        fn on_exit(_workspace: String) -> Result<(), PluginError> {
            Ok(())
        }
    }

    fn invalid(field: &str, reason: impl ToString) -> PluginError {
        PluginError::InvalidInput(FieldFailure { field: field.into(), reason: reason.to_string() })
    }

    export!(Plugin);
}

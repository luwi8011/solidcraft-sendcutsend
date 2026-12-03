//! SendCutSend plugin for SolidCraft: a docked panel listing SendCutSend's sheet materials, and
//! Apply to body / Use for new sheet metal, which set the material's sheet metal rule and its
//! physical material (density). Data: SendCutSend's specs and catalog, bundled at build time.

pub mod check;
pub mod data;

#[cfg(target_arch = "wasm32")]
mod plugin {
    wit_bindgen::generate!({ path: "wit", world: "panel-plugin", ownership: Borrowing { duplicate_if_necessary: true } });

    use crate::check::{self, Outcome};
    use crate::data::{self, DEFAULT_FILTER, DEFAULT_SORT, FILTERS, Material, SORTS};
    use craft::plugin::types::{Datum, FieldFailure, PluginError, ValueParam as Cell};
    use craft::plugin::ui::{
        self, ButtonSpec, Column, Declarations, DesignKind, DockZone, Field, FieldKind, FormSpec, Layout, Node, PanelSpec, RibbonGroup,
        RibbonTab, SelectionMode, Tab, TableSpec, UiEvent, Widget, WorkspaceSpec,
    };
    use craft::plugin::{commands, forms, user_storage};
    use serde_json::{Value, json};

    const PANEL: &str = "sendcutsend";
    /// Above the material table. SolidCraft runs no plugin code when the panel appears in Design,
    /// so there it starts empty until a button runs.
    const EMPTY_HINT: &str = "Empty? Click Refresh.";

    struct Plugin;

    impl exports::craft::plugin::entry::Guest for Plugin {
        fn execute(entry: String, params: String) -> Result<String, PluginError> {
            let params: Value = serde_json::from_str(&params).map_err(|e| invalid("params", e))?;
            // Parsed only by the entries that need more than the panel's table (see data::Row).
            let data = std::cell::LazyCell::new(data::load);
            let reply = match entry.as_str() {
                "panel" => {
                    ui::show_panel(PANEL, true)?;
                    let (filter, sort) = (saved("filter", &FILTERS, DEFAULT_FILTER)?, saved("sort", &SORTS, DEFAULT_SORT)?);
                    let rows = show(filter, sort)?;
                    status(&format!("SendCutSend specs of {}: {rows} materials shown.", data::DATE))?;
                    json!({"filter": filter, "sort": sort, "rows": rows})
                }
                // Also the SendCutSend workspace's on-enter hook, which has 1,000,000 fuel.
                "refresh" => {
                    let (filter, sort) = (saved("filter", &FILTERS, DEFAULT_FILTER)?, saved("sort", &SORTS, DEFAULT_SORT)?);
                    json!({"filter": filter, "sort": sort, "rows": show(filter, sort)?})
                }
                // The Show or Sort choice changed: remember it for this user and list the materials.
                "filter" => {
                    let filter = choose(&params, "filter", &FILTERS)?;
                    let sort = saved("sort", &SORTS, DEFAULT_SORT)?;
                    json!({"filter": filter, "sort": sort, "rows": show(filter, sort)?})
                }
                "sort" => {
                    let sort = choose(&params, "sort", &SORTS)?;
                    let filter = saved("filter", &FILTERS, DEFAULT_FILTER)?;
                    json!({"filter": filter, "sort": sort, "rows": show(filter, sort)?})
                }
                // Apply to body…: open Apply's form with the material picked in the table and the
                // body selected in the viewport (a form a plugin opens starts with no picks).
                "pick" => {
                    let m = picked(&data, &params)?;
                    let mut values = json!({"kind": m.name, "material": m.sku, "rule": true, "physical_material": true});
                    with_selected_body(&mut values)?;
                    forms::open("apply", &values.to_string())?;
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
                // Check body… / Export for SendCutSend…: open the form on the body selected in the
                // viewport; Check also takes the table's material.
                "check-pick" => {
                    let row = params["row"].as_str().and_then(|sku| data::name_of(sku).map(|name| (sku, name)));
                    let mut values = match row {
                        Some((sku, name)) => json!({"kind": name, "material": sku}),
                        None => json!({"kind": "auto"}),
                    };
                    with_selected_body(&mut values)?;
                    forms::open("check", &values.to_string())?;
                    json!({"material": row.map_or("auto", |(sku, _)| sku)})
                }
                "export-pick" => {
                    let mut values = json!({});
                    with_selected_body(&mut values)?;
                    forms::open("export", &values.to_string())?;
                    json!({})
                }
                "check" => run_check(&data, &params)?,
                "export" => export(&data, &params)?,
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
            match ensure_material(m)? {
                Some(name) => {
                    commands::run("material.assign", &json!({"bodies": [body], "material": name}).to_string())?;
                    let density = m.density_g_cm3.unwrap_or_default();
                    notes.push(format!("Physical material {name}: {density} g/cm³, its look and SendCutSend's properties."));
                    reply["physical_material"] = json!(name);
                }
                None => notes.push(format!("SendCutSend gives no density for {}; physical material unchanged.", m.label())),
            }
        }
        let note = notes.join(" ");
        refill()?;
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

    /// Make the design's physical material for `m` (density, look, engineering card), or bring
    /// one already there up to date. None when SendCutSend gives no density.
    fn ensure_material(m: &Material) -> Result<Option<String>, PluginError> {
        let name = m.physical_name();
        let list = run_json("material.list", json!({}))?;
        let exists = list["materials"].as_array().into_iter().flatten().any(|x| x["name"].as_str() == Some(name.as_str()));
        let Some(params) = m.physical_params(exists) else { return Ok(None) };
        run_json(if exists { "material.edit" } else { "material.create" }, params)?;
        Ok(Some(name))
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

    /// Put the body selected in the viewport into a form's `body` field: a form a plugin opens
    /// starts with no picks, unlike one opened from the ribbon.
    fn with_selected_body(values: &mut Value) -> Result<(), PluginError> {
        let doc = run_json("document.inspect", json!({"bodies": false}))?;
        if let Some(body) = data::selected_body(&doc["selection"]) {
            values["body"] = json!([{"type": "body", "name": body}]);
        }
        Ok(())
    }

    /// List the materials again with the user's saved choices: in Design nothing else fills the
    /// table until a panel button is pressed.
    fn refill() -> Result<(), PluginError> {
        show(saved("filter", &FILTERS, DEFAULT_FILTER)?, saved("sort", &SORTS, DEFAULT_SORT)?).map(|_| ())
    }

    /// The user's saved choice `key` (one of `choices`), else `default`.
    fn saved(key: &str, choices: &[&'static str], default: &'static str) -> Result<&'static str, PluginError> {
        let saved = user_storage::get(key)?.and_then(|s| serde_json::from_str::<String>(&s).ok());
        Ok(saved.and_then(|s| choices.iter().copied().find(|c| *c == s)).unwrap_or(default))
    }

    /// A Show or Sort change: the panel event's value, or `key` from a script. Saved for this user.
    fn choose(params: &Value, key: &str, choices: &[&'static str]) -> Result<&'static str, PluginError> {
        let wanted = data::event_text(&params["value"]).or_else(|| params[key].as_str()).ok_or_else(|| invalid(key, "pick one"))?;
        let chosen = choices
            .iter()
            .copied()
            .find(|c| c.eq_ignore_ascii_case(wanted))
            .ok_or_else(|| invalid(key, format!("`{wanted}` is not one of {}", choices.join(", "))))?;
        user_storage::set(key, &json!(chosen).to_string())?;
        Ok(chosen)
    }

    /// Fill the panel: the Show and Sort choices and one table row per material listed. Returns the
    /// row count. The SendCutSend workspace's on-enter hook runs this with 1,000,000 fuel, and each
    /// allocation costs about 600, so the cells borrow the compiled-in rows and all their paths share
    /// one string.
    fn show(filter: &'static str, sort: &'static str) -> Result<usize, PluginError> {
        const KEYS: [&str; 3] = ["sku", "name", "thickness"];
        let rows: Vec<&data::Row> = data::rows(filter, sort).collect();
        let mut paths = String::with_capacity(rows.len() * KEYS.len() * 24);
        let mut ends = Vec::with_capacity(rows.len() * KEYS.len());
        for i in 0..rows.len() {
            let prefix = paths.len();
            data::push_row_path(&mut paths, i);
            let prefix = prefix..paths.len();
            for (k, key) in KEYS.iter().enumerate() {
                if k > 0 {
                    paths.extend_from_within(prefix.clone());
                }
                paths.push_str(key);
                ends.push(paths.len());
            }
        }
        let mut cells = Vec::with_capacity(2 + ends.len());
        cells.push(Datum { path: "/filter/show", value: Cell::Text(filter) });
        cells.push(Datum { path: "/filter/sort", value: Cell::Text(sort) });
        let (mut ends, mut start) = (ends.into_iter(), 0);
        for r in &rows {
            for (value, end) in [r.sku, r.name, r.thickness].into_iter().zip(ends.by_ref()) {
                cells.push(Datum { path: &paths[start..end], value: Cell::Text(value) });
                start = end;
            }
        }
        ui::clear_data(PANEL)?;
        ui::set_data(PANEL, &cells)?;
        Ok(rows.len())
    }

    fn status(message: &str) -> Result<(), PluginError> {
        ui::set_data(PANEL, &[Datum { path: "/status/message", value: Cell::Text(message) }])
    }

    fn flat_pattern(body: &str) -> Result<Value, PluginError> {
        run_json("sheet.flat_pattern", json!({"body": body}))
    }

    fn fail_count(rows: &[check::Row]) -> usize {
        rows.iter().filter(|r| r.result == Outcome::Fail).count()
    }

    fn run_check(data: &data::Data, params: &Value) -> Result<Value, PluginError> {
        let body = data::body_name(&params["body"]).ok_or_else(|| invalid("body", "pick the body to check"))?;
        let flat = flat_pattern(&body)?;
        let m = resolve_material(data, params, &body, &flat)?;
        let rows = check::check(m, &flat);
        refill()?;
        show_checks(&rows)?;
        let failed: Vec<&str> = rows.iter().filter(|r| r.result == Outcome::Fail).map(|r| r.check.as_str()).collect();
        let message = match failed.len() {
            0 => format!("{body} passes every check for {}. Details: Checks tab.", m.label()),
            n => format!("{body}: {n} check(s) fail for {}: {}. Details: Checks tab.", m.label(), failed.join(", ")),
        };
        status(&message)?;
        Ok(json!({"body": body, "material": m.sku, "passed": failed.is_empty(), "failed": failed, "checks": rows}))
    }

    /// The SendCutSend material to check against: the one asked for; else the one whose rule the
    /// body uses; else its physical material ("SCS <name>", from Apply) at the body's thickness.
    fn resolve_material<'a>(data: &'a data::Data, params: &Value, body: &str, flat: &Value) -> Result<&'a Material, PluginError> {
        if let Some(sku) = params["material"].as_str().filter(|s| !s.is_empty() && *s != "auto") {
            return data.find(sku).ok_or_else(|| invalid("material", format!("no SendCutSend material `{sku}`")));
        }
        let rule = flat["rule"].as_str().unwrap_or_default();
        if let Some(m) = data.materials.iter().find(|m| m.bend.as_ref().is_some_and(|b| b.rule == rule)) {
            return Ok(m);
        }
        let measure = run_json("inspect.measure", json!({"bodies": [body]}))?;
        let physical = measure["bodies"][0]["material"].as_str().unwrap_or_default();
        let thickness = flat["thickness"].as_f64().unwrap_or(0.0) / 25.4;
        let same = |m: &&Material| m.thickness.parse::<f64>().is_ok_and(|t| (t - thickness).abs() <= 0.0015);
        let found = physical.strip_prefix("SCS ").and_then(|name| data.materials.iter().filter(|m| m.name == name).find(same));
        found.ok_or_else(|| {
            let why = format!("{body}'s rule `{rule}` and material `{physical}` aren't SendCutSend's at this thickness; pick the material to check against");
            invalid("material", why)
        })
    }

    /// Write the file SendCutSend takes for `body` into the granted exports folder: a STEP of a
    /// bent part (they unfold it), a DXF in inches of a flat one. The check runs too.
    fn export(data: &data::Data, params: &Value) -> Result<Value, PluginError> {
        let body = data::body_name(&params["body"]).ok_or_else(|| invalid("body", "pick the body to export"))?;
        let flat = flat_pattern(&body)?;
        let bent = flat["bends"].as_array().is_some_and(|b| !b.is_empty());
        let stem: String = body.chars().map(|c| if c.is_ascii_alphanumeric() || "-_ ".contains(c) { c } else { '_' }).collect();
        let format = if bent { "step" } else { "dxf" };
        let file = format!("{stem}.{format}");
        let path = format!("grant:exports/{file}");
        let reply = if bent {
            run_json("file.export_step", json!({"path": path, "bodies": [body]}))?
        } else {
            run_json("sheet.export_dxf", json!({"body": body, "path": path, "units": "inches", "bend_lines": false, "markings": false}))?
        };
        let written = reply["path"].as_str().unwrap_or(&file).to_string();
        let checked = resolve_material(data, &json!({}), &body, &flat).ok().map(|m| (m, check::check(m, &flat)));
        refill()?;
        let summary = match &checked {
            Some((m, rows)) => {
                show_checks(rows)?;
                match fail_count(rows) {
                    0 => format!("passes every check for {} (Checks tab)", m.label()),
                    n => format!("{n} check(s) fail for {} (Checks tab)", m.label()),
                }
            }
            None => "not checked: its rule and material aren't SendCutSend's".to_string(),
        };
        status(&format!("Wrote {written}; {summary}."))?;
        let material = checked.as_ref().map(|(m, _)| m.sku.clone());
        let passed = checked.as_ref().map(|(_, rows)| check::passed(rows));
        Ok(json!({"body": body, "file": file, "path": written, "format": format, "material": material, "passed": passed}))
    }

    fn show_checks(rows: &[check::Row]) -> Result<(), PluginError> {
        let ids: Vec<String> = (0..rows.len()).map(|i| format!("c{i}")).collect();
        let (mut paths, mut values) = (Vec::new(), Vec::new());
        for (i, r) in rows.iter().enumerate() {
            let result = match r.result {
                Outcome::Pass => "pass",
                Outcome::Fail => "FAIL",
                Outcome::Info => "info",
            };
            for (key, value) in [("id", ids[i].as_str()), ("check", &r.check), ("result", result), ("value", &r.value), ("limit", &r.limit)] {
                paths.push(format!("/checks/{i}/{key}"));
                values.push(Cell::Text(value));
            }
        }
        // Blank the rows a longer earlier check left past this one's last.
        for i in rows.len()..rows.len() + 40 {
            for key in ["id", "check", "result", "value", "limit"] {
                paths.push(format!("/checks/{i}/{key}"));
                values.push(Cell::None);
            }
        }
        let cells: Vec<Datum> = paths.iter().zip(values).map(|(path, value)| Datum { path, value }).collect();
        ui::set_data(PANEL, &cells)
    }

    impl exports::craft::plugin::ui_provider::Guest for Plugin {
        /// The same panel as `runtime.ui` in plugin.json.
        fn describe() -> Declarations {
            let button = |label: &str, entry: &str| ButtonSpec { label: label.into(), icon: None, entry: entry.into() };
            let column = |key: &str, label: &str, unit: Option<&str>| Column { key: key.into(), label: label.into(), unit: unit.map(Into::into) };
            let choice = |key: &str, label: &str, choices: &[&str], on_change: &str| Field {
                key: key.into(),
                label: label.into(),
                kind: FieldKind::Choice,
                choices: choices.iter().map(|c| c.to_string()).collect(),
                on_change: Some(on_change.into()),
            };
            let filter = FormSpec { bind: "/filter".into(), fields: vec![choice("show", "Show", &FILTERS, "filter"), choice("sort", "Sort", &SORTS, "sort")] };
            let message = Field { key: "message".into(), label: "Last action".into(), kind: FieldKind::Text, choices: vec![], on_change: None };
            let table = TableSpec {
                bind: "/materials".into(),
                row_id: "sku".into(),
                columns: vec![column("name", "Material", None), column("thickness", "Thickness", None)],
                select: SelectionMode::Single,
                on_select: None,
                on_edit: Some("pick".into()),
            };
            let checks = TableSpec {
                bind: "/checks".into(),
                row_id: "id".into(),
                columns: vec![column("check", "Check", None), column("result", "Result", None), column("value", "Part", None), column("limit", "SendCutSend", None)],
                select: SelectionMode::None,
                on_select: None,
                on_edit: None,
            };
            // Kept narrow: the panel's card is as wide as its widest row, and on a small screen a
            // wide card runs past the window. The status line sits above the tables, because a
            // table takes the remaining height and anything below it can end up out of sight.
            let nodes = vec![
                Node { widget: Widget::Group(vec![1, 2, 3, 4, 5]) },
                Node { widget: Widget::Form(filter) },
                Node { widget: Widget::Toolbar(vec![button("Apply…", "pick"), button("Make default rule", "use")]) },
                Node { widget: Widget::Toolbar(vec![button("Check…", "check-pick"), button("Export…", "export-pick"), button("Refresh", "refresh")]) },
                Node { widget: Widget::Form(FormSpec { bind: "/status".into(), fields: vec![message] }) },
                Node {
                    widget: Widget::Tabs(vec![Tab { label: "Materials".into(), child: 6 }, Tab { label: "Checks".into(), child: 7 }]),
                },
                Node { widget: Widget::Group(vec![8, 9]) },
                Node { widget: Widget::Table(checks) },
                Node { widget: Widget::Text(EMPTY_HINT.into()) },
                Node { widget: Widget::Table(table) },
            ];
            let panel = PanelSpec {
                id: PANEL.into(),
                title: "SendCutSend".into(),
                zones: vec![DockZone::Right, DockZone::Left],
                layout: Layout { root: 0, nodes },
            };
            let group = |name: &str, entries: &[&str]| RibbonGroup { name: name.into(), entries: entries.iter().map(|e| e.to_string()).collect() };
            let workspace = WorkspaceSpec {
                id: PANEL.into(),
                name: "SendCutSend".into(),
                icon: "flange".into(),
                applies_to: vec![DesignKind::Part],
                ribbon: vec![RibbonTab { name: "SendCutSend".into(), groups: vec![group("Material", &["apply", "panel"]), group("Part", &["check", "export"])] }],
                panels: vec![(DockZone::Right, vec![PANEL.into()])],
                builtin_panels: vec!["browser".into()],
                on_enter: Some("refresh".into()),
                on_exit: None,
            };
            Declarations { ui_version: 1, panels: vec![panel], workspaces: vec![workspace] }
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

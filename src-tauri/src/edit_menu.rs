//! The Edit menu's Undo and Redo name the step they'd take ("Undo Change Category"). They replace the standard items
//! and send `menu-undo` / `menu-redo` to the app, which undoes typing when you're in a field and your last change
//! otherwise. They stay enabled: in a text field they're the field's own undo even when there's no change to undo.
//! While a text field has focus they say plain "Undo" and "Redo": ⌘Z undoes the typing there, not the app's last
//! change (the app reports focus with `set_typing`).
//! The View menu gets Hide Amounts (⇧⌘H): the menu sees that key before the page does, so it has to live here.

use slaybudget_core::undo::UndoState;
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem, MenuItemKind};
use tauri::{AppHandle, Emitter, Wry};

pub struct EditMenu {
    undo: MenuItem<Wry>,
    redo: MenuItem<Wry>,
    /// The app's next steps, and whether a text field has focus.
    shown: Mutex<(UndoState, bool)>,
}

impl EditMenu {
    pub fn install(app: &AppHandle) -> tauri::Result<EditMenu> {
        let menu = Menu::default(app)?;
        let undo = MenuItem::with_id(app, "undo", "Undo", true, Some("CmdOrCtrl+Z"))?;
        let redo = MenuItem::with_id(app, "redo", "Redo", true, Some("Shift+CmdOrCtrl+Z"))?;
        let hide = MenuItem::with_id(
            app,
            "hide_amounts",
            "Hide Amounts",
            true,
            Some("Shift+CmdOrCtrl+H"),
        )?;
        for item in menu.items()? {
            let MenuItemKind::Submenu(edit) = item else {
                continue;
            };
            if edit.text()? == "View" {
                edit.insert(&hide, 0)?;
                continue;
            }
            if edit.text()? != "Edit" {
                continue;
            }
            for entry in edit.items()? {
                if let MenuItemKind::Predefined(p) = &entry {
                    if matches!(p.text()?.as_str(), "Undo" | "Redo") {
                        edit.remove(&entry)?;
                    }
                }
            }
            edit.insert(&undo, 0)?;
            edit.insert(&redo, 1)?;
        }
        app.set_menu(menu)?;
        Ok(EditMenu {
            undo,
            redo,
            shown: Mutex::new((UndoState::default(), false)),
        })
    }

    /// Name the next steps ("Undo Change Category"), or plain "Undo" when there's none.
    pub fn show(&self, state: &UndoState) {
        let mut shown = self.shown.lock().unwrap_or_else(|p| p.into_inner());
        shown.0 = state.clone();
        self.render(&shown);
    }

    /// A text field gained or lost focus.
    pub fn set_typing(&self, typing: bool) {
        let mut shown = self.shown.lock().unwrap_or_else(|p| p.into_inner());
        shown.1 = typing;
        self.render(&shown);
    }

    fn render(&self, (state, typing): &(UndoState, bool)) {
        let (undo, redo) = labels(state, *typing);
        let _ = self.undo.set_text(undo);
        let _ = self.redo.set_text(redo);
    }
}

/// The Undo and Redo items' text: the app's next steps, or plain while typing in a field.
fn labels(state: &UndoState, typing: bool) -> (String, String) {
    if typing {
        return ("Undo".to_string(), "Redo".to_string());
    }
    (
        menu_text("Undo", state.undo.as_deref()),
        menu_text("Redo", state.redo.as_deref()),
    )
}

fn menu_text(verb: &str, label: Option<&str>) -> String {
    label.map_or_else(|| verb.to_string(), |l| format!("{verb} {l}"))
}

/// The event a menu item sends to the app.
fn event_for(id: &str) -> Option<&'static str> {
    match id {
        "undo" => Some("menu-undo"),
        "redo" => Some("menu-redo"),
        "hide_amounts" => Some("menu-hide-amounts"),
        _ => None,
    }
}

/// Menu clicks (and their shortcuts) go to the app.
pub fn on_menu_event(app: &AppHandle, id: &str) {
    if let Some(event) = event_for(id) {
        let _ = app.emit(event, ());
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn menu_items_send_their_events() {
        assert_eq!(super::event_for("undo"), Some("menu-undo"));
        assert_eq!(super::event_for("redo"), Some("menu-redo"));
        assert_eq!(super::event_for("hide_amounts"), Some("menu-hide-amounts"));
        assert_eq!(super::event_for("about"), None);
    }

    #[test]
    fn menu_text_names_the_step() {
        assert_eq!(
            super::menu_text("Undo", Some("Change Category")),
            "Undo Change Category"
        );
        assert_eq!(super::menu_text("Redo", None), "Redo");
    }

    #[test]
    fn in_a_text_field_the_menu_says_plain_undo_and_redo() {
        let state = slaybudget_core::undo::UndoState {
            undo: Some("Change Category".into()),
            redo: Some("Rename Category".into()),
        };
        // Outside a field: the app's last change.
        assert_eq!(
            super::labels(&state, false),
            (
                "Undo Change Category".to_string(),
                "Redo Rename Category".to_string()
            )
        );
        // Typing in a field: ⌘Z undoes the typing, so the menu doesn't name the app's step.
        assert_eq!(
            super::labels(&state, true),
            ("Undo".to_string(), "Redo".to_string())
        );
    }
}

#!/usr/bin/env python3
"""
IsrBox Jailed XDG Desktop Portal — FileChooser (Home-Only)
Implements org.freedesktop.portal.FileChooser on a private per-session D-Bus
so Firefox's Open / Import / Upload / Save dialogs ONLY ever show the user's
IsrBox Home directory (/data/users/<user>) and its Downloads folder.
"""
import datetime
import fnmatch
import mimetypes
import os
import signal
import sys
from urllib.parse import quote

import gi
gi.require_version("Gtk", "3.0")
from gi.repository import Gdk, Gio, GLib, Gtk

HOME_ROOT = os.path.realpath(os.environ.get("ISRBOX_HOME_ROOT") or os.path.expanduser("~"))
DOWNLOADS_DIR = os.path.realpath(
    os.environ.get("ISRBOX_DOWNLOADS_DIR") or os.path.join(HOME_ROOT, "Downloads")
)
LANG_CODE = (os.environ.get("LANG") or "en").split("_")[0].split(".")[0].lower()

STRINGS = {
    "fr": {
        "home": "Dossier personnel",
        "downloads": "Téléchargements",
        "up": "Parent",
        "search": "Filtrer...",
        "new_folder": "Nouveau dossier",
        "name": "Nom",
        "size": "Taille",
        "modified": "Modifié",
        "cancel": "Annuler",
        "open": "Ouvrir",
        "save": "Enregistrer",
        "select_dir": "Choisir ce dossier",
        "all_files": "Tous les fichiers (*)",
        "filename": "Nom du fichier :",
        "folder_prompt": "Nom du nouveau dossier :",
        "create": "Créer",
        "empty": "(Dossier vide)",
        "jail_note": "Espace personnel uniquement",
    },
    "es": {
        "home": "Carpeta personal",
        "downloads": "Descargas",
        "up": "Subir",
        "search": "Filtrar...",
        "new_folder": "Nueva carpeta",
        "name": "Nombre",
        "size": "Tamaño",
        "modified": "Modificado",
        "cancel": "Cancelar",
        "open": "Abrir",
        "save": "Guardar",
        "select_dir": "Seleccionar carpeta",
        "all_files": "Todos los archivos (*)",
        "filename": "Nombre del archivo:",
        "folder_prompt": "Nombre de la nueva carpeta:",
        "create": "Crear",
        "empty": "(Carpeta vacía)",
        "jail_note": "Solo espacio personal",
    },
    "en": {
        "home": "Home",
        "downloads": "Downloads",
        "up": "Up",
        "search": "Filter...",
        "new_folder": "New Folder",
        "name": "Name",
        "size": "Size",
        "modified": "Modified",
        "cancel": "Cancel",
        "open": "Open",
        "save": "Save",
        "select_dir": "Select Folder",
        "all_files": "All Files (*)",
        "filename": "File name:",
        "folder_prompt": "New folder name:",
        "create": "Create",
        "empty": "(Empty folder)",
        "jail_note": "Personal Home only",
    },
}


def tr(key):
    return STRINGS.get(LANG_CODE, STRINGS["en"]).get(key, STRINGS["en"].get(key, key))


def is_inside_home(path):
    try:
        real = os.path.realpath(path)
        return real == HOME_ROOT or real.startswith(HOME_ROOT + os.sep)
    except OSError:
        return False


def clamp_dir(path, default_dir=None):
    base = default_dir if (default_dir and is_inside_home(default_dir) and os.path.isdir(default_dir)) else HOME_ROOT
    if not path:
        return base
    try:
        real = os.path.realpath(path)
        if is_inside_home(real) and os.path.isdir(real):
            return real
    except OSError:
        pass
    return base


def path_to_uri(path):
    return "file://" + quote(os.path.realpath(path), safe="/")


def fmt_size(n):
    if n is None or n < 0:
        return ""
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if n < 1024 or unit == "TB":
            return f"{n:.1f} {unit}" if unit != "B" else f"{int(n)} B"
        n /= 1024.0
    return ""


def matches_filter(filename, rules):
    if not rules:
        return True
    lower = filename.lower()
    mime, _ = mimetypes.guess_type(filename)
    mime = (mime or "").lower()
    for ftype, pattern in rules:
        pat = str(pattern or "").strip()
        if not pat or pat == "*" or pat == "*/*":
            return True
        if ftype == 0:  # glob
            if fnmatch.fnmatch(lower, pat.lower()):
                return True
        elif ftype == 1:  # mime
            if mime and (mime == pat.lower() or fnmatch.fnmatch(mime, pat.lower())):
                return True
    return False


PORTAL_XML = """
<node>
  <interface name="org.freedesktop.portal.FileChooser">
    <method name="OpenFile">
      <arg type="s" name="parent_window" direction="in"/>
      <arg type="s" name="title" direction="in"/>
      <arg type="a{sv}" name="options" direction="in"/>
      <arg type="o" name="handle" direction="out"/>
    </method>
    <method name="SaveFile">
      <arg type="s" name="parent_window" direction="in"/>
      <arg type="s" name="title" direction="in"/>
      <arg type="a{sv}" name="options" direction="in"/>
      <arg type="o" name="handle" direction="out"/>
    </method>
    <method name="SaveFiles">
      <arg type="s" name="parent_window" direction="in"/>
      <arg type="s" name="title" direction="in"/>
      <arg type="a{sv}" name="options" direction="in"/>
      <arg type="o" name="handle" direction="out"/>
    </method>
    <property type="u" name="version" access="read"/>
  </interface>
</node>
"""

REQUEST_XML = """
<node>
  <interface name="org.freedesktop.portal.Request">
    <method name="Close"/>
    <signal name="Response">
      <arg type="u" name="response"/>
      <arg type="a{sv}" name="results"/>
    </signal>
  </interface>
</node>
"""


class JailedFileDialog(Gtk.Window):
    def __init__(self, mode, title, options, on_done):
        super().__init__(title=title or (tr("save") if mode == "save" else tr("open")))
        self.mode = mode  # "open", "save", "save_files"
        self.options = options or {}
        self.on_done = on_done
        self._finished = False

        self.multiple = bool(self.options.get("multiple", False)) and mode == "open"
        self.directory_only = bool(self.options.get("directory", False)) or mode == "save_files"
        self.accept_label = str(self.options.get("accept_label") or "").replace("_", "")
        if not self.accept_label:
            if self.directory_only:
                self.accept_label = tr("select_dir")
            elif mode == "save":
                self.accept_label = tr("save")
            else:
                self.accept_label = tr("open")

        # Parse requested filters: list of (label, [(type, pattern), ...])
        self.filters = []
        raw_filters = self.options.get("filters") or []
        for item in raw_filters:
            if isinstance(item, (list, tuple)) and len(item) == 2:
                lbl = str(item[0] or "").strip()
                rules = [(int(r[0]), str(r[1])) for r in (item[1] or []) if len(r) == 2]
                if lbl and rules:
                    self.filters.append((lbl, rules))
        has_all = any(any(p in ("*", "*/*") for _, p in rules) for _, rules in self.filters)
        if not has_all:
            self.filters.append((tr("all_files"), [(0, "*")]))
        self.active_filter_idx = 0

        # Starting directory strictly clamped inside HOME_ROOT
        default_start = DOWNLOADS_DIR if (mode in ("save", "save_files") and os.path.isdir(DOWNLOADS_DIR)) else HOME_ROOT
        req_folder = ""
        cf = self.options.get("current_folder")
        if isinstance(cf, (bytes, bytearray)):
            req_folder = bytes(cf).rstrip(b"\x00").decode("utf-8", errors="ignore")
        elif isinstance(cf, list):
            req_folder = bytes(x for x in cf if isinstance(x, int) and x != 0).decode("utf-8", errors="ignore")
        elif isinstance(cf, str):
            req_folder = cf
        self.current_dir = clamp_dir(req_folder, default_start)

        self.set_default_size(780, 500)
        self.set_position(Gtk.WindowPosition.CENTER)
        self.set_keep_above(True)
        self.set_type_hint(Gdk.WindowTypeHint.DIALOG)
        self.connect("delete-event", self._on_delete)
        self.connect("key-press-event", self._on_key_press)

        self._build_ui()
        self._load_dir(self.current_dir)
        self.show_all()
        self.present()

    def _build_ui(self):
        root = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0)
        self.add(root)

        # Top toolbar: Up, Breadcrumb, Search, New Folder
        top = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=6)
        top.set_border_width(8)
        root.pack_start(top, False, False, 0)

        self.btn_up = Gtk.Button(label="⬆ " + tr("up"))
        self.btn_up.connect("clicked", lambda *_: self._go_up())
        top.pack_start(self.btn_up, False, False, 0)

        self.crumb_box = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=3)
        crumb_scroll = Gtk.ScrolledWindow()
        crumb_scroll.set_policy(Gtk.PolicyType.AUTOMATIC, Gtk.PolicyType.NEVER)
        crumb_scroll.add(self.crumb_box)
        top.pack_start(crumb_scroll, True, True, 0)

        self.search_entry = Gtk.SearchEntry()
        self.search_entry.set_placeholder_text(tr("search"))
        self.search_entry.set_width_chars(16)
        self.search_entry.connect("search-changed", lambda *_: self._populate_list())
        top.pack_start(self.search_entry, False, False, 0)

        if self.mode in ("save", "save_files") or self.directory_only:
            btn_nf = Gtk.Button(label="📁+ " + tr("new_folder"))
            btn_nf.connect("clicked", lambda *_: self._create_folder())
            top.pack_start(btn_nf, False, False, 0)

        root.pack_start(Gtk.Separator(orientation=Gtk.Orientation.HORIZONTAL), False, False, 0)

        # Main split: Left shortcuts (Home + Downloads ONLY) | Right file table
        mid = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=0)
        root.pack_start(mid, True, True, 0)

        side = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
        side.set_border_width(8)
        side.set_size_request(175, -1)
        mid.pack_start(side, False, False, 0)

        btn_home = Gtk.Button(label="🏠  " + tr("home"))
        btn_home.set_halign(Gtk.Align.FILL)
        btn_home.get_child().set_halign(Gtk.Align.START)
        btn_home.connect("clicked", lambda *_: self._load_dir(HOME_ROOT))
        side.pack_start(btn_home, False, False, 0)

        btn_dl = Gtk.Button(label="⬇️  " + tr("downloads"))
        btn_dl.set_halign(Gtk.Align.FILL)
        btn_dl.get_child().set_halign(Gtk.Align.START)
        btn_dl.connect("clicked", lambda *_: self._open_downloads())
        side.pack_start(btn_dl, False, False, 0)

        spacer = Gtk.Box()
        side.pack_start(spacer, True, True, 0)

        note = Gtk.Label(label="🔒 " + tr("jail_note"))
        note.set_line_wrap(True)
        note.set_xalign(0.0)
        note.get_style_context().add_class("dim-label")
        side.pack_end(note, False, False, 2)

        mid.pack_start(Gtk.Separator(orientation=Gtk.Orientation.VERTICAL), False, False, 0)

        # File list (is_dir, icon_name, display_name, size_str, mtime_str, full_path)
        self.store = Gtk.ListStore(bool, str, str, str, str, str)
        self.tree = Gtk.TreeView(model=self.store)
        self.tree.set_headers_visible(True)
        self.tree.set_enable_search(False)
        sel = self.tree.get_selection()
        sel.set_mode(Gtk.SelectionMode.MULTIPLE if self.multiple else Gtk.SelectionMode.SINGLE)
        sel.connect("changed", self._on_selection_changed)
        self.tree.connect("row-activated", self._on_row_activated)

        col_name = Gtk.TreeViewColumn(tr("name"))
        col_name.set_expand(True)
        col_name.set_resizable(True)
        r_ico = Gtk.CellRendererText()
        r_txt = Gtk.CellRendererText()
        col_name.pack_start(r_ico, False)
        col_name.pack_start(r_txt, True)
        col_name.add_attribute(r_ico, "text", 1)
        col_name.add_attribute(r_txt, "text", 2)
        self.tree.append_column(col_name)

        col_size = Gtk.TreeViewColumn(tr("size"), Gtk.CellRendererText(), text=3)
        col_size.set_min_width(85)
        self.tree.append_column(col_size)

        col_mod = Gtk.TreeViewColumn(tr("modified"), Gtk.CellRendererText(), text=4)
        col_mod.set_min_width(130)
        self.tree.append_column(col_mod)

        scroll = Gtk.ScrolledWindow()
        scroll.set_policy(Gtk.PolicyType.AUTOMATIC, Gtk.PolicyType.AUTOMATIC)
        scroll.add(self.tree)
        mid.pack_start(scroll, True, True, 0)

        root.pack_start(Gtk.Separator(orientation=Gtk.Orientation.HORIZONTAL), False, False, 0)

        # Save filename row (Save mode only)
        self.name_entry = None
        if self.mode == "save":
            srow = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
            srow.set_border_width(8)
            srow.pack_start(Gtk.Label(label=tr("filename")), False, False, 0)
            self.name_entry = Gtk.Entry()
            init_name = str(self.options.get("current_name") or "").strip()
            init_name = os.path.basename(init_name) if init_name else "download"
            self.name_entry.set_text(init_name)
            self.name_entry.connect("activate", lambda *_: self._confirm())
            srow.pack_start(self.name_entry, True, True, 0)
            root.pack_start(srow, False, False, 0)

        # Bottom action bar: Filter combo + Cancel + Open/Save
        bot = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        bot.set_border_width(8)
        root.pack_start(bot, False, False, 0)

        if not self.directory_only and self.filters:
            self.filter_combo = Gtk.ComboBoxText()
            for lbl, _ in self.filters:
                self.filter_combo.append_text(lbl)
            self.filter_combo.set_active(0)
            self.filter_combo.connect("changed", self._on_filter_changed)
            bot.pack_start(self.filter_combo, False, False, 0)
        else:
            self.filter_combo = None

        bot.pack_start(Gtk.Box(), True, True, 0)

        btn_cancel = Gtk.Button(label=tr("cancel"))
        btn_cancel.connect("clicked", lambda *_: self._finish(1, []))
        bot.pack_start(btn_cancel, False, False, 0)

        self.btn_ok = Gtk.Button(label=self.accept_label)
        self.btn_ok.get_style_context().add_class("suggested-action")
        self.btn_ok.connect("clicked", lambda *_: self._confirm())
        bot.pack_start(self.btn_ok, False, False, 0)

    def _open_downloads(self):
        try:
            os.makedirs(DOWNLOADS_DIR, exist_ok=True)
        except OSError:
            pass
        self._load_dir(DOWNLOADS_DIR)

    def _go_up(self):
        if self.current_dir == HOME_ROOT:
            return
        parent = os.path.dirname(self.current_dir)
        self._load_dir(clamp_dir(parent, HOME_ROOT))

    def _rebuild_breadcrumbs(self):
        for child in self.crumb_box.get_children():
            self.crumb_box.remove(child)
        rel = os.path.relpath(self.current_dir, HOME_ROOT)
        parts = [] if rel == "." else rel.split(os.sep)

        b0 = Gtk.Button(label="🏠 " + tr("home"))
        b0.set_relief(Gtk.ReliefStyle.NONE)
        b0.connect("clicked", lambda *_: self._load_dir(HOME_ROOT))
        self.crumb_box.pack_start(b0, False, False, 0)

        acc = HOME_ROOT
        for part in parts:
            acc = os.path.join(acc, part)
            target = acc
            sep = Gtk.Label(label="›")
            self.crumb_box.pack_start(sep, False, False, 0)
            bp = Gtk.Button(label=part)
            bp.set_relief(Gtk.ReliefStyle.NONE)
            bp.connect("clicked", lambda _w, t=target: self._load_dir(t))
            self.crumb_box.pack_start(bp, False, False, 0)
        self.crumb_box.show_all()

    def _load_dir(self, path):
        self.current_dir = clamp_dir(path, HOME_ROOT)
        self.btn_up.set_sensitive(self.current_dir != HOME_ROOT)
        self._rebuild_breadcrumbs()
        self._populate_list()

    def _populate_list(self):
        self.store.clear()
        q = (self.search_entry.get_text() or "").strip().lower()
        rules = self.filters[self.active_filter_idx][1] if (self.filters and not self.directory_only) else None

        dirs = []
        files = []
        try:
            with os.scandir(self.current_dir) as it:
                for de in it:
                    name = de.name
                    if name.startswith(".") or name in ("aquota.user", "aquota.group", "lost+found"):
                        continue
                    full = os.path.join(self.current_dir, name)
                    if not is_inside_home(full):
                        continue
                    if q and q not in name.lower():
                        continue
                    try:
                        st = de.stat(follow_symlinks=True)
                        is_d = de.is_dir(follow_symlinks=True)
                    except OSError:
                        continue
                    mtime = datetime.datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M")
                    if is_d:
                        dirs.append((name, mtime, full))
                    elif not self.directory_only and matches_filter(name, rules):
                        files.append((name, fmt_size(st.st_size), mtime, full))
        except OSError:
            pass

        dirs.sort(key=lambda x: x[0].lower())
        files.sort(key=lambda x: x[0].lower())
        for name, mtime, full in dirs:
            ico = "⬇️ " if os.path.realpath(full) == DOWNLOADS_DIR else "📁 "
            self.store.append([True, ico, name, "", mtime, full])
        for name, sz, mtime, full in files:
            self.store.append([False, "📄 ", name, sz, mtime, full])

    def _on_filter_changed(self, combo):
        idx = combo.get_active()
        if 0 <= idx < len(self.filters):
            self.active_filter_idx = idx
            self._populate_list()

    def _on_selection_changed(self, sel):
        if self.mode == "save" and self.name_entry is not None:
            model, paths = sel.get_selected_rows()
            if paths:
                it = model.get_iter(paths[0])
                if not model.get_value(it, 0):
                    self.name_entry.set_text(model.get_value(it, 2))

    def _on_row_activated(self, _tree, path, _col):
        it = self.store.get_iter(path)
        is_dir = self.store.get_value(it, 0)
        full = self.store.get_value(it, 5)
        if is_dir:
            self._load_dir(full)
        else:
            if self.mode == "save" and self.name_entry is not None:
                self.name_entry.set_text(os.path.basename(full))
            self._confirm()

    def _create_folder(self):
        dlg = Gtk.Dialog(title=tr("new_folder"), transient_for=self, flags=Gtk.DialogFlags.MODAL)
        dlg.add_button(tr("cancel"), Gtk.ResponseType.CANCEL)
        dlg.add_button(tr("create"), Gtk.ResponseType.OK)
        box = dlg.get_content_area()
        box.set_border_width(10)
        box.set_spacing(6)
        box.add(Gtk.Label(label=tr("folder_prompt")))
        entry = Gtk.Entry()
        entry.connect("activate", lambda *_: dlg.response(Gtk.ResponseType.OK))
        box.add(entry)
        dlg.show_all()
        resp = dlg.run()
        raw = (entry.get_text() or "").strip()
        dlg.destroy()
        if resp == Gtk.ResponseType.OK and raw:
            clean = os.path.basename(raw.replace("/", "_").replace("\\", "_")).strip(".")
            if clean:
                target = os.path.join(self.current_dir, clean)
                if is_inside_home(target):
                    try:
                        os.makedirs(target, exist_ok=True)
                        self._load_dir(target)
                    except OSError:
                        pass

    def _confirm(self):
        if self.mode == "save":
            raw = (self.name_entry.get_text() if self.name_entry else "").strip()
            clean = os.path.basename(raw.replace("/", "_").replace("\\", "_")).lstrip(".")
            if not clean:
                return
            target = os.path.join(self.current_dir, clean)
            if not is_inside_home(os.path.dirname(target)):
                return
            self._finish(0, [path_to_uri(target)])
            return

        model, paths = self.tree.get_selection().get_selected_rows()
        if self.directory_only:
            if paths:
                it = model.get_iter(paths[0])
                if model.get_value(it, 0):
                    self._finish(0, [path_to_uri(model.get_value(it, 5))])
                    return
            self._finish(0, [path_to_uri(self.current_dir)])
            return

        uris = []
        for p in paths:
            it = model.get_iter(p)
            is_dir = model.get_value(it, 0)
            full = model.get_value(it, 5)
            if is_dir:
                if len(paths) == 1:
                    self._load_dir(full)
                    return
                continue
            if is_inside_home(full):
                uris.append(path_to_uri(full))
        if uris:
            self._finish(0, uris)

    def _on_key_press(self, _w, ev):
        if ev.keyval == Gdk.KEY_Escape:
            self._finish(1, [])
            return True
        return False

    def _on_delete(self, *_args):
        self._finish(1, [])
        return True

    def force_close(self):
        self._finish(2, [])

    def _finish(self, code, uris):
        if self._finished:
            return
        self._finished = True
        self.destroy()
        self.on_done(code, uris)


class PortalService:
    def __init__(self):
        self.portal_info = Gio.DBusNodeInfo.new_for_xml(PORTAL_XML)
        self.req_info = Gio.DBusNodeInfo.new_for_xml(REQUEST_XML)
        self.conn = None
        self.req_seq = 0
        self.active_reqs = {}

    def on_bus_acquired(self, conn, _name):
        self.conn = conn
        conn.register_object(
            "/org/freedesktop/portal/desktop",
            self.portal_info.interfaces[0],
            self._handle_portal_call,
            self._handle_portal_get_prop,
            None,
        )

    def on_name_acquired(self, _conn, _name):
        ready_file = os.environ.get("ISRBOX_PORTAL_READY_FILE")
        if ready_file:
            try:
                with open(ready_file, "w", encoding="utf-8") as rf:
                    rf.write("1\n")
            except OSError:
                pass
        try:
            sys.stdout.write("PORTAL_READY\n")
            sys.stdout.flush()
        except Exception:
            pass

    def _handle_portal_get_prop(self, _conn, _sender, _path, _iface, prop_name):
        if prop_name == "version":
            return GLib.Variant("u", 3)
        return None

    def _make_req_path(self, sender, options):
        self.req_seq += 1
        token = str(options.get("handle_token") or f"isrbox_{self.req_seq}")
        token = "".join(c if (c.isalnum() or c == "_") else "_" for c in token)
        clean_sender = sender.lstrip(":").replace(".", "_")
        return f"/org/freedesktop/portal/desktop/request/{clean_sender}/{token}"

    def _handle_portal_call(self, conn, sender, _path, _iface, method, params, invocation):
        if method not in ("OpenFile", "SaveFile", "SaveFiles"):
            invocation.return_dbus_error("org.freedesktop.DBus.Error.UnknownMethod", method)
            return

        _parent_win, title, raw_opts = params.unpack()
        options = raw_opts if isinstance(raw_opts, dict) else {}
        req_path = self._make_req_path(sender, options)
        mode = "open" if method == "OpenFile" else ("save" if method == "SaveFile" else "save_files")

        reg_id = [0]
        dlg_ref = [None]

        def on_req_call(_c, _s, _p, _i, m, _pr, inv):
            if m == "Close":
                if dlg_ref[0] is not None:
                    dlg_ref[0].force_close()
                inv.return_value(None)

        reg_id[0] = conn.register_object(req_path, self.req_info.interfaces[0], on_req_call, None, None)

        def on_done(code, uris):
            res_dict = {"uris": GLib.Variant("as", uris)} if (code == 0 and uris) else {}
            try:
                conn.emit_signal(
                    sender,
                    req_path,
                    "org.freedesktop.portal.Request",
                    "Response",
                    GLib.Variant("(ua{sv})", (int(code), res_dict)),
                )
            except Exception:
                pass
            if reg_id[0]:
                try:
                    conn.unregister_object(reg_id[0])
                except Exception:
                    pass
                reg_id[0] = 0
            self.active_reqs.pop(req_path, None)

        def open_dialog():
            dlg_ref[0] = JailedFileDialog(mode, title, options, on_done)
            return False

        self.active_reqs[req_path] = dlg_ref
        invocation.return_value(GLib.Variant("(o)", (req_path,)))
        GLib.idle_add(open_dialog)


def main():
    os.makedirs(HOME_ROOT, exist_ok=True)
    os.makedirs(DOWNLOADS_DIR, exist_ok=True)
    svc = PortalService()
    Gio.bus_own_name(
        Gio.BusType.SESSION,
        "org.freedesktop.portal.Desktop",
        Gio.BusNameOwnerFlags.REPLACE | Gio.BusNameOwnerFlags.ALLOW_REPLACEMENT,
        svc.on_bus_acquired,
        svc.on_name_acquired,
        None,
    )
    signal.signal(signal.SIGTERM, lambda *_: Gtk.main_quit())
    signal.signal(signal.SIGINT, lambda *_: Gtk.main_quit())
    Gtk.main()


if __name__ == "__main__":
    main()

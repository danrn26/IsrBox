#!/usr/bin/env python3
import os, sys, json, pwd, grp, signal, time, threading, importlib.util, socketserver
from collections import OrderedDict

SOCK_PATH = "/run/samba-manager.sock"
BIN_SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "samba-manager-db.py")
MAX_REQ_BYTES = 64 * 1024 * 1024

spec = importlib.util.spec_from_file_location("samba_manager_db", BIN_SCRIPT)
db_mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(db_mod)

# Commands that mutate shared system configuration (smb.conf, iptables, wg0.conf, backups, users/groups)
MUTATING_CMDS = {
    "--api-fw-add", "--api-fw-edit", "--api-fw-del",
    "--api-fw-policy", "--api-fw-move", "--api-fw-defaults", "--api-fw-zero",
    "--api-wg-regen", "--api-wg-toggle", "--api-wg-internet", "--api-wg-settings",
    "--api-add-user", "--api-passwd", "--api-user-quota", "--api-del-user",
    "--api-add-group", "--api-group-member", "--api-group-quota", "--api-del-group",
    "--api-backup-manual", "--api-restore", "--api-del-backup",
    "--api-backup-lock", "--api-backup-note", "--api-backup-verify", "--api-backup-import",
    "--api-backup-offsite-set", "--api-backup-offsite-run",
    "--api-set-retention", "--api-set-schedule", "--api-set-data-dir",
    "--api-set-backup-dir", "--api-set-admins", "--api-do-update",
    "--api-firefox-install", "--api-firefox-start", "--api-firefox-stop",
    "--api-firefox-set-limits", "--api-firefox-kill", "--api-firefox-kill-all",
    "--api-firefox-toggle-user", "--api-firefox-user-quota", "--api-firefox-reset-usage",
    "--api-pdf-install", "--api-archive-install",
    "--api-sec-set-settings", "--api-sec-apply-hardening", "--api-sec-letsencrypt",
    "--api-sec-f2b-unban", "--api-sec-2fa-admin-reset",
    "--api-sec-2fa-verify", "--api-sec-2fa-confirm", "--api-sec-2fa-disable", "--api-sec-2fa-regen-codes",
    "--api-sec-switch-mode", "--api-sec-set-mode-meta", "--api-module-install",
    "--api-net-apply", "--api-net-local-ca-issue",
    "--api-qc-hub-setup", "--api-qc-hub-add", "--api-qc-hub-toggle", "--api-qc-hub-del", "--api-qc-hub-ssl",
    "--api-qc-client-activate", "--api-qc-client-deactivate",
    "--api-webdav-set",
    "--api-office-install", "--api-office-set", "--api-office-create",
    "--api-store-admin-save", "--api-store-admin-bulk", "--api-store-user-toggle",
    "--api-ai-admin-install", "--api-ai-admin-start", "--api-ai-admin-stop", "--api-ai-admin-save", "--api-ai-admin-delete-model",
    "--api-ai-task-save", "--api-ai-task-toggle", "--api-ai-task-del", "--api-ai-run-del",
    "--api-perf-apply",
    "--api-chat-admin-save", "--api-chat-admin-pair-gen", "--api-chat-admin-pair-accept",
    "--api-chat-admin-peer-toggle", "--api-chat-admin-peer-del",
}

MAIL_MUTATING_CMDS = {
    "--api-mail-read", "--api-mail-action", "--api-mail-folder-action",
    "--api-mail-send", "--api-mail-draft", "--api-mail-draft-save", "--api-mail-draft-del",
    "--api-mail-cache-sync", "--api-mail-cache-purge", "--api-mail-cache-config",
    "--api-mail-account-save", "--api-mail-account-add", "--api-mail-account-del",
    "--api-mail-snooze-set", "--api-mail-snooze-clear", "--api-mail-snooze-del",
    "--api-mail-rule-save", "--api-mail-rule-del",
    "--api-mail-label-save", "--api-mail-label-del",
    "--api-mail-sig-save", "--api-mail-sig-del",
}

CAL_MUTATING_CMDS = {
    "--api-mail-event-save", "--api-mail-event-move", "--api-mail-event-del", "--api-mail-event-invite",
    "--api-mail-task-save", "--api-mail-task-toggle", "--api-mail-task-del",
    "--api-mail-caldav-save", "--api-mail-caldav-del", "--api-mail-caldav-sync",
}

CHAT_MUTATING_CMDS = {
    "--api-chat-send", "--api-chat-messages", "--api-chat-del-msg", "--api-chat-mute",
    "--api-chat-leave", "--api-chat-fed-inbound", "--api-chat-create-dm", "--api-chat-create-group",
}

NOTES_MUTATING_CMDS = {
    "--api-notes-nb-save", "--api-notes-nb-del", "--api-notes-save", "--api-notes-check-toggle",
    "--api-notes-sticky-pos", "--api-notes-action", "--api-notes-share",
    "--api-notes-att-add", "--api-notes-att-del",
}

PRO_MUTATING_CMDS = {
    "--api-pro-license-save", "--api-pro-license-clear",
    "--api-pro-pack-install", "--api-pro-pack-remove",
    "--api-pro-update-cfg", "--api-pro-update-online", "--api-pro-autoupdate-run", "--api-pro-exec",
}

# Read-only high-frequency commands eligible for short-TTL RAM caching:
# command -> (ttl_seconds, tags_builder)
CACHEABLE_CMDS = {
    "--api-status": (4.0, lambda a: ("status", "global")),
    "--api-monitoring": (2.5, lambda a: ("monitoring", "global")),
    "--api-mail-unread-summary": (15.0, lambda a: ("mail", f"mail:{a[1]}" if len(a) > 1 else "mail")),
    "--api-mail-calendar-reminders": (20.0, lambda a: ("calendar", f"cal:{a[1]}" if len(a) > 1 else "calendar")),
    "--api-chat-unread": (10.0, lambda a: ("chat", f"chat:{a[1]}" if len(a) > 1 else "chat")),
    "--api-notes-stickies": (15.0, lambda a: ("notes", f"notes:{a[1]}" if len(a) > 1 else "notes")),
    "--api-notes-reminders": (25.0, lambda a: ("notes", f"notes:{a[1]}" if len(a) > 1 else "notes")),
    "--api-user-prefs-get": (60.0, lambda a: ("prefs", f"prefs:{a[1]}" if len(a) > 1 else "prefs")),
    "--api-store-user-get": (30.0, lambda a: ("store", f"store:{a[1]}" if len(a) > 1 else "store")),
    "--api-store-admin-get": (30.0, lambda a: ("store", "global")),
    "--api-perf-status": (10.0, lambda a: ("perf", "global")),
    "--api-pro-status": (30.0, lambda a: ("pro", "global")),
}


class ResponseTTLCache:
    """Thread-safe bounded LRU+TTL response cache with tag-based invalidation."""

    def __init__(self, max_entries=512):
        self.max_entries = int(max_entries)
        self._lock = threading.Lock()
        self._store = OrderedDict()  # key -> (expires_monotonic, tags_frozenset, rc, out)
        self._hits = 0
        self._misses = 0
        self._evictions = 0
        self._invalidations = 0
        self._started_at = time.time()

    def get(self, key):
        now = time.monotonic()
        with self._lock:
            item = self._store.get(key)
            if item is None:
                self._misses += 1
                return None
            exp, tags, rc, out = item
            if now >= exp:
                self._store.pop(key, None)
                self._misses += 1
                return None
            self._store.move_to_end(key)
            self._hits += 1
            return rc, out

    def set(self, key, ttl, tags, rc, out):
        if ttl <= 0:
            return
        exp = time.monotonic() + float(ttl)
        tag_set = frozenset(tags or ())
        with self._lock:
            if key in self._store:
                self._store.move_to_end(key)
            self._store[key] = (exp, tag_set, rc, out)
            while len(self._store) > self.max_entries:
                self._store.popitem(last=False)
                self._evictions += 1

    def invalidate_tags(self, tags):
        if not tags:
            return 0
        target = set(tags)
        removed = 0
        with self._lock:
            dead = [k for k, v in self._store.items() if v[1].intersection(target)]
            for k in dead:
                self._store.pop(k, None)
                removed += 1
            self._invalidations += removed
        return removed

    def clear(self):
        with self._lock:
            n = len(self._store)
            self._store.clear()
            self._invalidations += n
            return n

    def stats(self):
        now = time.monotonic()
        with self._lock:
            # Purge expired entries on stats inspection for accurate count
            expired = [k for k, v in self._store.items() if now >= v[0]]
            for k in expired:
                self._store.pop(k, None)
            total = self._hits + self._misses
            hit_pct = round((self._hits / float(total)) * 100.0, 1) if total > 0 else 0.0
            return {
                "entries": len(self._store),
                "max_entries": self.max_entries,
                "hits": self._hits,
                "misses": self._misses,
                "hit_rate_pct": hit_pct,
                "evictions": self._evictions,
                "invalidations": self._invalidations,
                "uptime_sec": int(max(0, time.time() - self._started_at)),
            }


RESP_CACHE = ResponseTTLCache(max_entries=512)
MUTATE_LOCK = threading.Lock()
CONCURRENCY_SEM = threading.Semaphore(64)


def _invalidate_for_command(cmd, str_args):
    if cmd == "--api-perf-apply":
        RESP_CACHE.clear()
        if hasattr(db_mod, "invalidate_settings_cache"):
            db_mod.invalidate_settings_cache()
        return
    if cmd in MUTATING_CMDS:
        RESP_CACHE.invalidate_tags(("global", "status", "monitoring", "store", "perf"))
        if hasattr(db_mod, "invalidate_settings_cache"):
            db_mod.invalidate_settings_cache()
    if cmd == "--api-user-prefs-set":
        u = str_args[1] if len(str_args) > 1 else ""
        RESP_CACHE.invalidate_tags((f"prefs:{u}",) if u else ("prefs",))
    elif cmd in MAIL_MUTATING_CMDS:
        u = str_args[1] if len(str_args) > 1 else ""
        tags = [f"mail:{u}" if u else "mail"]
        if cmd in ("--api-mail-cache-purge", "--api-mail-cache-sync"):
            tags.extend(("status", "monitoring"))
        RESP_CACHE.invalidate_tags(tags)
    elif cmd in CAL_MUTATING_CMDS:
        u = str_args[1] if len(str_args) > 1 else ""
        RESP_CACHE.invalidate_tags((f"cal:{u}",) if u else ("calendar",))
    elif cmd in ("--api-backup-start", "--api-backup-progress"):
        RESP_CACHE.invalidate_tags(("status",))
    elif cmd in CHAT_MUTATING_CMDS:
        RESP_CACHE.invalidate_tags(("chat",))
    elif cmd in NOTES_MUTATING_CMDS:
        RESP_CACHE.invalidate_tags(("notes",))
    elif cmd in PRO_MUTATING_CMDS:
        RESP_CACHE.invalidate_tags(("pro", "status"))


def _get_live_perf_bundle():
    pool_stats = db_mod.get_db_pool_stats() if hasattr(db_mod, "get_db_pool_stats") else {"enabled": False}
    return {
        "daemon_cache": RESP_CACHE.stats(),
        "db_pool": pool_stats,
    }


def _enrich_monitoring_payload(out_json):
    try:
        dec = json.loads(out_json)
        if isinstance(dec, dict) and isinstance(dec.get("monitoring"), dict):
            perf = dec["monitoring"].get("perf")
            if not isinstance(perf, dict):
                perf = {}
            perf.update(_get_live_perf_bundle())
            dec["monitoring"]["perf"] = perf
            return json.dumps(dec)
    except Exception:
        pass
    return out_json


class ThreadedUnixServer(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True
    allow_reuse_address = True


_LAST_CHAT_ACTIVITY = 0.0


class APIHandler(socketserver.StreamRequestHandler):
    timeout = 180

    def handle(self):
        global _LAST_CHAT_ACTIVITY
        if not CONCURRENCY_SEM.acquire(timeout=15):
            try:
                self.wfile.write((json.dumps({"rc": 1, "out": "Server busy, please retry."}) + "\n").encode("utf-8"))
            except Exception:
                pass
            return
        try:
            self.request.settimeout(self.timeout)
            raw = self.rfile.readline(MAX_REQ_BYTES)
            if not raw:
                return
            args = json.loads(raw.decode("utf-8").strip())
            if not isinstance(args, list) or not args or not str(args[0]).startswith("--api-"):
                resp = {"rc": 1, "out": "Command not allowed."}
            else:
                str_args = [str(a) for a in args]
                cmd = str_args[0]
                if cmd.startswith("--api-chat-") and cmd != "--api-chat-nat-pull":
                    _LAST_CHAT_ACTIVITY = time.monotonic()

                # Native daemon cache & perf introspection commands
                if cmd == "--api-perf-clear-cache":
                    cleared = RESP_CACHE.clear()
                    if hasattr(db_mod, "invalidate_settings_cache"):
                        db_mod.invalidate_settings_cache()
                    resp = {"rc": 0, "out": json.dumps({
                        "ok": True,
                        "cleared_entries": cleared,
                        **_get_live_perf_bundle(),
                    })}
                elif cmd == "--api-perf-stats":
                    rc_s, out_s = db_mod.execute_api(["--api-perf-status"])
                    srv_perf = {}
                    if rc_s == 0:
                        try:
                            srv_perf = json.loads(out_s)
                        except Exception:
                            srv_perf = {}
                    resp = {"rc": 0, "out": json.dumps({
                        "ok": True,
                        "server": srv_perf,
                        **_get_live_perf_bundle(),
                    })}
                elif cmd in CACHEABLE_CMDS:
                    ttl, tag_fn = CACHEABLE_CMDS[cmd]
                    cache_key = tuple(str_args)
                    hit = RESP_CACHE.get(cache_key)
                    if hit is not None:
                        rc, out = hit
                        if cmd == "--api-monitoring" and rc == 0:
                            out = _enrich_monitoring_payload(out)
                    else:
                        rc, out = db_mod.execute_api(str_args)
                        if rc == 0:
                            if cmd == "--api-monitoring":
                                out = _enrich_monitoring_payload(out)
                            RESP_CACHE.set(cache_key, ttl, tag_fn(str_args), rc, out)
                    resp = {"rc": rc, "out": out}
                elif cmd in MUTATING_CMDS:
                    with MUTATE_LOCK:
                        rc, out = db_mod.execute_api(str_args)
                    _invalidate_for_command(cmd, str_args)
                    resp = {"rc": rc, "out": out}
                else:
                    rc, out = db_mod.execute_api(str_args)
                    _invalidate_for_command(cmd, str_args)
                    resp = {"rc": rc, "out": out}
            self.wfile.write((json.dumps(resp) + "\n").encode("utf-8"))
        except Exception as e:
            try:
                self.wfile.write((json.dumps({"rc": 1, "out": str(e)}) + "\n").encode("utf-8"))
            except Exception:
                pass
        finally:
            CONCURRENCY_SEM.release()


def main():
    if hasattr(db_mod, "enable_db_pool"):
        db_mod.enable_db_pool(max_size=24)
    if hasattr(db_mod, "cleanup_stale_tmp_files"):
        db_mod.cleanup_stale_tmp_files()

    if os.path.exists(SOCK_PATH):
        os.unlink(SOCK_PATH)

    old_umask = os.umask(0o177)
    try:
        srv = ThreadedUnixServer(SOCK_PATH, APIHandler)
        os.chown(SOCK_PATH, pwd.getpwnam("root").pw_uid, grp.getgrnam("www-data").gr_gid)
        os.chmod(SOCK_PATH, 0o660)
    finally:
        os.umask(old_umask)

    def _shutdown_handler(signum, frame):
        threading.Thread(target=srv.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, _shutdown_handler)
    signal.signal(signal.SIGINT, _shutdown_handler)

    def _migrate_firefox_proxy():
        try:
            bin_dir = os.path.dirname(os.path.abspath(__file__))
            if bin_dir not in sys.path:
                sys.path.insert(0, bin_dir)
            import firefox_manager as fm
            if not fm.check_apache_proxy_configured():
                fm.ensure_apache_proxy()
            fm.ensure_tigervnc_installed()
            fm.ensure_firefox_unattended_upgrades()
            fm.apply_firefox_policies()
            fm.start_watchdog()
        except Exception:
            pass
        try:
            import webdav_manager as wm
            wm.ensure_systemd_unit()
            if wm.load_config().get("enabled") and not wm.check_apache_proxy_configured():
                wm.ensure_apache_proxy()
        except Exception:
            pass
        try:
            import office_manager as om
            om.ensure_wopi_systemd_unit()
            if om.load_config().get("enabled") and om.is_coolwsd_installed():
                if not om.check_coolwsd_configured():
                    om.configure_coolwsd_xml()
                    om.restart_coolwsd_if_active()
                if not om.check_apache_proxy_configured():
                    om.ensure_apache_proxy()
        except Exception:
            pass
        try:
            import ai_manager as aim
            aim.ensure_ai_tasks_timer(bin_dir)
        except Exception:
            pass
        try:
            import mail_helper as mh
            mh.ensure_mail_queue_timer()
        except Exception:
            pass

    def _periodic_tmp_cleanup():
        while True:
            time.sleep(1800)
            try:
                if hasattr(db_mod, "cleanup_stale_tmp_files"):
                    db_mod.cleanup_stale_tmp_files()
            except Exception:
                pass

    def _periodic_chat_nat_pull():
        time.sleep(8)
        while True:
            sleep_sec = 30.0
            try:
                rc, out = db_mod.execute_api(["--api-chat-nat-pull"])
                if rc == 0 and out:
                    dec = json.loads(out)
                    has_targets = bool(dec.get("has_targets"))
                    pulled = int(dec.get("pulled") or 0)
                    if pulled > 0:
                        RESP_CACHE.invalidate_tags(("chat",))
                    if not has_targets:
                        sleep_sec = 60.0
                    elif (time.monotonic() - _LAST_CHAT_ACTIVITY) < 90.0:
                        sleep_sec = 4.0
                    else:
                        sleep_sec = 25.0
            except Exception:
                sleep_sec = 30.0
            time.sleep(sleep_sec)

    threading.Thread(target=_migrate_firefox_proxy, daemon=True).start()
    threading.Thread(target=_periodic_tmp_cleanup, daemon=True).start()
    threading.Thread(target=_periodic_chat_nat_pull, daemon=True).start()

    try:
        srv.serve_forever()
    finally:
        try:
            bin_dir = os.path.dirname(os.path.abspath(__file__))
            if bin_dir not in sys.path:
                sys.path.insert(0, bin_dir)
            import firefox_manager as fm
            fm.stop_all_sessions()
        except Exception:
            pass
        if hasattr(db_mod, "close_db_pool"):
            try:
                db_mod.close_db_pool()
            except Exception:
                pass
        srv.server_close()
        if os.path.exists(SOCK_PATH):
            try:
                os.unlink(SOCK_PATH)
            except OSError:
                pass


if __name__ == "__main__":
    main()

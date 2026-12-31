#!/usr/bin/env python3
import os, sys, json, pwd, grp, signal, threading, importlib.util, socketserver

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
}

MUTATE_LOCK = threading.Lock()
CONCURRENCY_SEM = threading.Semaphore(64)

class ThreadedUnixServer(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
    daemon_threads = True
    allow_reuse_address = True

class APIHandler(socketserver.StreamRequestHandler):
    timeout = 180

    def handle(self):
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
                cmd = str(args[0])
                if cmd in MUTATING_CMDS:
                    with MUTATE_LOCK:
                        rc, out = db_mod.execute_api(args)
                else:
                    rc, out = db_mod.execute_api(args)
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

    def _periodic_tmp_cleanup():
        import time
        while True:
            time.sleep(1800)
            try:
                if hasattr(db_mod, "cleanup_stale_tmp_files"):
                    db_mod.cleanup_stale_tmp_files()
            except Exception:
                pass

    threading.Thread(target=_migrate_firefox_proxy, daemon=True).start()
    threading.Thread(target=_periodic_tmp_cleanup, daemon=True).start()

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
        srv.server_close()
        if os.path.exists(SOCK_PATH):
            try:
                os.unlink(SOCK_PATH)
            except OSError:
                pass


if __name__ == "__main__":
    main()

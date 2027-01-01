#!/usr/bin/env python3
"""
IsrBox Complete Backup & Disaster Recovery Manager (v2).

Captures and restores:
- Full MariaDB SQL dump (gzipped, excluding `backups` table to avoid recursion)
  covering Mail accounts & cache, Contacts, Calendar, Tasks, User Preferences,
  App Store, AI tasks/reports, 2FA, Security/Network settings, Firewall & Audit.
- System & Module configurations: WireGuard VPN, iptables rules, SSL certs /
  Local CA / Let's Encrypt, /opt/samba-manager/config/* (WebDAV, Office,
  QuickConnect, Firefox, AI), and performance tuning configs.
- Standalone `.isrbox-system/` directory inside every snapshot folder on the
  backup disk for true bare-metal disaster recovery.
"""
import datetime
import glob
import gzip
import json
import os
import shutil
import subprocess
import tarfile
import tempfile

SYS_SUBDIR = ".isrbox-system"
SQL_DUMP_NAME = "isrbox-db.sql.gz"
BUNDLE_TAR_NAME = "system-bundle.tar.gz"
MANIFEST_NAME = "manifest.json"
MAX_DB_BLOB_BYTES = 8 * 1024 * 1024  # 8 MB safe ceiling for MariaDB archive_blob


def _run(cmd, timeout=180):
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, check=False)
    except Exception as e:
        return subprocess.CompletedProcess(cmd, 1, "", str(e))


def _write_mysql_defaults_file(db_cfg):
    """Create a 0600 temporary MySQL client option file so passwords never appear in argv."""
    fd, path = tempfile.mkstemp(prefix="isrbox_my_", suffix=".cnf")
    os.chmod(path, 0o600)
    host = str(db_cfg.get("DB_HOST", "127.0.0.1")).replace('"', '\\"')
    port = str(db_cfg.get("DB_PORT", 3306))
    user = str(db_cfg.get("DB_USER", "")).replace('"', '\\"')
    pwd = str(db_cfg.get("DB_PASS", "")).replace("\\", "\\\\").replace('"', '\\"')
    content = (
        "[client]\n"
        f'host="{host}"\n'
        f"port={port}\n"
        f'user="{user}"\n'
        f'password="{pwd}"\n'
    )
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(content)
    return path


def _find_dump_bin():
    for name in ("mariadb-dump", "mysqldump"):
        p = shutil.which(name)
        if p:
            return p
    return ""


def _find_mysql_bin():
    for name in ("mariadb", "mysql"):
        p = shutil.which(name)
        if p:
            return p
    return ""


def dump_mariadb_sql_gz(db_cfg, dest_gz_path, conn=None, exclude_tables=("backups",)):
    """Dump the entire IsrBox MariaDB database (except `backups`) into a .sql.gz file."""
    dump_bin = _find_dump_bin()
    if not dump_bin:
        return {"ok": False, "size_bytes": 0, "tables_count": 0, "error": "mysqldump/mariadb-dump introuvable"}
    db_name = str(db_cfg.get("DB_NAME", "")).strip()
    if not db_name:
        return {"ok": False, "size_bytes": 0, "tables_count": 0, "error": "DB_NAME manquant"}

    tables_count = 0
    if conn is not None:
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT COUNT(*) AS cnt FROM information_schema.tables WHERE table_schema=%s",
                    (db_name,),
                )
                row = cur.fetchone()
                tables_count = int((row or {}).get("cnt", 0))
        except Exception:
            pass

    os.makedirs(os.path.dirname(os.path.abspath(dest_gz_path)), exist_ok=True)
    cnf_path = _write_mysql_defaults_file(db_cfg)
    try:
        cmd = [
            dump_bin,
            f"--defaults-extra-file={cnf_path}",
            "--single-transaction",
            "--quick",
            "--routines",
            "--triggers",
            "--hex-blob",
            "--default-character-set=utf8mb4",
            "--add-drop-table",
        ]
        for tbl in (exclude_tables or ()):
            cmd.append(f"--ignore-table={db_name}.{tbl}")
        cmd.append(db_name)

        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        err_bytes = b""
        try:
            with gzip.open(dest_gz_path, "wb", compresslevel=6) as gz:
                while True:
                    chunk = proc.stdout.read(65536)
                    if not chunk:
                        break
                    gz.write(chunk)
            err_bytes = proc.stderr.read()
            rc = proc.wait(timeout=180)
        finally:
            try:
                proc.stdout.close()
                proc.stderr.close()
            except Exception:
                pass

        if rc != 0:
            try:
                if os.path.exists(dest_gz_path):
                    os.unlink(dest_gz_path)
            except OSError:
                pass
            return {
                "ok": False,
                "size_bytes": 0,
                "tables_count": tables_count,
                "error": err_bytes.decode("utf-8", errors="ignore").strip()[:300] or f"mysqldump exit {rc}",
            }

        os.chmod(dest_gz_path, 0o600)
        return {
            "ok": True,
            "size_bytes": os.path.getsize(dest_gz_path),
            "tables_count": max(0, tables_count - len(exclude_tables or ())),
            "error": "",
        }
    finally:
        try:
            os.unlink(cnf_path)
        except OSError:
            pass


def _copy_tree_safe(src, dst):
    """Copy a directory preserving symlinks and permissions, ignoring unreadable sockets."""
    if not os.path.isdir(src):
        return 0
    count = 0
    os.makedirs(dst, exist_ok=True)
    for root, dirs, files in os.walk(src, followlinks=False):
        rel = os.path.relpath(root, src)
        target_dir = dst if rel == "." else os.path.join(dst, rel)
        os.makedirs(target_dir, exist_ok=True)
        for d in dirs:
            sp = os.path.join(root, d)
            dp = os.path.join(target_dir, d)
            if os.path.islink(sp):
                if not os.path.lexists(dp):
                    os.symlink(os.readlink(sp), dp)
        for f in files:
            sp = os.path.join(root, f)
            dp = os.path.join(target_dir, f)
            try:
                if os.path.islink(sp):
                    if not os.path.lexists(dp):
                        os.symlink(os.readlink(sp), dp)
                    count += 1
                elif os.path.isfile(sp):
                    shutil.copy2(sp, dp)
                    count += 1
            except Exception:
                pass
    return count


def _copy_file_safe(src, dst):
    if not os.path.isfile(src):
        return 0
    try:
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy2(src, dst)
        return 1
    except Exception:
        return 0


def collect_system_configs(staging_sys_dir, app_dir="/opt/samba-manager"):
    """Copy WireGuard, Firewall, SSL/CA, Module configs and Tuning files into staging_sys_dir."""
    os.makedirs(staging_sys_dir, exist_ok=True)
    components = []
    files_count = 0

    # 1) WireGuard VPN
    wg_cnt = _copy_tree_safe("/etc/wireguard", os.path.join(staging_sys_dir, "etc_wireguard"))
    if wg_cnt > 0:
        components.append("wireguard")
        files_count += wg_cnt

    # 2) Firewall (iptables)
    fw_cnt = _copy_tree_safe("/etc/iptables", os.path.join(staging_sys_dir, "etc_iptables"))
    if fw_cnt > 0:
        components.append("firewall")
        files_count += fw_cnt

    # 3) SSL certificates, Local Root CA & Let's Encrypt
    ssl_cnt = 0
    ssl_dst = os.path.join(staging_sys_dir, "etc_ssl_isrbox")
    for p in (
        "/etc/ssl/certs/samba-manager.crt",
        "/etc/ssl/private/samba-manager.key",
    ):
        if os.path.isfile(p):
            rel = p.lstrip("/")
            ssl_cnt += _copy_file_safe(p, os.path.join(ssl_dst, rel))
    for pat in ("/etc/ssl/certs/isrbox*", "/etc/ssl/private/isrbox*"):
        for p in glob.glob(pat):
            if os.path.isfile(p):
                ssl_cnt += _copy_file_safe(p, os.path.join(ssl_dst, p.lstrip("/")))
    if os.path.isdir("/etc/ssl/isrbox-ca"):
        ssl_cnt += _copy_tree_safe("/etc/ssl/isrbox-ca", os.path.join(ssl_dst, "etc/ssl/isrbox-ca"))
    if os.path.isdir("/etc/letsencrypt"):
        ssl_cnt += _copy_tree_safe("/etc/letsencrypt", os.path.join(staging_sys_dir, "etc_letsencrypt"))
    if ssl_cnt > 0:
        components.append("ssl")
        files_count += ssl_cnt

    # 4) IsrBox Module configs (/opt/samba-manager/config)
    mod_cfg_src = os.path.join(app_dir, "config")
    mod_cnt = _copy_tree_safe(mod_cfg_src, os.path.join(staging_sys_dir, "app_config"))
    if mod_cnt > 0:
        components.append("modules")
        files_count += mod_cnt

    # 5) Web / SQL / PHP performance & Apache vhost configs
    tune_cnt = 0
    tune_dst = os.path.join(staging_sys_dir, "etc_tuning")
    for p in (
        "/etc/apache2/sites-available/samba-manager.conf",
        "/etc/apache2/conf-available/isrbox-perf.conf",
        "/etc/mysql/mariadb.conf.d/99-isrbox-tuning.cnf",
    ):
        if os.path.isfile(p):
            tune_cnt += _copy_file_safe(p, os.path.join(tune_dst, p.lstrip("/")))
    for p in glob.glob("/etc/php/*/apache2/conf.d/99-isrbox-opcache.ini") + glob.glob("/etc/php/*/fpm/conf.d/99-isrbox-opcache.ini"):
        if os.path.isfile(p):
            tune_cnt += _copy_file_safe(p, os.path.join(tune_dst, p.lstrip("/")))
    if tune_cnt > 0:
        components.append("tuning")
        files_count += tune_cnt

    return {
        "components": components,
        "files_count": files_count,
    }


def build_complete_backup_artifacts(tmp_dir, snap_dest, arc_name, db_cfg, conn=None, app_dir="/opt/samba-manager"):
    """
    Build complete backup v2 artifacts inside tmp_dir and persist standalone
    disaster-recovery files inside `<snap_dest>/.isrbox-system/`.

    Expects `tmp_dir/etc_samba` and `tmp_dir/accounts` to already exist.
    Returns `(blob_bytes, manifest_dict)`.
    """
    db_dir = os.path.join(tmp_dir, "database")
    sys_dir = os.path.join(tmp_dir, "system_config")
    os.makedirs(db_dir, exist_ok=True)
    os.makedirs(sys_dir, exist_ok=True)

    sql_gz_path = os.path.join(db_dir, SQL_DUMP_NAME)
    db_res = dump_mariadb_sql_gz(db_cfg, sql_gz_path, conn=conn, exclude_tables=("backups",))
    sys_res = collect_system_configs(sys_dir, app_dir=app_dir)

    components = ["files", "samba"]
    if db_res.get("ok"):
        components.append("mariadb")
    components.extend(sys_res.get("components", []))

    manifest = {
        "version": 2,
        "created_at": datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"),
        "components": components,
        "has_db": bool(db_res.get("ok")),
        "db_size_bytes": int(db_res.get("size_bytes", 0)),
        "db_tables": int(db_res.get("tables_count", 0)),
        "db_error": str(db_res.get("error", "")),
        "has_system_config": bool(sys_res.get("files_count", 0) > 0),
        "system_files_count": int(sys_res.get("files_count", 0)),
        "system_components": list(sys_res.get("components", [])),
    }

    manifest_path = os.path.join(tmp_dir, MANIFEST_NAME)
    with open(manifest_path, "w", encoding="utf-8") as mf:
        json.dump(manifest, mf, indent=2)

    # Full disaster-recovery bundle (always stored on backup disk inside .isrbox-system/)
    full_bundle_tmp = os.path.join(tmp_dir, f"{arc_name}.full.tar.gz")
    with tarfile.open(full_bundle_tmp, "w:gz") as tar:
        if os.path.isdir(os.path.join(tmp_dir, "etc_samba")):
            tar.add(os.path.join(tmp_dir, "etc_samba"), arcname="etc_samba")
        if os.path.isdir(os.path.join(tmp_dir, "accounts")):
            tar.add(os.path.join(tmp_dir, "accounts"), arcname="accounts")
        if db_res.get("ok") and os.path.isfile(sql_gz_path):
            tar.add(sql_gz_path, arcname=f"database/{SQL_DUMP_NAME}")
        if os.path.isdir(sys_dir):
            tar.add(sys_dir, arcname="system_config")
        tar.add(manifest_path, arcname=MANIFEST_NAME)

    full_bundle_size = os.path.getsize(full_bundle_tmp)
    manifest["bundle_size_bytes"] = full_bundle_size

    # Persist standalone recovery files inside snapshot folder on backup disk
    snap_sys_dir = os.path.join(snap_dest, SYS_SUBDIR)
    os.makedirs(snap_sys_dir, exist_ok=True)
    os.chmod(snap_sys_dir, 0o700)
    shutil.copy2(full_bundle_tmp, os.path.join(snap_sys_dir, BUNDLE_TAR_NAME))
    os.chmod(os.path.join(snap_sys_dir, BUNDLE_TAR_NAME), 0o600)
    if db_res.get("ok") and os.path.isfile(sql_gz_path):
        shutil.copy2(sql_gz_path, os.path.join(snap_sys_dir, SQL_DUMP_NAME))
        os.chmod(os.path.join(snap_sys_dir, SQL_DUMP_NAME), 0o600)
    with open(os.path.join(snap_sys_dir, MANIFEST_NAME), "w", encoding="utf-8") as mf2:
        json.dump(manifest, mf2, indent=2)
    os.chmod(os.path.join(snap_sys_dir, MANIFEST_NAME), 0o600)

    # Store full bundle in MariaDB archive_blob if <= MAX_DB_BLOB_BYTES; otherwise store lean config archive
    if full_bundle_size <= MAX_DB_BLOB_BYTES:
        with open(full_bundle_tmp, "rb") as fb:
            blob_bytes = fb.read()
        manifest["blob_includes_db"] = True
    else:
        lean_tar = os.path.join(tmp_dir, f"{arc_name}.lean.tar.gz")
        with tarfile.open(lean_tar, "w:gz") as tar:
            if os.path.isdir(os.path.join(tmp_dir, "etc_samba")):
                tar.add(os.path.join(tmp_dir, "etc_samba"), arcname="etc_samba")
            if os.path.isdir(os.path.join(tmp_dir, "accounts")):
                tar.add(os.path.join(tmp_dir, "accounts"), arcname="accounts")
            if os.path.isdir(sys_dir):
                tar.add(sys_dir, arcname="system_config")
            tar.add(manifest_path, arcname=MANIFEST_NAME)
        with open(lean_tar, "rb") as fb:
            blob_bytes = fb.read()
        manifest["blob_includes_db"] = False

    return blob_bytes, manifest


def _safe_extract_tar(tar_path, dest_dir):
    """Extract a tar.gz safely blocking any absolute path or '..' traversal."""
    dest_real = os.path.realpath(dest_dir)
    with tarfile.open(tar_path, "r:gz") as tar:
        safe_members = []
        for m in tar.getmembers():
            raw_name = m.name or ""
            if not raw_name or raw_name.startswith("/") or os.path.isabs(raw_name):
                continue
            norm = os.path.normpath(raw_name)
            if norm in (".", "..") or norm.startswith(".." + os.sep) or "/../" in f"/{raw_name}/":
                continue
            target = os.path.realpath(os.path.join(dest_real, norm))
            if target != dest_real and not target.startswith(dest_real + os.sep):
                continue
            if m.isdev() or m.isfifo():
                continue
            if m.issym() or m.islnk():
                link_t = m.linkname or ""
                if link_t.startswith("/") and not link_t.startswith("/etc/letsencrypt/"):
                    continue
                if ".." in link_t.split("/"):
                    continue
            safe_members.append(m)
        tar.extractall(dest_real, members=safe_members)


def locate_sql_dump(snap_path, archive_blob, tmp_dir):
    """Locate the gzipped MariaDB SQL dump either in snap_path/.isrbox-system or inside archive_blob."""
    if snap_path:
        direct = os.path.join(snap_path, SYS_SUBDIR, SQL_DUMP_NAME)
        if os.path.isfile(direct):
            return direct
    extracted_dir = os.path.join(tmp_dir, "bundle_extract")
    if snap_path:
        bundle_p = os.path.join(snap_path, SYS_SUBDIR, BUNDLE_TAR_NAME)
        if os.path.isfile(bundle_p):
            os.makedirs(extracted_dir, exist_ok=True)
            _safe_extract_tar(bundle_p, extracted_dir)
            cand = os.path.join(extracted_dir, "database", SQL_DUMP_NAME)
            if os.path.isfile(cand):
                return cand
    if archive_blob:
        blob_tar = os.path.join(tmp_dir, "archive_blob.tar.gz")
        data = archive_blob.encode("latin-1") if isinstance(archive_blob, str) else archive_blob
        with open(blob_tar, "wb") as f:
            f.write(data)
        os.makedirs(extracted_dir, exist_ok=True)
        _safe_extract_tar(blob_tar, extracted_dir)
        cand = os.path.join(extracted_dir, "database", SQL_DUMP_NAME)
        if os.path.isfile(cand):
            return cand
    return ""


def restore_mariadb_from_gz(db_cfg, sql_gz_path, tmp_dir=None, app_dir="/opt/samba-manager"):
    """Restore MariaDB tables from a gzipped mysqldump file (keeping `backups` table intact)."""
    if not sql_gz_path or not os.path.isfile(sql_gz_path):
        return {"ok": False, "error": "Dump SQL introuvable dans cette sauvegarde."}
    mysql_bin = _find_mysql_bin()
    if not mysql_bin:
        return {"ok": False, "error": "Client mysql/mariadb introuvable."}
    db_name = str(db_cfg.get("DB_NAME", "")).strip()
    if not db_name:
        return {"ok": False, "error": "DB_NAME manquant."}

    # Best-effort safety pre-restore snapshot in app tmp dir
    try:
        pre_dir = os.path.join(app_dir, "tmp")
        os.makedirs(pre_dir, exist_ok=True)
        pre_path = os.path.join(pre_dir, f"pre-restore-db-{datetime.datetime.now().strftime('%Y%m%d_%H%M%S')}.sql.gz")
        dump_mariadb_sql_gz(db_cfg, pre_path, exclude_tables=("backups",))
    except Exception:
        pass

    cnf_path = _write_mysql_defaults_file(db_cfg)
    try:
        cmd = [
            mysql_bin,
            f"--defaults-extra-file={cnf_path}",
            "--default-character-set=utf8mb4",
            db_name,
        ]
        proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        try:
            with gzip.open(sql_gz_path, "rb") as gz:
                while True:
                    chunk = gz.read(65536)
                    if not chunk:
                        break
                    proc.stdin.write(chunk)
            proc.stdin.close()
            _, err_bytes = proc.communicate(timeout=300)
            rc = proc.returncode
        except Exception as e:
            try:
                proc.kill()
            except Exception:
                pass
            return {"ok": False, "error": str(e)}

        if rc != 0:
            return {
                "ok": False,
                "error": err_bytes.decode("utf-8", errors="ignore").strip()[:300] or f"mysql exit {rc}",
            }
        return {"ok": True, "error": ""}
    finally:
        try:
            os.unlink(cnf_path)
        except OSError:
            pass


def restore_system_configs_from_backup(snap_path, archive_blob, tmp_dir, app_dir="/opt/samba-manager"):
    """
    Restore WireGuard, Firewall, SSL/CA, and /opt/samba-manager/config/* from backup bundle.
    Preserves live `mariadb.cnf` so DB credentials are never broken.
    """
    extract_dir = os.path.join(tmp_dir, "sys_extract")
    os.makedirs(extract_dir, exist_ok=True)
    bundle_src = ""
    if snap_path:
        cand = os.path.join(snap_path, SYS_SUBDIR, BUNDLE_TAR_NAME)
        if os.path.isfile(cand):
            bundle_src = cand
    if not bundle_src and archive_blob:
        blob_tar = os.path.join(tmp_dir, "sys_blob.tar.gz")
        data = archive_blob.encode("latin-1") if isinstance(archive_blob, str) else archive_blob
        with open(blob_tar, "wb") as f:
            f.write(data)
        bundle_src = blob_tar

    if not bundle_src:
        return {"ok": False, "restored": [], "error": "Archive de configuration introuvable."}

    _safe_extract_tar(bundle_src, extract_dir)
    sys_root = os.path.join(extract_dir, "system_config")
    if not os.path.isdir(sys_root):
        return {"ok": False, "restored": [], "error": "Aucune configuration système (v2) dans cette sauvegarde."}

    restored = []
    ssl_changed = False

    # 1) WireGuard
    wg_src = os.path.join(sys_root, "etc_wireguard")
    if os.path.isdir(wg_src) and os.listdir(wg_src):
        os.makedirs("/etc/wireguard", exist_ok=True)
        _copy_tree_safe(wg_src, "/etc/wireguard")
        for fn in os.listdir("/etc/wireguard"):
            fp = os.path.join("/etc/wireguard", fn)
            if os.path.isfile(fp) and (fn.endswith(".key") or fn.endswith(".conf")):
                try:
                    os.chmod(fp, 0o600)
                except OSError:
                    pass
        if _run(["systemctl", "is-active", "wg-quick@wg0"], timeout=10).stdout.strip() == "active":
            _run(["systemctl", "restart", "wg-quick@wg0"], timeout=20)
        restored.append("wireguard")

    # 2) Firewall (iptables)
    fw_src = os.path.join(sys_root, "etc_iptables")
    if os.path.isdir(fw_src) and os.listdir(fw_src):
        os.makedirs("/etc/iptables", exist_ok=True)
        _copy_tree_safe(fw_src, "/etc/iptables")
        rules_v4 = "/etc/iptables/rules.v4"
        if os.path.isfile(rules_v4) and shutil.which("iptables-restore"):
            try:
                with open(rules_v4, "r", encoding="utf-8", errors="ignore") as rf:
                    subprocess.run(["iptables-restore"], stdin=rf, capture_output=True, text=True, timeout=15)
            except Exception:
                pass
        restored.append("firewall")

    # 3) SSL / Local CA / Let's Encrypt
    ssl_src = os.path.join(sys_root, "etc_ssl_isrbox")
    if os.path.isdir(ssl_src):
        for root, _, files in os.walk(ssl_src):
            for f in files:
                sp = os.path.join(root, f)
                rel = os.path.relpath(sp, ssl_src)
                if not rel.startswith("etc/ssl/"):
                    continue
                dp = "/" + rel
                _copy_file_safe(sp, dp)
                try:
                    os.chmod(dp, 0o600 if "/private/" in dp or dp.endswith(".key") else 0o644)
                except OSError:
                    pass
                ssl_changed = True
    le_src = os.path.join(sys_root, "etc_letsencrypt")
    if os.path.isdir(le_src) and os.listdir(le_src):
        _copy_tree_safe(le_src, "/etc/letsencrypt")
        ssl_changed = True
    if ssl_changed:
        restored.append("ssl")

    # 4) Module configs (/opt/samba-manager/config), preserving live mariadb.cnf
    cfg_src = os.path.join(sys_root, "app_config")
    cfg_dst = os.path.join(app_dir, "config")
    if os.path.isdir(cfg_src) and os.listdir(cfg_src):
        os.makedirs(cfg_dst, exist_ok=True)
        live_mdb_cnf = os.path.join(cfg_dst, "mariadb.cnf")
        saved_mdb = None
        if os.path.isfile(live_mdb_cnf):
            try:
                with open(live_mdb_cnf, "rb") as fm:
                    saved_mdb = fm.read()
            except Exception:
                saved_mdb = None
        _copy_tree_safe(cfg_src, cfg_dst)
        if saved_mdb is not None:
            try:
                with open(live_mdb_cnf, "wb") as fm:
                    fm.write(saved_mdb)
                os.chmod(live_mdb_cnf, 0o600)
            except Exception:
                pass
        for svc in ("isrbox-webdav.service", "isrbox-wopi.service"):
            if _run(["systemctl", "is-active", svc], timeout=10).stdout.strip() == "active":
                _run(["systemctl", "restart", svc], timeout=20)
        restored.append("modules")

    if ssl_changed:
        if _run(["apache2ctl", "configtest"], timeout=15).returncode == 0:
            subprocess.Popen(
                ["/bin/bash", "-c", "sleep 1.2 && systemctl reload apache2"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                start_new_session=True,
            )

    return {"ok": True, "restored": restored, "error": ""}

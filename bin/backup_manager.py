#!/usr/bin/env python3
"""
IsrBox Complete Backup, Verification, Import, Encryption & Off-site Sync Manager (v3).

Captures and restores:
- Full MariaDB SQL dump (gzipped, excluding `backups` table to avoid recursion)
  covering Mail accounts & cache, Contacts, Calendar, Tasks, User Preferences,
  App Store, AI tasks/reports, 2FA, Security/Network settings, Firewall & Audit.
- System & Module configurations: WireGuard VPN, iptables rules, SSL certs /
  Local CA / Let's Encrypt, /opt/samba-manager/config/* (WebDAV, Office,
  QuickConnect, Firefox, AI), and performance tuning configs.
- Standalone `.isrbox-system/` directory inside every snapshot folder on the
  backup disk with SHA-256 checksums for bare-metal disaster recovery.
- Integrity verification (SHA-256 + tar + gzip CRC), optional AES-256-CBC
  bundle encryption, external bundle import, dedup statistics, and off-site
  SSH/rsync synchronization (3-2-1 rule).
"""
import datetime
import glob
import gzip
import hashlib
import json
import os
import re
import shlex
import shutil
import subprocess
import tarfile
import tempfile
import threading
import time

SYS_SUBDIR = ".isrbox-system"
SQL_DUMP_NAME = "isrbox-db.sql.gz"
BUNDLE_TAR_NAME = "system-bundle.tar.gz"
MANIFEST_NAME = "manifest.json"
MAX_DB_BLOB_BYTES = 8 * 1024 * 1024  # 8 MB safe ceiling for MariaDB archive_blob
OFFSITE_CFG_NAME = "backup_offsite.json"
OFFSITE_KEY_NAME = "backup_offsite_ed25519"
JOB_FILE_NAME = "backup_job.json"

_DEDUP_CACHE_LOCK = threading.Lock()
_DEDUP_CACHE = {}  # key -> (ts, dict)
_DEDUP_TTL = 20.0


def _run(cmd, timeout=180, env=None):
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, check=False, env=env)
    except Exception as e:
        return subprocess.CompletedProcess(cmd, 1, "", str(e))


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            chunk = f.read(65536)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def check_backup_disk_space(bdir, min_free_mb=512):
    """Verify backup destination has enough free disk space before starting."""
    target = bdir
    while target and not os.path.exists(target):
        parent = os.path.dirname(target)
        if parent == target:
            break
        target = parent
    try:
        du = shutil.disk_usage(target or "/")
        free_mb = du.free / (1024 * 1024)
        total_mb = du.total / (1024 * 1024)
        free_pct = (du.free / float(du.total) * 100.0) if du.total > 0 else 100.0
        if free_mb < min_free_mb:
            return {
                "ok": False,
                "free_mb": round(free_mb, 1),
                "total_mb": round(total_mb, 1),
                "free_pct": round(free_pct, 1),
                "error": f"Espace disque insuffisant sur {bdir} ({round(free_mb)} Mo libres, minimum {min_free_mb} Mo requis).",
            }
        return {
            "ok": True,
            "free_mb": round(free_mb, 1),
            "total_mb": round(total_mb, 1),
            "free_pct": round(free_pct, 1),
            "error": "",
        }
    except Exception as e:
        return {"ok": True, "free_mb": 0, "total_mb": 0, "free_pct": 100.0, "error": str(e)}


def invalidate_dedup_cache():
    with _DEDUP_CACHE_LOCK:
        _DEDUP_CACHE.clear()


def compute_dedup_stats(bdir, snap_dirs):
    """
    Compute real deduplicated disk usage vs apparent sum across hard-linked snapshots.
    GNU `du -sb snap1 snap2 ...` counts shared inodes only once across arguments.
    """
    existing = []
    for sd in (snap_dirs or []):
        if not sd:
            continue
        p = sd if os.path.isabs(sd) else os.path.join(bdir, sd)
        if os.path.isdir(p):
            existing.append(p)
    if not existing:
        return {"real_bytes": 0, "apparent_bytes": 0, "saved_bytes": 0, "saved_pct": 0.0, "snap_count": 0}

    cache_key = (bdir, tuple(existing))
    now = time.monotonic()
    with _DEDUP_CACHE_LOCK:
        hit = _DEDUP_CACHE.get(cache_key)
        if hit and (now - hit[0]) < _DEDUP_TTL:
            return dict(hit[1])

    real_bytes = 0
    apparent_bytes = 0
    try:
        # Total deduplicated bytes (inodes counted once across all listed snapshot folders)
        r_real = _run(["du", "-sb", "-c"] + existing, timeout=25)
        if r_real.returncode == 0:
            lines = [ln.strip() for ln in r_real.stdout.splitlines() if ln.strip()]
            if lines:
                real_bytes = int(lines[-1].split()[0])
        # Apparent sum (each snapshot counted independently)
        r_app = _run(["du", "-sb", "-l", "-c"] + existing, timeout=25)
        if r_app.returncode == 0:
            lines = [ln.strip() for ln in r_app.stdout.splitlines() if ln.strip()]
            if lines:
                apparent_bytes = int(lines[-1].split()[0])
    except Exception:
        pass

    if apparent_bytes < real_bytes:
        apparent_bytes = real_bytes
    saved_bytes = max(0, apparent_bytes - real_bytes)
    saved_pct = round((saved_bytes / float(apparent_bytes)) * 100.0, 1) if apparent_bytes > 0 else 0.0
    out = {
        "real_bytes": real_bytes,
        "apparent_bytes": apparent_bytes,
        "saved_bytes": saved_bytes,
        "saved_pct": saved_pct,
        "snap_count": len(existing),
    }
    with _DEDUP_CACHE_LOCK:
        _DEDUP_CACHE[cache_key] = (now, dict(out))
    return out


# ==================== LIVE ASYNC JOB PROGRESS ====================

def _job_file_path(app_dir="/opt/samba-manager"):
    return os.path.join(app_dir, "tmp", JOB_FILE_NAME)


def write_job_progress(data, app_dir="/opt/samba-manager"):
    p = _job_file_path(app_dir)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    tmp_p = p + ".tmp"
    with open(tmp_p, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)
    os.replace(tmp_p, p)


def read_job_progress(app_dir="/opt/samba-manager"):
    p = _job_file_path(app_dir)
    if not os.path.isfile(p):
        return {"running": False, "pct": 0, "step": "", "label": "", "ok": None, "error": ""}
    try:
        with open(p, "r", encoding="utf-8") as f:
            d = json.load(f)
        if not isinstance(d, dict):
            return {"running": False, "pct": 0, "step": "", "label": "", "ok": None, "error": ""}
        # Guard against stale crashed job (> 30 min without update)
        if d.get("running") and (time.time() - float(d.get("updated_at") or 0)) > 1800:
            d["running"] = False
            d["ok"] = False
            d["error"] = "Timeout tâche de sauvegarde"
        return d
    except Exception:
        return {"running": False, "pct": 0, "step": "", "label": "", "ok": None, "error": ""}


# ==================== MYSQLDUMP / RESTORE ====================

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

    wg_cnt = _copy_tree_safe("/etc/wireguard", os.path.join(staging_sys_dir, "etc_wireguard"))
    if wg_cnt > 0:
        components.append("wireguard")
        files_count += wg_cnt

    fw_cnt = _copy_tree_safe("/etc/iptables", os.path.join(staging_sys_dir, "etc_iptables"))
    if fw_cnt > 0:
        components.append("firewall")
        files_count += fw_cnt

    ssl_cnt = 0
    ssl_dst = os.path.join(staging_sys_dir, "etc_ssl_isrbox")
    for p in ("/etc/ssl/certs/samba-manager.crt", "/etc/ssl/private/samba-manager.key"):
        if os.path.isfile(p):
            ssl_cnt += _copy_file_safe(p, os.path.join(ssl_dst, p.lstrip("/")))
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

    mod_cfg_src = os.path.join(app_dir, "config")
    mod_cnt = _copy_tree_safe(mod_cfg_src, os.path.join(staging_sys_dir, "app_config"))
    if mod_cnt > 0:
        components.append("modules")
        files_count += mod_cnt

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

    return {"components": components, "files_count": files_count}


def build_complete_backup_artifacts(tmp_dir, snap_dest, arc_name, db_cfg, conn=None, app_dir="/opt/samba-manager", progress_cb=None):
    """
    Build complete backup v2/v3 artifacts inside tmp_dir and persist standalone
    disaster-recovery files + SHA-256 checksum inside `<snap_dest>/.isrbox-system/`.
    """
    db_dir = os.path.join(tmp_dir, "database")
    sys_dir = os.path.join(tmp_dir, "system_config")
    os.makedirs(db_dir, exist_ok=True)
    os.makedirs(sys_dir, exist_ok=True)

    if progress_cb:
        progress_cb(3, 5, 65, "Dump complet MariaDB (Mails, Contacts, Calendrier, 2FA, IA)…")
    sql_gz_path = os.path.join(db_dir, SQL_DUMP_NAME)
    db_res = dump_mariadb_sql_gz(db_cfg, sql_gz_path, conn=conn, exclude_tables=("backups",))

    if progress_cb:
        progress_cb(4, 5, 82, "Collecte configs système, empreinte SHA-256 & archive…")
    sys_res = collect_system_configs(sys_dir, app_dir=app_dir)

    components = ["files", "samba"]
    if db_res.get("ok"):
        components.append("mariadb")
    components.extend(sys_res.get("components", []))

    sql_sha = sha256_file(sql_gz_path) if (db_res.get("ok") and os.path.isfile(sql_gz_path)) else ""

    manifest = {
        "version": 2,
        "created_at": datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"),
        "components": components,
        "has_db": bool(db_res.get("ok")),
        "db_size_bytes": int(db_res.get("size_bytes", 0)),
        "db_tables": int(db_res.get("tables_count", 0)),
        "db_sha256": sql_sha,
        "db_error": str(db_res.get("error", "")),
        "has_system_config": bool(sys_res.get("files_count", 0) > 0),
        "system_files_count": int(sys_res.get("files_count", 0)),
        "system_components": list(sys_res.get("components", [])),
    }

    manifest_path = os.path.join(tmp_dir, MANIFEST_NAME)
    with open(manifest_path, "w", encoding="utf-8") as mf:
        json.dump(manifest, mf, indent=2)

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
    bundle_sha = sha256_file(full_bundle_tmp)
    manifest["bundle_size_bytes"] = full_bundle_size
    manifest["sha256"] = bundle_sha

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

    invalidate_dedup_cache()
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


# ==================== INTEGRITY VERIFICATION ====================

def verify_backup_integrity(snap_path, archive_blob, expected_sha256=""):
    """Verify snapshot folder, bundle tar.gz readability, SHA-256 hash, and gzip SQL CRC."""
    checks = {
        "snapshot_dir": False,
        "bundle_tar": False,
        "sha256": None,  # None if legacy backup without recorded hash
        "sql_dump": None,
    }
    errors = []
    members_count = 0
    sha_actual = ""
    sql_bytes = 0

    if snap_path and os.path.isdir(snap_path):
        checks["snapshot_dir"] = True
    else:
        errors.append("Dossier snapshot absent du disque de sauvegarde.")

    tmp = tempfile.mkdtemp(prefix="isrbox_vfy_")
    try:
        bundle_path = ""
        if snap_path:
            cand = os.path.join(snap_path, SYS_SUBDIR, BUNDLE_TAR_NAME)
            if os.path.isfile(cand):
                bundle_path = cand
        if not bundle_path and archive_blob:
            bundle_path = os.path.join(tmp, "blob.tar.gz")
            data = archive_blob.encode("latin-1") if isinstance(archive_blob, str) else archive_blob
            with open(bundle_path, "wb") as f:
                f.write(data)

        if bundle_path and os.path.isfile(bundle_path):
            sha_actual = sha256_file(bundle_path)
            if expected_sha256:
                checks["sha256"] = (sha_actual.lower() == expected_sha256.strip().lower())
                if not checks["sha256"]:
                    errors.append("Empreinte SHA-256 différente (archive altérée ?).")
            try:
                with tarfile.open(bundle_path, "r:gz") as tf:
                    members = tf.getmembers()
                    members_count = len(members)
                checks["bundle_tar"] = members_count > 0
            except Exception as e:
                checks["bundle_tar"] = False
                errors.append(f"Archive tar.gz corrompue : {e}")
        else:
            errors.append("Aucune archive bundle trouvée.")

        sql_path = ""
        if snap_path:
            direct_sql = os.path.join(snap_path, SYS_SUBDIR, SQL_DUMP_NAME)
            if os.path.isfile(direct_sql):
                sql_path = direct_sql
        if not sql_path and bundle_path and checks["bundle_tar"]:
            try:
                _safe_extract_tar(bundle_path, tmp)
                cand_sql = os.path.join(tmp, "database", SQL_DUMP_NAME)
                if os.path.isfile(cand_sql):
                    sql_path = cand_sql
            except Exception:
                pass

        if sql_path and os.path.isfile(sql_path):
            try:
                total_uncomp = 0
                head_sample = b""
                with gzip.open(sql_path, "rb") as gz:
                    while True:
                        ch = gz.read(65536)
                        if not ch:
                            break
                        if len(head_sample) < 512:
                            head_sample += ch[:512 - len(head_sample)]
                        total_uncomp += len(ch)
                sql_bytes = total_uncomp
                checks["sql_dump"] = total_uncomp > 0
                if not checks["sql_dump"]:
                    errors.append("Dump SQL vide.")
            except Exception as e:
                checks["sql_dump"] = False
                errors.append(f"Dump SQL corrompu (gzip) : {e}")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

    ok = (
        checks["snapshot_dir"]
        and checks["bundle_tar"]
        and (checks["sha256"] is not False)
        and (checks["sql_dump"] is not False)
    )
    return {
        "ok": ok,
        "checks": checks,
        "sha256_actual": sha_actual,
        "members_count": members_count,
        "sql_uncompressed_bytes": sql_bytes,
        "errors": errors,
    }


# ==================== AES-256 ENCRYPTION / DECRYPTION ====================

def is_openssl_salted(path):
    try:
        with open(path, "rb") as f:
            return f.read(8) == b"Salted__"
    except Exception:
        return False


def encrypt_file_aes256(src_path, dst_path, password):
    if not password or len(password) < 4:
        raise RuntimeError("Mot de passe de chiffrement trop court (minimum 4 caractères).")
    env = os.environ.copy()
    env["ISRBOX_BKP_PASS"] = password
    r = _run(
        [
            "openssl", "enc", "-aes-256-cbc", "-pbkdf2", "-iter", "100000", "-salt",
            "-in", src_path, "-out", dst_path, "-pass", "env:ISRBOX_BKP_PASS",
        ],
        timeout=120,
        env=env,
    )
    if r.returncode != 0:
        raise RuntimeError(f"Erreur chiffrement OpenSSL : {(r.stderr or r.stdout).strip()[:200]}")
    return dst_path


def decrypt_file_aes256(src_path, dst_path, password):
    if not password:
        raise RuntimeError("Cette archive est chiffrée : veuillez saisir son mot de passe.")
    env = os.environ.copy()
    env["ISRBOX_BKP_PASS"] = password
    r = _run(
        [
            "openssl", "enc", "-d", "-aes-256-cbc", "-pbkdf2", "-iter", "100000",
            "-in", src_path, "-out", dst_path, "-pass", "env:ISRBOX_BKP_PASS",
        ],
        timeout=120,
        env=env,
    )
    if r.returncode != 0:
        raise RuntimeError("Échec du déchiffrement (mot de passe incorrect ou fichier corrompu).")
    return dst_path


# ==================== LOCATE & RESTORE ====================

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


def _restore_sys_dir(sys_root, app_dir="/opt/samba-manager"):
    restored = []
    ssl_changed = False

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

    return restored


def restore_system_configs_from_backup(snap_path, archive_blob, tmp_dir, app_dir="/opt/samba-manager"):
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

    restored = _restore_sys_dir(sys_root, app_dir=app_dir)
    return {"ok": True, "restored": restored, "error": ""}


# ==================== EXTERNAL BUNDLE IMPORT ====================

def import_backup_bundle(staged_path, mode, db_cfg, app_dir="/opt/samba-manager", password=""):
    """
    Inspect or restore an externally uploaded backup_*.tar.gz (or AES-256 .tar.gz.enc).
    Modes: 'inspect' | 'db_only' | 'sys_only' | 'db_and_sys'
    """
    if not staged_path or not os.path.isfile(staged_path):
        raise RuntimeError("Fichier d'archive introuvable.")
    tmp = tempfile.mkdtemp(prefix="isrbox_imp_")
    try:
        tar_path = staged_path
        encrypted = is_openssl_salted(staged_path)
        if encrypted:
            tar_path = os.path.join(tmp, "decrypted.tar.gz")
            decrypt_file_aes256(staged_path, tar_path, password)

        ext_dir = os.path.join(tmp, "extracted")
        os.makedirs(ext_dir, exist_ok=True)
        try:
            _safe_extract_tar(tar_path, ext_dir)
        except Exception as e:
            raise RuntimeError(f"Archive invalide ou corrompue : {e}")

        manifest = {}
        mf_path = os.path.join(ext_dir, MANIFEST_NAME)
        if os.path.isfile(mf_path):
            try:
                manifest = json.load(open(mf_path, "r", encoding="utf-8"))
            except Exception:
                manifest = {}

        meta = {}
        meta_path = os.path.join(ext_dir, "accounts", "metadata.json")
        if os.path.isfile(meta_path):
            try:
                meta = json.load(open(meta_path, "r", encoding="utf-8"))
            except Exception:
                meta = {}

        sql_path = os.path.join(ext_dir, "database", SQL_DUMP_NAME)
        sys_root = os.path.join(ext_dir, "system_config")
        has_db = os.path.isfile(sql_path)
        has_sys = os.path.isdir(sys_root) and bool(os.listdir(sys_root))
        users = [u.get("username") for u in (meta.get("users") or []) if isinstance(u, dict) and u.get("username")]
        groups = [g.get("group_name") for g in (meta.get("groups") or []) if isinstance(g, dict) and g.get("group_name")]

        if mode == "inspect":
            return {
                "ok": True,
                "encrypted": encrypted,
                "has_db": has_db,
                "has_sys": has_sys,
                "users": users,
                "groups": groups,
                "created_at": manifest.get("created_at", ""),
                "components": manifest.get("components", []),
                "db_tables": manifest.get("db_tables", 0),
            }

        restored = []
        if mode in ("db_only", "db_and_sys"):
            if not has_db:
                raise RuntimeError("Cette archive ne contient pas de dump MariaDB.")
            r_db = restore_mariadb_from_gz(db_cfg, sql_path, tmp_dir=tmp, app_dir=app_dir)
            if not r_db.get("ok"):
                raise RuntimeError(r_db.get("error") or "Échec restauration MariaDB.")
            restored.append("MariaDB")

        if mode in ("sys_only", "db_and_sys"):
            if not has_sys:
                if mode == "sys_only":
                    raise RuntimeError("Cette archive ne contient pas de configurations système.")
            else:
                restored.extend(_restore_sys_dir(sys_root, app_dir=app_dir))

        return {"ok": True, "restored": restored, "users": users, "groups": groups}
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


# ==================== OFF-SITE SYNC (3-2-1 SSH / RSYNC) ====================

def _offsite_cfg_path(app_dir="/opt/samba-manager"):
    return os.path.join(app_dir, "config", OFFSITE_CFG_NAME)


def _ensure_offsite_ssh_key(app_dir="/opt/samba-manager"):
    cfg_dir = os.path.join(app_dir, "config")
    os.makedirs(cfg_dir, exist_ok=True)
    key_path = os.path.join(cfg_dir, OFFSITE_KEY_NAME)
    pub_path = key_path + ".pub"
    if not os.path.isfile(key_path) or not os.path.isfile(pub_path):
        if os.path.exists(key_path):
            try:
                os.unlink(key_path)
            except OSError:
                pass
        if os.path.exists(pub_path):
            try:
                os.unlink(pub_path)
            except OSError:
                pass
        _run(["ssh-keygen", "-t", "ed25519", "-N", "", "-C", "isrbox-offsite-backup", "-f", key_path], timeout=20)
        if os.path.isfile(key_path):
            os.chmod(key_path, 0o600)
        if os.path.isfile(pub_path):
            os.chmod(pub_path, 0o644)
    pub_txt = ""
    if os.path.isfile(pub_path):
        try:
            pub_txt = open(pub_path, "r", encoding="utf-8").read().strip()
        except Exception:
            pub_txt = ""
    return key_path, pub_txt


def get_offsite_config(app_dir="/opt/samba-manager"):
    p = _offsite_cfg_path(app_dir)
    default = {
        "enabled": False,
        "host": "",
        "port": 22,
        "user": "",
        "remote_path": "/backups/isrbox",
        "sync_mode": "system_only",  # 'system_only' or 'full'
        "auto_after_backup": True,
        "last_run": "",
        "last_ok": None,
        "last_msg": "",
    }
    if os.path.isfile(p):
        try:
            raw = json.load(open(p, "r", encoding="utf-8"))
            if isinstance(raw, dict):
                default.update(raw)
        except Exception:
            pass
    _, pub_txt = _ensure_offsite_ssh_key(app_dir)
    default["pub_key"] = pub_txt
    return default


def _validate_offsite_fields(cfg):
    host = str(cfg.get("host", "")).strip()
    user = str(cfg.get("user", "")).strip()
    port = int(cfg.get("port", 22) or 22)
    rpath = str(cfg.get("remote_path", "")).strip()
    mode = str(cfg.get("sync_mode", "system_only")).strip()
    if mode not in ("system_only", "full"):
        mode = "system_only"
    if port < 1 or port > 65535:
        raise RuntimeError("Port SSH invalide (1–65535).")
    if host and not re.match(r"^[a-zA-Z0-9._:-]{1,253}$", host):
        raise RuntimeError("Hôte SSH invalide.")
    if user and not re.match(r"^[a-zA-Z0-9._-]{1,64}$", user):
        raise RuntimeError("Utilisateur SSH invalide.")
    if rpath and ("\x00" in rpath or "\n" in rpath or "\r" in rpath or ".." in rpath.split("/")):
        raise RuntimeError("Chemin distant invalide.")
    return host, port, user, rpath or "/backups/isrbox", mode


def save_offsite_config(patch, app_dir="/opt/samba-manager"):
    cur = get_offsite_config(app_dir)
    enabled = bool(patch.get("enabled", cur.get("enabled", False)))
    host, port, user, rpath, mode = _validate_offsite_fields({**cur, **patch})
    if enabled and (not host or not user):
        raise RuntimeError("Veuillez renseigner l'hôte et l'utilisateur SSH pour activer la synchro hors-site.")
    cur.update({
        "enabled": enabled,
        "host": host,
        "port": port,
        "user": user,
        "remote_path": rpath,
        "sync_mode": mode,
        "auto_after_backup": bool(patch.get("auto_after_backup", cur.get("auto_after_backup", True))),
    })
    to_save = {k: v for k, v in cur.items() if k != "pub_key"}
    p = _offsite_cfg_path(app_dir)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w", encoding="utf-8") as f:
        json.dump(to_save, f, indent=2)
    os.chmod(p, 0o600)
    return get_offsite_config(app_dir)


def test_offsite_connection(app_dir="/opt/samba-manager"):
    cfg = get_offsite_config(app_dir)
    host, port, user, rpath, _ = _validate_offsite_fields(cfg)
    if not host or not user:
        raise RuntimeError("Configurez d'abord l'hôte et l'utilisateur SSH.")
    key_path, _ = _ensure_offsite_ssh_key(app_dir)
    remote_cmd = f"mkdir -p -- {shlex.quote(rpath)} && echo ISRBOX_SSH_OK"
    r = _run(
        [
            "ssh", "-i", key_path, "-p", str(port),
            "-o", "BatchMode=yes",
            "-o", "StrictHostKeyChecking=accept-new",
            "-o", "ConnectTimeout=10",
            f"{user}@{host}", remote_cmd,
        ],
        timeout=20,
    )
    if r.returncode != 0 or "ISRBOX_SSH_OK" not in (r.stdout or ""):
        err = (r.stderr or r.stdout or "Connexion SSH refusée").strip()[:240]
        return {"ok": False, "detail": err}
    return {"ok": True, "detail": f"Connexion SSH réussie vers {user}@{host}:{rpath}"}


def run_offsite_sync(bdir, app_dir="/opt/samba-manager"):
    cfg = get_offsite_config(app_dir)
    host, port, user, rpath, mode = _validate_offsite_fields(cfg)
    if not host or not user:
        return {"ok": False, "detail": "Configuration hors-site incomplète."}
    latest = os.path.join(bdir, "latest")
    if not os.path.isdir(latest):
        return {"ok": False, "detail": "Aucune sauvegarde locale trouvée à synchroniser."}

    src = os.path.join(latest, SYS_SUBDIR) if mode == "system_only" else latest
    if not os.path.isdir(src):
        src = latest
    key_path, _ = _ensure_offsite_ssh_key(app_dir)

    # Ensure remote directory exists first
    _run(
        [
            "ssh", "-i", key_path, "-p", str(port),
            "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=accept-new", "-o", "ConnectTimeout=10",
            f"{user}@{host}", f"mkdir -p -- {shlex.quote(rpath)}",
        ],
        timeout=20,
    )

    ssh_cmd = f"ssh -i {shlex.quote(key_path)} -p {port} -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15"
    r = _run(
        ["rsync", "-az", "--delete", "-e", ssh_cmd, f"{src}/", f"{user}@{host}:{rpath.rstrip('/')}/"],
        timeout=600,
    )
    now_s = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
    ok = (r.returncode == 0)
    msg = (
        f"Synchro {'SQL+Configs' if mode == 'system_only' else 'Complète'} OK vers {user}@{host}:{rpath}"
        if ok
        else ((r.stderr or r.stdout).strip()[:240] or f"rsync exit {r.returncode}")
    )
    p = _offsite_cfg_path(app_dir)
    to_save = {k: v for k, v in cfg.items() if k != "pub_key"}
    to_save.update({"last_run": now_s, "last_ok": ok, "last_msg": msg})
    try:
        with open(p, "w", encoding="utf-8") as f:
            json.dump(to_save, f, indent=2)
        os.chmod(p, 0o600)
    except Exception:
        pass
    return {"ok": ok, "detail": msg, "last_run": now_s}

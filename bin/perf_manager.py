#!/usr/bin/env python3
"""
IsrBox Performance & Server Auto-Tuning Manager.

Inspects and tunes MariaDB (InnoDB buffer pool & connection caches),
PHP OPcache, and Apache2 (KeepAlive, MPM workers, conditional HTTP/2)
safely with automatic config validation and rollback on failure.
"""
import glob
import os
import re
import shutil
import subprocess
import threading
import time

MARIADB_TUNING_PATH = "/etc/mysql/mariadb.conf.d/99-isrbox-tuning.cnf"
APACHE_CONF_AVAIL = "/etc/apache2/conf-available/isrbox-perf.conf"
APACHE_CONF_ENABLED = "/etc/apache2/conf-enabled/isrbox-perf.conf"
PHP_OPCACHE_FILENAME = "99-isrbox-opcache.ini"

_STATUS_CACHE_LOCK = threading.Lock()
_STATUS_CACHE = None
_STATUS_CACHE_TS = 0.0
_STATUS_CACHE_TTL = 15.0


def _run(cmd, timeout=30):
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, check=False)
    except Exception as e:
        return subprocess.CompletedProcess(cmd, 1, "", str(e))


def get_total_ram_mb():
    try:
        with open("/proc/meminfo", "r", encoding="utf-8") as f:
            for line in f:
                if line.startswith("MemTotal:"):
                    kb = int(line.split()[1])
                    return max(512, kb // 1024)
    except Exception:
        pass
    return 2048


def compute_recommended_profile(total_ram_mb=None):
    ram = int(total_ram_mb if total_ram_mb is not None else get_total_ram_mb())
    # 25% of RAM for InnoDB buffer pool, clamped 256M..2048M, multiple of 64M
    bp_raw = max(256, min(2048, int(ram * 0.25)))
    bp_mb = max(256, (bp_raw // 64) * 64)
    bp_instances = 2 if bp_mb >= 1024 else 1

    if ram < 2048:
        max_workers, start_srv, min_spare, max_spare = 40, 3, 3, 8
    elif ram < 4096:
        max_workers, start_srv, min_spare, max_spare = 75, 4, 4, 12
    elif ram < 8192:
        max_workers, start_srv, min_spare, max_spare = 120, 5, 5, 16
    else:
        max_workers, start_srv, min_spare, max_spare = 180, 6, 6, 20

    opcache_mb = 128 if ram >= 2048 else 64

    return {
        "total_ram_mb": ram,
        "innodb_buffer_pool_mb": bp_mb,
        "innodb_buffer_pool_instances": bp_instances,
        "innodb_flush_log_at_trx_commit": 2,
        "thread_cache_size": 32,
        "table_open_cache": 1024,
        "max_connections": 200,
        "tmp_table_size_mb": 64,
        "opcache_memory_mb": opcache_mb,
        "apache_max_workers": max_workers,
        "apache_start_servers": start_srv,
        "apache_min_spare": min_spare,
        "apache_max_spare": max_spare,
        "keepalive_timeout": 5,
        "max_keepalive_requests": 200,
    }


def render_mariadb_cnf(profile):
    return (
        "# Managed by IsrBox Performance Tuner\n"
        "[mysqld]\n"
        f"innodb_buffer_pool_size = {profile['innodb_buffer_pool_mb']}M\n"
        f"innodb_buffer_pool_instances = {profile['innodb_buffer_pool_instances']}\n"
        f"innodb_flush_log_at_trx_commit = {profile['innodb_flush_log_at_trx_commit']}\n"
        "innodb_flush_method = O_DIRECT\n"
        f"thread_cache_size = {profile['thread_cache_size']}\n"
        f"table_open_cache = {profile['table_open_cache']}\n"
        f"max_connections = {profile['max_connections']}\n"
        f"tmp_table_size = {profile['tmp_table_size_mb']}M\n"
        f"max_heap_table_size = {profile['tmp_table_size_mb']}M\n"
    )


def render_opcache_ini(profile):
    return (
        "; Managed by IsrBox Performance Tuner\n"
        "opcache.enable=1\n"
        f"opcache.memory_consumption={profile['opcache_memory_mb']}\n"
        "opcache.interned_strings_buffer=16\n"
        "opcache.max_accelerated_files=4000\n"
        "opcache.validate_timestamps=1\n"
        "opcache.revalidate_freq=10\n"
    )


def detect_apache_mpm():
    res = _run(["apache2ctl", "-M"], timeout=10)
    txt = (res.stdout or "") + "\n" + (res.stderr or "")
    mpm = "unknown"
    for name in ("mpm_event", "mpm_worker", "mpm_prefork"):
        if f"{name}_module" in txt:
            mpm = name
            break
    http2_loaded = "http2_module" in txt
    return mpm, http2_loaded


def render_apache_perf_conf(profile, mpm="mpm_prefork", enable_http2=False):
    lines = [
        "# Managed by IsrBox Performance Tuner",
        "KeepAlive On",
        f"MaxKeepAliveRequests {profile['max_keepalive_requests']}",
        f"KeepAliveTimeout {profile['keepalive_timeout']}",
        "",
        "<IfModule mpm_prefork_module>",
        f"    StartServers              {profile['apache_start_servers']}",
        f"    MinSpareServers           {profile['apache_min_spare']}",
        f"    MaxSpareServers           {profile['apache_max_spare']}",
        f"    MaxRequestWorkers         {profile['apache_max_workers']}",
        "    MaxConnectionsPerChild    4000",
        "</IfModule>",
    ]
    if enable_http2 and mpm in ("mpm_event", "mpm_worker"):
        lines.extend([
            "",
            "<IfModule http2_module>",
            "    Protocols h2 http/1.1",
            "</IfModule>",
        ])
    lines.append("")
    return "\n".join(lines)


def _find_php_conf_dirs():
    dirs = []
    for pat in ("/etc/php/*/apache2/conf.d", "/etc/php/*/fpm/conf.d"):
        for d in sorted(glob.glob(pat)):
            if os.path.isdir(d):
                dirs.append(d)
    return dirs


def invalidate_perf_status_cache():
    global _STATUS_CACHE, _STATUS_CACHE_TS
    with _STATUS_CACHE_LOCK:
        _STATUS_CACHE = None
        _STATUS_CACHE_TS = 0.0


def _collect_static_tuning_state():
    mpm, http2_loaded = detect_apache_mpm()
    php_dirs = _find_php_conf_dirs()
    opcache_files = [os.path.join(d, PHP_OPCACHE_FILENAME) for d in php_dirs if os.path.isfile(os.path.join(d, PHP_OPCACHE_FILENAME))]
    php_opcache_tuned = bool(opcache_files)
    # Also check if opcache is already enabled in php.ini/10-opcache.ini
    php_opcache_mod = bool(glob.glob("/etc/php/*/apache2/conf.d/*opcache*.ini") or glob.glob("/etc/php/*/fpm/conf.d/*opcache*.ini"))
    return {
        "mariadb_conf_present": os.path.isfile(MARIADB_TUNING_PATH),
        "php_opcache_tuned": php_opcache_tuned,
        "php_opcache_available": php_opcache_mod,
        "php_conf_dirs": php_dirs,
        "apache_tuned": os.path.isfile(APACHE_CONF_ENABLED) or os.path.islink(APACHE_CONF_ENABLED),
        "apache_mpm": mpm,
        "http2_loaded": http2_loaded,
    }


def _query_mariadb_live_metrics(conn):
    out = {
        "buffer_pool_mb": 0,
        "flush_trx_commit": None,
        "max_connections": 0,
        "thread_cache_size": 0,
        "table_open_cache": 0,
        "threads_connected": 0,
        "threads_running": 0,
        "buffer_hit_pct": None,
        "uptime_sec": 0,
        "questions": 0,
        "qps": 0.0,
    }
    if conn is None:
        return out
    try:
        with conn.cursor() as cur:
            cur.execute(
                "SHOW GLOBAL VARIABLES WHERE Variable_name IN ("
                "'innodb_buffer_pool_size','innodb_flush_log_at_trx_commit',"
                "'max_connections','thread_cache_size','table_open_cache')"
            )
            vmap = {str(r.get("Variable_name", "")).lower(): r.get("Value") for r in cur.fetchall()}
            out["buffer_pool_mb"] = round(int(vmap.get("innodb_buffer_pool_size") or 0) / (1024 * 1024))
            if vmap.get("innodb_flush_log_at_trx_commit") is not None:
                out["flush_trx_commit"] = int(vmap["innodb_flush_log_at_trx_commit"])
            out["max_connections"] = int(vmap.get("max_connections") or 0)
            out["thread_cache_size"] = int(vmap.get("thread_cache_size") or 0)
            out["table_open_cache"] = int(vmap.get("table_open_cache") or 0)

            cur.execute(
                "SHOW GLOBAL STATUS WHERE Variable_name IN ("
                "'Threads_connected','Threads_running','Questions','Uptime',"
                "'Innodb_buffer_pool_read_requests','Innodb_buffer_pool_reads')"
            )
            smap = {str(r.get("Variable_name", "")).lower(): r.get("Value") for r in cur.fetchall()}
            out["threads_connected"] = int(smap.get("threads_connected") or 0)
            out["threads_running"] = int(smap.get("threads_running") or 0)
            out["uptime_sec"] = int(smap.get("uptime") or 0)
            out["questions"] = int(smap.get("questions") or 0)
            if out["uptime_sec"] > 0:
                out["qps"] = round(out["questions"] / out["uptime_sec"], 2)
            req = int(smap.get("innodb_buffer_pool_read_requests") or 0)
            reads = int(smap.get("innodb_buffer_pool_reads") or 0)
            if req > 0:
                hit = max(0.0, min(100.0, (1.0 - (reads / float(req))) * 100.0))
                out["buffer_hit_pct"] = round(hit, 2)
    except Exception:
        pass
    return out


def get_server_perf_status(conn=None, use_cache=True):
    global _STATUS_CACHE, _STATUS_CACHE_TS
    now = time.monotonic()
    static = None
    if use_cache:
        with _STATUS_CACHE_LOCK:
            if _STATUS_CACHE is not None and (now - _STATUS_CACHE_TS) < _STATUS_CACHE_TTL:
                static = dict(_STATUS_CACHE)
    if static is None:
        static = _collect_static_tuning_state()
        with _STATUS_CACHE_LOCK:
            _STATUS_CACHE = dict(static)
            _STATUS_CACHE_TS = now

    ram_mb = get_total_ram_mb()
    rec = compute_recommended_profile(ram_mb)
    live_sql = _query_mariadb_live_metrics(conn)

    mariadb_tuned = bool(static["mariadb_conf_present"]) or (
        live_sql["buffer_pool_mb"] >= int(rec["innodb_buffer_pool_mb"] * 0.8)
        and live_sql["max_connections"] >= 150
    )
    opcache_tuned = bool(static["php_opcache_tuned"])
    apache_tuned = bool(static["apache_tuned"])

    return {
        "total_ram_mb": ram_mb,
        "recommended": rec,
        "mariadb": {
            **live_sql,
            "tuned": mariadb_tuned,
            "conf_present": bool(static["mariadb_conf_present"]),
        },
        "php_opcache": {
            "tuned": opcache_tuned,
            "available": bool(static["php_opcache_available"]),
            "conf_dirs_count": len(static["php_conf_dirs"]),
        },
        "apache": {
            "tuned": apache_tuned,
            "mpm": static["apache_mpm"],
            "http2_loaded": bool(static["http2_loaded"]),
        },
        "all_tuned": bool(mariadb_tuned and opcache_tuned and apache_tuned),
    }


def apply_server_tuning(conn=None):
    """Apply safe RAM-scaled tuning for MariaDB, PHP OPcache, and Apache2."""
    profile = compute_recommended_profile()
    results = {
        "mariadb": {"ok": False, "detail": ""},
        "php_opcache": {"ok": False, "detail": ""},
        "apache": {"ok": False, "detail": ""},
        "profile": profile,
    }

    # 1) MariaDB tuning with safe rollback
    mdb_dir = os.path.dirname(MARIADB_TUNING_PATH)
    if os.path.isdir(mdb_dir):
        backup = None
        if os.path.isfile(MARIADB_TUNING_PATH):
            try:
                with open(MARIADB_TUNING_PATH, "r", encoding="utf-8") as f:
                    backup = f.read()
            except Exception:
                backup = None
        try:
            with open(MARIADB_TUNING_PATH, "w", encoding="utf-8") as f:
                f.write(render_mariadb_cnf(profile))
            os.chmod(MARIADB_TUNING_PATH, 0o644)
            # Restart MariaDB cleanly; roll back if it refuses to start
            r_mdb = _run(["systemctl", "restart", "mariadb"], timeout=45)
            if r_mdb.returncode == 0:
                results["mariadb"] = {
                    "ok": True,
                    "detail": f"InnoDB {profile['innodb_buffer_pool_mb']}M, max_connections={profile['max_connections']}, flush=2",
                }
            else:
                if backup is not None:
                    with open(MARIADB_TUNING_PATH, "w", encoding="utf-8") as f:
                        f.write(backup)
                else:
                    try:
                        os.unlink(MARIADB_TUNING_PATH)
                    except OSError:
                        pass
                _run(["systemctl", "restart", "mariadb"], timeout=30)
                results["mariadb"] = {
                    "ok": False,
                    "detail": f"Rollback MariaDB: {(r_mdb.stderr or r_mdb.stdout).strip()[:200]}",
                }
        except Exception as e:
            results["mariadb"] = {"ok": False, "detail": str(e)}
    else:
        results["mariadb"] = {"ok": False, "detail": f"{mdb_dir} introuvable"}

    # 2) PHP OPcache tuning
    php_dirs = _find_php_conf_dirs()
    if php_dirs:
        written = []
        try:
            ini_txt = render_opcache_ini(profile)
            for d in php_dirs:
                p = os.path.join(d, PHP_OPCACHE_FILENAME)
                with open(p, "w", encoding="utf-8") as f:
                    f.write(ini_txt)
                os.chmod(p, 0o644)
                written.append(p)
            results["php_opcache"] = {
                "ok": True,
                "detail": f"OPcache {profile['opcache_memory_mb']}M ({len(written)} SAPI)",
            }
        except Exception as e:
            results["php_opcache"] = {"ok": False, "detail": str(e)}
    else:
        results["php_opcache"] = {"ok": False, "detail": "Répertoire conf.d PHP introuvable"}

    # 3) Apache2 KeepAlive, MPM workers & conditional HTTP/2 (validated via configtest)
    if os.path.isdir(os.path.dirname(APACHE_CONF_AVAIL)):
        mpm, http2_loaded = detect_apache_mpm()
        enable_h2 = False
        if mpm in ("mpm_event", "mpm_worker"):
            if not http2_loaded:
                r_h2 = _run(["a2enmod", "http2"], timeout=15)
                if r_h2.returncode == 0:
                    enable_h2 = True
            else:
                enable_h2 = True

        backup_ap = None
        if os.path.isfile(APACHE_CONF_AVAIL):
            try:
                with open(APACHE_CONF_AVAIL, "r", encoding="utf-8") as f:
                    backup_ap = f.read()
            except Exception:
                backup_ap = None
        try:
            with open(APACHE_CONF_AVAIL, "w", encoding="utf-8") as f:
                f.write(render_apache_perf_conf(profile, mpm=mpm, enable_http2=enable_h2))
            os.chmod(APACHE_CONF_AVAIL, 0o644)
            _run(["a2enconf", "isrbox-perf"], timeout=15)
            chk = _run(["apache2ctl", "configtest"], timeout=15)
            if chk.returncode == 0:
                rel = _run(["systemctl", "reload", "apache2"], timeout=25)
                if rel.returncode == 0:
                    results["apache"] = {
                        "ok": True,
                        "detail": f"KeepAlive On, MaxWorkers={profile['apache_max_workers']} ({mpm})" + (" + HTTP/2" if enable_h2 else ""),
                    }
                else:
                    results["apache"] = {
                        "ok": False,
                        "detail": f"Reload Apache échoué: {(rel.stderr or rel.stdout).strip()[:200]}",
                    }
            else:
                _run(["a2disconf", "isrbox-perf"], timeout=15)
                if backup_ap is not None:
                    with open(APACHE_CONF_AVAIL, "w", encoding="utf-8") as f:
                        f.write(backup_ap)
                else:
                    try:
                        os.unlink(APACHE_CONF_AVAIL)
                    except OSError:
                        pass
                results["apache"] = {
                    "ok": False,
                    "detail": f"Rollback Apache configtest: {(chk.stderr or chk.stdout).strip()[:200]}",
                }
        except Exception as e:
            results["apache"] = {"ok": False, "detail": str(e)}
    else:
        results["apache"] = {"ok": False, "detail": "Apache2 conf-available introuvable"}

    invalidate_perf_status_cache()
    ok_all = results["mariadb"]["ok"] and results["php_opcache"]["ok"] and results["apache"]["ok"]
    results["ok"] = ok_all
    return results

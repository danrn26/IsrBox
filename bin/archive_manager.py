#!/usr/bin/env python3
"""
IsrBox Archive & Compression Engine
Supports inspection, preview, extraction, creation, modification, integrity testing,
and format conversion for ZIP, 7Z, TAR, TAR.GZ, TAR.BZ2, TAR.XZ, TAR.ZST, RAR,
and single-file GZ/BZ2/XZ/ZST archives with strict Zip-Slip, symlink, and zip-bomb guards.
"""
import base64
import bz2
import fnmatch
import gzip
import hashlib
import io
import lzma
import mimetypes
import os
import posixpath
import re
import shutil
import stat
import subprocess
import tarfile
import tempfile
import time
import zipfile
from datetime import datetime, timezone

MAX_ENTRIES = 25000
MAX_EXTRACT_BYTES = 4 * 1024 * 1024 * 1024  # 4 GiB safety cap
MAX_PREVIEW_TEXT_BYTES = 1024 * 1024        # 1 MiB text preview
MAX_PREVIEW_IMAGE_BYTES = 8 * 1024 * 1024   # 8 MiB image preview
OPTIONAL_APT_PKGS = ("p7zip-full", "zip", "unzip", "zstd")

TEXT_EXTS = {
    "txt", "md", "markdown", "log", "csv", "tsv", "json", "xml", "yaml", "yml",
    "ini", "cfg", "conf", "toml", "env", "sh", "bash", "zsh", "py", "js", "ts",
    "jsx", "tsx", "php", "html", "htm", "css", "scss", "less", "sql", "c", "h",
    "cpp", "hpp", "java", "go", "rs", "rb", "pl", "lua", "r", "dockerfile",
    "makefile", "gitignore", "htaccess", "svg", "xhtml", "opf", "ncx"
}
IMAGE_EXTS = {"png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "svg"}

LEVEL_MAP = {
    "store": 0,
    "fast": 1,
    "normal": 6,
    "max": 9,
}


def _find_7z():
    for name in ("7z", "7zz", "7za"):
        p = shutil.which(name)
        if p:
            return p
    return None


def _find_unrar():
    for name in ("unrar", "unrar-free"):
        p = shutil.which(name)
        if p:
            return p
    return None


def archive_status():
    bin_7z = _find_7z()
    bin_zip = shutil.which("zip")
    bin_unzip = shutil.which("unzip")
    bin_zstd = shutil.which("zstd")
    bin_unrar = _find_unrar()
    bin_bsdtar = shutil.which("bsdtar")

    read_formats = ["zip", "tar", "tar.gz", "tar.bz2", "tar.xz", "gz", "bz2", "xz"]
    write_formats = ["zip", "tar.gz", "tar.xz", "tar.bz2", "tar"]
    if bin_7z:
        read_formats.extend(["7z", "rar"])
        write_formats.append("7z")
    elif bin_unrar or bin_bsdtar:
        read_formats.append("rar")
    if bin_zstd:
        read_formats.extend(["tar.zst", "zst"])
        write_formats.append("tar.zst")

    missing_optional = []
    if not bin_7z:
        missing_optional.append("p7zip-full")
    if not bin_zip:
        missing_optional.append("zip")
    if not bin_unzip:
        missing_optional.append("unzip")
    if not bin_zstd:
        missing_optional.append("zstd")

    return {
        "ok": True,
        "ready": True,
        "tools": {
            "7z": bool(bin_7z),
            "zip": bool(bin_zip),
            "unzip": bool(bin_unzip),
            "zstd": bool(bin_zstd),
            "unrar": bool(bin_unrar),
            "bsdtar": bool(bin_bsdtar),
        },
        "full_codecs": len(missing_optional) == 0,
        "missing_optional": missing_optional,
        "read_formats": read_formats,
        "write_formats": write_formats,
        "aes_zip_create": bool(bin_7z or bin_zip),
    }


def archive_install_tools():
    env = os.environ.copy()
    env["DEBIAN_FRONTEND"] = "noninteractive"
    subprocess.run(["apt-get", "update", "-qq"], env=env, capture_output=True, text=True, timeout=180)
    r_ins = subprocess.run(
        ["apt-get", "install", "-y", "-qq", *OPTIONAL_APT_PKGS],
        env=env, capture_output=True, text=True, timeout=300
    )
    if r_ins.returncode != 0:
        err = (r_ins.stderr or r_ins.stdout or "apt-get install failed").strip()
        raise RuntimeError(f"Archive codec installation failed: {err[:600]}")
    return archive_status()


def detect_format(filepath, filename_hint=None):
    name = (filename_hint or os.path.basename(filepath or "")).lower().strip()
    if name.endswith(".tar.gz") or name.endswith(".tgz"):
        return "tar.gz"
    if name.endswith(".tar.bz2") or name.endswith(".tbz2") or name.endswith(".tbz"):
        return "tar.bz2"
    if name.endswith(".tar.xz") or name.endswith(".txz"):
        return "tar.xz"
    if name.endswith(".tar.zst") or name.endswith(".tzst"):
        return "tar.zst"
    if name.endswith(".zip") or name.endswith(".jar") or name.endswith(".apk") or name.endswith(".cbz"):
        return "zip"
    if name.endswith(".7z"):
        return "7z"
    if name.endswith(".rar") or name.endswith(".cbr"):
        return "rar"
    if name.endswith(".tar"):
        return "tar"
    if name.endswith(".gz"):
        return "gz"
    if name.endswith(".bz2"):
        return "bz2"
    if name.endswith(".xz"):
        return "xz"
    if name.endswith(".zst"):
        return "zst"

    # Magic bytes fallback
    if filepath and os.path.isfile(filepath):
        try:
            with open(filepath, "rb") as f:
                head = f.read(16)
            if head.startswith(b"PK\x03\x04") or head.startswith(b"PK\x05\x06"):
                return "zip"
            if head.startswith(b"7z\xbc\xaf\x27\x1c"):
                return "7z"
            if head.startswith(b"Rar!\x1a\x07"):
                return "rar"
            if head.startswith(b"\x1f\x8b"):
                return "tar.gz" if _is_tar_stream(filepath, "gz") else "gz"
            if head.startswith(b"BZh"):
                return "tar.bz2" if _is_tar_stream(filepath, "bz2") else "bz2"
            if head.startswith(b"\xfd7zXZ\x00"):
                return "tar.xz" if _is_tar_stream(filepath, "xz") else "xz"
            if head.startswith(b"\x28\xb5\x2f\xfd"):
                return "zst"
        except OSError:
            pass
    raise RuntimeError(f"Unsupported or unrecognized archive format: {name or filepath}")


def _is_tar_stream(filepath, kind):
    try:
        mode = {"gz": "r:gz", "bz2": "r:bz2", "xz": "r:xz"}.get(kind, "r:*")
        with tarfile.open(filepath, mode) as tf:
            tf.next()
        return True
    except Exception:
        return False


def _sanitize_arc_path(raw_path):
    """Normalize an archive entry path and reject traversal/absolute/null attacks."""
    if not raw_path or "\x00" in raw_path:
        return None
    s = str(raw_path).replace("\\", "/").strip()
    # Strip leading ./ or /
    while s.startswith("./"):
        s = s[2:]
    if s.startswith("/"):
        s = s.lstrip("/")
    # Reject Windows drive letters like C:
    if re.match(r"^[a-zA-Z]:", s):
        return None
    parts = []
    for part in s.split("/"):
        if part in ("", "."):
            continue
        if part == "..":
            return None
        parts.append(part)
    if not parts:
        return None
    return "/".join(parts)


def _safe_7z_entry_arg(p):
    """Ensure a 7z entry argument cannot be interpreted as a CLI flag (-...) or listfile (@...)."""
    s = _sanitize_arc_path(p)
    if not s or s[0] in ("-", "@") or any(ch in s for ch in ("\r", "\n", "\x00")):
        return None
    return s


def _safe_dest_path(dest_root, rel_norm):
    root_real = os.path.realpath(dest_root)
    candidate = os.path.normpath(os.path.join(root_real, rel_norm))
    if candidate != root_real and not candidate.startswith(root_real + os.sep):
        raise RuntimeError(f"Blocked unsafe archive path traversal: {rel_norm}")
    # Ensure no existing parent OR final component is a symlink escaping root_real
    cur = root_real
    for comp in rel_norm.split("/"):
        cur = os.path.join(cur, comp)
        if os.path.islink(cur):
            raise RuntimeError(f"Blocked symlink traversal in destination: {rel_norm}")
    return candidate


def _resolve_collision(dst_path, policy="overwrite"):
    if not os.path.exists(dst_path):
        return dst_path, False
    if policy == "skip":
        return None, True
    if policy == "rename":
        base_dir = os.path.dirname(dst_path)
        fname = os.path.basename(dst_path)
        stem, ext = os.path.splitext(fname)
        for i in range(1, 10000):
            cand = os.path.join(base_dir, f"{stem} ({i}){ext}")
            if not os.path.exists(cand):
                return cand, False
        raise RuntimeError(f"Too many filename collisions for {fname}")
    # Default: overwrite
    return dst_path, False


def _file_sha256(filepath, max_bytes=256 * 1024 * 1024):
    try:
        if os.path.getsize(filepath) > max_bytes:
            return ""
        h = hashlib.sha256()
        with open(filepath, "rb") as f:
            while True:
                chunk = f.read(1024 * 1024)
                if not chunk:
                    break
                h.update(chunk)
        return h.hexdigest()
    except OSError:
        return ""


def _fmt_iso_ts(ts):
    if not ts:
        return ""
    try:
        return datetime.fromtimestamp(float(ts), tz=timezone.utc).strftime("%Y-%m-%d %H:%M")
    except Exception:
        return ""


def _zip_date_str(dt_tuple):
    try:
        y, mo, d, h, mi, _ = dt_tuple
        return f"{y:04d}-{mo:02d}-{d:02d} {h:02d}:{mi:02d}"
    except Exception:
        return ""


def _single_inner_name(filepath, fmt, filename_hint=None):
    base = os.path.basename(filename_hint or filepath)
    suffix = "." + fmt
    if base.lower().endswith(suffix):
        inner = base[:-len(suffix)]
        if inner:
            return inner
    return base + ".out"


def _parse_7z_slt(stdout_text):
    """Parse `7z l -slt` output into structured entry dicts."""
    entries = []
    # Blocks start after '----------' separator
    marker = "----------"
    idx = stdout_text.find(marker)
    if idx == -1:
        return entries
    body = stdout_text[idx + len(marker):]
    blocks = re.split(r"\r?\n\r?\n+", body.strip())
    for blk in blocks:
        kv = {}
        for line in blk.splitlines():
            if " = " in line:
                k, v = line.split(" = ", 1)
                kv[k.strip()] = v.strip()
        raw_p = kv.get("Path", "")
        norm_p = _sanitize_arc_path(raw_p)
        if not norm_p:
            continue
        attrs = kv.get("Attributes", "")
        is_dir = (kv.get("Folder", "") == "+") or ("D" in attrs)
        try:
            size = int(kv.get("Size", "0") or 0)
        except ValueError:
            size = 0
        try:
            packed = int(kv.get("Packed Size", "0") or 0)
        except ValueError:
            packed = 0
        mtime = kv.get("Modified", "")[:16]
        encrypted = kv.get("Encrypted", "-") == "+"
        method = kv.get("Method", "")
        crc = kv.get("CRC", "")
        entries.append({
            "path": norm_p,
            "raw_path": raw_p,
            "name": posixpath.basename(norm_p),
            "is_dir": is_dir,
            "size": 0 if is_dir else size,
            "compressed_size": 0 if is_dir else packed,
            "mtime": mtime,
            "encrypted": encrypted,
            "method": method,
            "crc": crc,
        })
    return entries


def _run_7z(args, password="", timeout=300):
    bin_7z = _find_7z()
    if not bin_7z:
        raise RuntimeError("7z (p7zip-full) is not installed on this server.")
    pwd_arg = f"-p{password}" if password else "-p"
    args_list = list(args)
    if "--" in args_list:
        sep_idx = args_list.index("--")
        cmd = [bin_7z, *args_list[:sep_idx], pwd_arg, "--", *args_list[sep_idx + 1:]]
    else:
        cmd = [bin_7z, *args_list, pwd_arg]
    return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)


def _finalize_listing(filepath, fmt, entries, filename_hint=None):
    file_size = os.path.getsize(filepath) if os.path.isfile(filepath) else 0
    file_count = sum(1 for e in entries if not e["is_dir"])
    dir_count = sum(1 for e in entries if e["is_dir"])
    total_size = sum(int(e.get("size", 0)) for e in entries if not e["is_dir"])
    packed_sum = sum(int(e.get("compressed_size", 0)) for e in entries if not e["is_dir"])
    eff_packed = packed_sum if packed_sum > 0 else file_size
    ratio_pct = round((1.0 - (file_size / total_size)) * 100.0, 1) if total_size > 0 else 0.0
    encrypted = any(e.get("encrypted") for e in entries)
    can_modify = fmt in ("zip", "7z") and (fmt == "zip" or bool(_find_7z()))

    # Sort directories first, then path alphabetically
    entries.sort(key=lambda e: (not e["is_dir"], e["path"].lower()))

    return {
        "ok": True,
        "name": filename_hint or os.path.basename(filepath),
        "format": fmt,
        "archive_size": file_size,
        "total_size": total_size,
        "packed_size": eff_packed,
        "ratio_pct": ratio_pct,
        "file_count": file_count,
        "dir_count": dir_count,
        "encrypted": encrypted,
        "can_modify": can_modify,
        "sha256": _file_sha256(filepath) if file_size <= 20 * 1024 * 1024 else "",
        "entries": entries[:MAX_ENTRIES],
        "truncated": len(entries) > MAX_ENTRIES,
    }


def archive_list(filepath, password="", filename_hint=None):
    fmt = detect_format(filepath, filename_hint=filename_hint)
    entries = []

    if fmt == "zip":
        try:
            with zipfile.ZipFile(filepath, "r") as zf:
                for info in zf.infolist():
                    norm_p = _sanitize_arc_path(info.filename)
                    if not norm_p:
                        continue
                    is_dir = info.is_dir() or info.filename.endswith("/")
                    entries.append({
                        "path": norm_p,
                        "name": posixpath.basename(norm_p),
                        "is_dir": is_dir,
                        "size": 0 if is_dir else int(info.file_size),
                        "compressed_size": 0 if is_dir else int(info.compress_size),
                        "mtime": _zip_date_str(info.date_time),
                        "encrypted": bool(info.flag_bits & 0x1),
                        "method": {0: "Store", 8: "Deflate", 12: "BZip2", 14: "LZMA", 99: "AES"}.get(info.compress_type, str(info.compress_type)),
                        "crc": f"{info.CRC:08X}" if info.CRC else "",
                    })
            return _finalize_listing(filepath, fmt, entries, filename_hint=filename_hint)
        except zipfile.BadZipFile:
            if _find_7z():
                pass  # fallback to 7z below
            else:
                raise RuntimeError("Invalid or corrupted ZIP archive.")

    if fmt in ("tar", "tar.gz", "tar.bz2", "tar.xz"):
        mode_map = {"tar": "r:", "tar.gz": "r:gz", "tar.bz2": "r:bz2", "tar.xz": "r:xz"}
        with tarfile.open(filepath, mode_map[fmt]) as tf:
            for m in tf.getmembers():
                if m.issym() or m.islnk():
                    continue
                norm_p = _sanitize_arc_path(m.name)
                if not norm_p:
                    continue
                is_dir = m.isdir()
                entries.append({
                    "path": norm_p,
                    "name": posixpath.basename(norm_p),
                    "is_dir": is_dir,
                    "size": 0 if is_dir else int(m.size),
                    "compressed_size": 0,
                    "mtime": _fmt_iso_ts(m.mtime),
                    "encrypted": False,
                    "method": fmt.upper(),
                    "crc": "",
                })
        return _finalize_listing(filepath, fmt, entries, filename_hint=filename_hint)

    if fmt == "tar.zst":
        if not shutil.which("zstd"):
            raise RuntimeError("zstd is not installed on this server.")
        proc = subprocess.Popen(["zstd", "-dc", filepath], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        try:
            with tarfile.open(fileobj=proc.stdout, mode="r|*") as tf:
                for m in tf:
                    if m.issym() or m.islnk():
                        continue
                    norm_p = _sanitize_arc_path(m.name)
                    if not norm_p:
                        continue
                    is_dir = m.isdir()
                    entries.append({
                        "path": norm_p,
                        "name": posixpath.basename(norm_p),
                        "is_dir": is_dir,
                        "size": 0 if is_dir else int(m.size),
                        "compressed_size": 0,
                        "mtime": _fmt_iso_ts(m.mtime),
                        "encrypted": False,
                        "method": "ZSTD",
                        "crc": "",
                    })
        finally:
            if proc.stdout:
                proc.stdout.close()
            proc.wait(timeout=30)
        return _finalize_listing(filepath, fmt, entries, filename_hint=filename_hint)

    if fmt in ("gz", "bz2", "xz", "zst"):
        inner = _single_inner_name(filepath, fmt, filename_hint=filename_hint)
        st = os.stat(filepath)
        entries.append({
            "path": inner,
            "name": inner,
            "is_dir": False,
            "size": int(st.st_size),
            "compressed_size": int(st.st_size),
            "mtime": _fmt_iso_ts(st.st_mtime),
            "encrypted": False,
            "method": fmt.upper(),
            "crc": "",
        })
        return _finalize_listing(filepath, fmt, entries, filename_hint=filename_hint)

    if fmt in ("7z", "rar", "zip"):
        res = _run_7z(["l", "-slt", "-sccUTF-8", filepath], password=password)
        combined = (res.stdout or "") + "\n" + (res.stderr or "")
        if res.returncode != 0:
            if re.search(r"Wrong password|Cannot open encrypted|Enter password", combined, re.I):
                return {
                    "ok": True,
                    "needs_password": True,
                    "encrypted": True,
                    "name": filename_hint or os.path.basename(filepath),
                    "format": fmt,
                    "archive_size": os.path.getsize(filepath),
                    "entries": [],
                    "file_count": 0,
                    "dir_count": 0,
                    "total_size": 0,
                    "ratio_pct": 0.0,
                    "can_modify": fmt in ("zip", "7z"),
                }
            raise RuntimeError(f"Failed to read {fmt.upper()} archive: {combined.strip()[:400]}")
        entries = _parse_7z_slt(res.stdout or "")
        return _finalize_listing(filepath, fmt, entries, filename_hint=filename_hint)

    raise RuntimeError(f"Unsupported archive format: {fmt}")


def _read_entry_bytes(filepath, entry_path, password="", max_bytes=MAX_PREVIEW_IMAGE_BYTES, filename_hint=None):
    norm_target = _sanitize_arc_path(entry_path)
    if not norm_target:
        raise RuntimeError("Invalid archive entry path.")
    fmt = detect_format(filepath, filename_hint=filename_hint)

    if fmt == "zip":
        with zipfile.ZipFile(filepath, "r") as zf:
            match_info = None
            for info in zf.infolist():
                if _sanitize_arc_path(info.filename) == norm_target and not info.is_dir():
                    match_info = info
                    break
            if not match_info:
                raise RuntimeError(f"Entry not found in archive: {norm_target}")
            if match_info.file_size > max_bytes:
                raise RuntimeError(f"File exceeds preview size limit ({max_bytes // (1024 * 1024)} MB).")
            is_enc = bool(match_info.flag_bits & 0x1)
            if not is_enc:
                with zf.open(match_info, "r") as zstream:
                    data = zstream.read(max_bytes + 1)
                if len(data) > max_bytes:
                    raise RuntimeError(f"File exceeds preview size limit ({max_bytes // (1024 * 1024)} MB).")
                return data
            # Try Python zipfile first for ZipCrypto; fallback to 7z for AES-256
            if password:
                try:
                    with zf.open(match_info, "r", pwd=password.encode("utf-8")) as zstream:
                        data = zstream.read(max_bytes + 1)
                    if len(data) > max_bytes:
                        raise RuntimeError(f"File exceeds preview size limit ({max_bytes // (1024 * 1024)} MB).")
                    return data
                except (RuntimeError, NotImplementedError):
                    pass
            if _find_7z():
                return _extract_single_7z_bytes(filepath, match_info.filename, password=password, max_bytes=max_bytes)
            if not password:
                raise RuntimeError("PASSWORD_REQUIRED")
            raise RuntimeError("Wrong password or AES-encrypted ZIP requires p7zip-full.")

    if fmt in ("tar", "tar.gz", "tar.bz2", "tar.xz"):
        mode_map = {"tar": "r:", "tar.gz": "r:gz", "tar.bz2": "r:bz2", "tar.xz": "r:xz"}
        with tarfile.open(filepath, mode_map[fmt]) as tf:
            for m in tf:
                if not m.isfile():
                    continue
                if _sanitize_arc_path(m.name) == norm_target:
                    if m.size > max_bytes:
                        raise RuntimeError(f"File exceeds preview size limit ({max_bytes // (1024 * 1024)} MB).")
                    f = tf.extractfile(m)
                    if not f:
                        return b""
                    data = f.read(max_bytes + 1)
                    if len(data) > max_bytes:
                        raise RuntimeError(f"File exceeds preview size limit ({max_bytes // (1024 * 1024)} MB).")
                    return data
        raise RuntimeError(f"Entry not found in archive: {norm_target}")

    if fmt == "tar.zst":
        if not shutil.which("zstd"):
            raise RuntimeError("zstd is not installed.")
        proc = subprocess.Popen(["zstd", "-dc", "--", filepath], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        try:
            with tarfile.open(fileobj=proc.stdout, mode="r|*") as tf:
                for m in tf:
                    if not m.isfile():
                        continue
                    if _sanitize_arc_path(m.name) == norm_target:
                        if m.size > max_bytes:
                            raise RuntimeError(f"File exceeds preview size limit ({max_bytes // (1024 * 1024)} MB).")
                        f = tf.extractfile(m)
                        if not f:
                            return b""
                        data = f.read(max_bytes + 1)
                        if len(data) > max_bytes:
                            raise RuntimeError(f"File exceeds preview size limit ({max_bytes // (1024 * 1024)} MB).")
                        return data
        finally:
            if proc.stdout:
                proc.stdout.close()
            try:
                proc.terminate()
                proc.wait(timeout=5)
            except Exception:
                proc.kill()
        raise RuntimeError(f"Entry not found in archive: {norm_target}")

    if fmt in ("gz", "bz2", "xz", "zst"):
        if fmt == "gz":
            with gzip.open(filepath, "rb") as f:
                data = f.read(max_bytes + 1)
        elif fmt == "bz2":
            with bz2.open(filepath, "rb") as f:
                data = f.read(max_bytes + 1)
        elif fmt == "xz":
            with lzma.open(filepath, "rb") as f:
                data = f.read(max_bytes + 1)
        else:
            if not shutil.which("zstd"):
                raise RuntimeError("zstd is not installed.")
            proc = subprocess.Popen(["zstd", "-dc", "--", filepath], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            try:
                data = proc.stdout.read(max_bytes + 1) if proc.stdout else b""
                if len(data) > max_bytes:
                    proc.kill()
                    raise RuntimeError(f"File exceeds preview size limit ({max_bytes // (1024 * 1024)} MB).")
                _, err_b = proc.communicate(timeout=30)
                if proc.returncode != 0:
                    raise RuntimeError("Failed to decompress zstd stream.")
            finally:
                if proc.poll() is None:
                    proc.kill()
        if len(data) > max_bytes:
            raise RuntimeError(f"File exceeds preview size limit ({max_bytes // (1024 * 1024)} MB).")
        return data

    if fmt in ("7z", "rar"):
        return _extract_single_7z_bytes(filepath, norm_target, password=password, max_bytes=max_bytes)

    raise RuntimeError(f"Preview not supported for {fmt}")


def _extract_single_7z_bytes(filepath, target_path, password="", max_bytes=MAX_PREVIEW_IMAGE_BYTES):
    bin_7z = _find_7z()
    if not bin_7z:
        raise RuntimeError("7z (p7zip-full) is required for this archive.")
    safe_target = _safe_7z_entry_arg(target_path)
    if not safe_target:
        raise RuntimeError("Unsafe archive entry path.")
    pwd_arg = f"-p{password}" if password else "-p"
    cmd = [bin_7z, "x", "-so", "-y", pwd_arg, "--", filepath, safe_target]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    buf = bytearray()
    try:
        while True:
            chunk = proc.stdout.read(65536) if proc.stdout else b""
            if not chunk:
                break
            buf.extend(chunk)
            if len(buf) > max_bytes:
                proc.kill()
                raise RuntimeError(f"File exceeds preview size limit ({max_bytes // (1024 * 1024)} MB).")
        _, err_b = proc.communicate(timeout=60)
        if proc.returncode != 0:
            err = (err_b or b"").decode("utf-8", errors="replace")
            if re.search(r"Wrong password|Cannot open encrypted|Data Error in encrypted", err, re.I):
                raise RuntimeError("PASSWORD_REQUIRED")
            raise RuntimeError(f"Failed to read entry: {err.strip()[:300]}")
        return bytes(buf)
    finally:
        if proc.poll() is None:
            proc.kill()


def archive_preview_entry(filepath, entry_path, password="", filename_hint=None):
    norm_target = _sanitize_arc_path(entry_path)
    if not norm_target:
        raise RuntimeError("Invalid entry path.")
    name = posixpath.basename(norm_target)
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""

    if ext in IMAGE_EXTS:
        data = _read_entry_bytes(filepath, norm_target, password=password, max_bytes=MAX_PREVIEW_IMAGE_BYTES, filename_hint=filename_hint)
        mime = mimetypes.guess_type(name)[0] or ("image/svg+xml" if ext == "svg" else "image/png")
        return {
            "ok": True,
            "kind": "image",
            "name": name,
            "path": norm_target,
            "mime": mime,
            "size": len(data),
            "data_uri": f"data:{mime};base64,{base64.b64encode(data).decode('ascii')}",
        }

    data = _read_entry_bytes(filepath, norm_target, password=password, max_bytes=MAX_PREVIEW_TEXT_BYTES, filename_hint=filename_hint)
    # Detect binary vs text (null bytes check)
    is_text = (ext in TEXT_EXTS) or (b"\x00" not in data[:4096])
    if is_text:
        try:
            text = data.decode("utf-8")
        except UnicodeDecodeError:
            text = data.decode("latin-1", errors="replace")
        truncated = len(text) > 180000
        return {
            "ok": True,
            "kind": "text",
            "name": name,
            "path": norm_target,
            "ext": ext,
            "size": len(data),
            "truncated": truncated,
            "content": text[:180000],
        }
    return {
        "ok": True,
        "kind": "binary",
        "name": name,
        "path": norm_target,
        "ext": ext,
        "size": len(data),
    }


def archive_extract_single_to_file(filepath, entry_path, out_file_path, password="", filename_hint=None):
    """Extract one single entry cleanly to a temp file (for direct PC download)."""
    norm_target = _sanitize_arc_path(entry_path)
    if not norm_target:
        raise RuntimeError("Invalid entry path.")
    fmt = detect_format(filepath, filename_hint=filename_hint)
    max_single = 512 * 1024 * 1024  # 512 MB direct download cap

    if fmt == "zip":
        with zipfile.ZipFile(filepath, "r") as zf:
            match_info = None
            for info in zf.infolist():
                if _sanitize_arc_path(info.filename) == norm_target and not info.is_dir():
                    match_info = info
                    break
            if not match_info:
                raise RuntimeError("Entry not found.")
            if match_info.file_size > max_single:
                raise RuntimeError("Entry exceeds 512 MB direct download limit. Extract to a folder instead.")
            is_enc = bool(match_info.flag_bits & 0x1)
            if is_enc and _find_7z():
                data = _extract_single_7z_bytes(filepath, match_info.filename, password=password, max_bytes=max_single)
                with open(out_file_path, "wb") as out:
                    out.write(data)
                return posixpath.basename(norm_target)
            pwd_b = password.encode("utf-8") if (is_enc and password) else None
            with zf.open(match_info, "r", pwd=pwd_b) as src, open(out_file_path, "wb") as out:
                shutil.copyfileobj(src, out, length=65536)
            return posixpath.basename(norm_target)

    if fmt in ("tar", "tar.gz", "tar.bz2", "tar.xz"):
        mode_map = {"tar": "r:", "tar.gz": "r:gz", "tar.bz2": "r:bz2", "tar.xz": "r:xz"}
        with tarfile.open(filepath, mode_map[fmt]) as tf:
            for m in tf.getmembers():
                if m.isfile() and _sanitize_arc_path(m.name) == norm_target:
                    if m.size > max_single:
                        raise RuntimeError("Entry exceeds 512 MB direct download limit.")
                    with tf.extractfile(m) as src, open(out_file_path, "wb") as out:
                        shutil.copyfileobj(src, out, length=65536)
                    return posixpath.basename(norm_target)
        raise RuntimeError("Entry not found.")

    data = _read_entry_bytes(filepath, norm_target, password=password, max_bytes=max_single, filename_hint=filename_hint)
    with open(out_file_path, "wb") as out:
        out.write(data)
    return posixpath.basename(norm_target)


def _matches_selection(norm_path, selected_set):
    if not selected_set:
        return True
    if norm_path in selected_set:
        return True
    for sel in selected_set:
        if norm_path.startswith(sel + "/"):
            return True
    return False


def archive_extract(
    filepath,
    dest_dir,
    selected_paths=None,
    password="",
    overwrite_policy="overwrite",
    flatten=False,
    filename_hint=None,
):
    """
    Safely extract all or selected entries from an archive into `dest_dir`.
    Designed to run inside `run_as_user_task` so Samba ownership & disk quotas are enforced.
    """
    fmt = detect_format(filepath, filename_hint=filename_hint)
    os.makedirs(dest_dir, exist_ok=True)
    selected_set = set()
    if selected_paths:
        for p in selected_paths:
            sp = _sanitize_arc_path(p)
            if sp:
                selected_set.add(sp)

    extracted_files = 0
    extracted_dirs = 0
    skipped = 0
    total_bytes = 0
    t0 = time.monotonic()

    def _target_for(norm_p):
        rel = posixpath.basename(norm_p) if flatten else norm_p
        return _safe_dest_path(dest_dir, rel)

    def _copy_stream_guarded(src_f, dst_file):
        nonlocal total_bytes
        parent = os.path.dirname(dst_file)
        if parent:
            os.makedirs(parent, exist_ok=True)
        if os.path.islink(dst_file):
            raise RuntimeError(f"Blocked symlink overwrite: {dst_file}")
        flags = os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, "O_NOFOLLOW", 0)
        fd = os.open(dst_file, flags, 0o644)
        with os.fdopen(fd, "wb") as out:
            while True:
                chunk = src_f.read(65536)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > MAX_EXTRACT_BYTES:
                    raise RuntimeError("Extraction aborted: archive exceeds 4 GB safety limit.")
                out.write(chunk)

    if fmt == "zip":
        with zipfile.ZipFile(filepath, "r") as zf:
            infos = zf.infolist()
            has_enc = any(bool(i.flag_bits & 0x1) for i in infos)
            # If encrypted and 7z exists, prefer 7z staging for AES-256 compatibility
            if has_enc and _find_7z():
                return _extract_via_7z(
                    filepath, dest_dir, selected_set=selected_set, password=password,
                    overwrite_policy=overwrite_policy, flatten=flatten
                )
            pwd_b = password.encode("utf-8") if password else None
            for info in infos:
                norm_p = _sanitize_arc_path(info.filename)
                if not norm_p or not _matches_selection(norm_p, selected_set):
                    continue
                # Skip symlinks (Unix mode 0o120000 in external_attr)
                unix_mode = (info.external_attr >> 16) & 0o170000
                if unix_mode == stat.S_IFLNK:
                    skipped += 1
                    continue
                if info.is_dir() or info.filename.endswith("/"):
                    if not flatten:
                        dp = _target_for(norm_p)
                        os.makedirs(dp, exist_ok=True)
                        extracted_dirs += 1
                    continue
                if extracted_files >= MAX_ENTRIES:
                    raise RuntimeError(f"Extraction aborted: archive exceeds {MAX_ENTRIES} files limit.")
                dst_p = _target_for(norm_p)
                final_p, was_skipped = _resolve_collision(dst_p, overwrite_policy)
                if was_skipped or not final_p:
                    skipped += 1
                    continue
                try:
                    with zf.open(info, "r", pwd=pwd_b) as src:
                        _copy_stream_guarded(src, final_p)
                except RuntimeError as e:
                    if "password" in str(e).lower() or "Bad password" in str(e):
                        raise RuntimeError("Wrong or missing password for encrypted ZIP archive.")
                    raise
                extracted_files += 1

    elif fmt in ("tar", "tar.gz", "tar.bz2", "tar.xz"):
        mode_map = {"tar": "r:", "tar.gz": "r:gz", "tar.bz2": "r:bz2", "tar.xz": "r:xz"}
        with tarfile.open(filepath, mode_map[fmt]) as tf:
            for m in tf.getmembers():
                if m.issym() or m.islnk() or m.isdev():
                    skipped += 1
                    continue
                norm_p = _sanitize_arc_path(m.name)
                if not norm_p or not _matches_selection(norm_p, selected_set):
                    continue
                if m.isdir():
                    if not flatten:
                        os.makedirs(_target_for(norm_p), exist_ok=True)
                        extracted_dirs += 1
                    continue
                if not m.isfile():
                    continue
                if extracted_files >= MAX_ENTRIES:
                    raise RuntimeError(f"Extraction aborted: archive exceeds {MAX_ENTRIES} files limit.")
                dst_p = _target_for(norm_p)
                final_p, was_skipped = _resolve_collision(dst_p, overwrite_policy)
                if was_skipped or not final_p:
                    skipped += 1
                    continue
                src = tf.extractfile(m)
                if src:
                    with src:
                        _copy_stream_guarded(src, final_p)
                    extracted_files += 1

    elif fmt == "tar.zst":
        if not shutil.which("zstd"):
            raise RuntimeError("zstd is not installed on this server.")
        proc = subprocess.Popen(["zstd", "-dc", filepath], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        try:
            with tarfile.open(fileobj=proc.stdout, mode="r|*") as tf:
                for m in tf:
                    if m.issym() or m.islnk() or m.isdev():
                        skipped += 1
                        continue
                    norm_p = _sanitize_arc_path(m.name)
                    if not norm_p or not _matches_selection(norm_p, selected_set):
                        continue
                    if m.isdir():
                        if not flatten:
                            os.makedirs(_target_for(norm_p), exist_ok=True)
                            extracted_dirs += 1
                        continue
                    if not m.isfile():
                        continue
                    if extracted_files >= MAX_ENTRIES:
                        raise RuntimeError(f"Extraction aborted: archive exceeds {MAX_ENTRIES} files limit.")
                    dst_p = _target_for(norm_p)
                    final_p, was_skipped = _resolve_collision(dst_p, overwrite_policy)
                    if was_skipped or not final_p:
                        skipped += 1
                        continue
                    src = tf.extractfile(m)
                    if src:
                        with src:
                            _copy_stream_guarded(src, final_p)
                        extracted_files += 1
        finally:
            if proc.stdout:
                proc.stdout.close()
            proc.wait(timeout=30)

    elif fmt in ("gz", "bz2", "xz", "zst"):
        inner = _single_inner_name(filepath, fmt, filename_hint=filename_hint)
        dst_p = _safe_dest_path(dest_dir, inner)
        final_p, was_skipped = _resolve_collision(dst_p, overwrite_policy)
        if was_skipped or not final_p:
            skipped += 1
        else:
            if fmt == "gz":
                with gzip.open(filepath, "rb") as src:
                    _copy_stream_guarded(src, final_p)
            elif fmt == "bz2":
                with bz2.open(filepath, "rb") as src:
                    _copy_stream_guarded(src, final_p)
            elif fmt == "xz":
                with lzma.open(filepath, "rb") as src:
                    _copy_stream_guarded(src, final_p)
            else:
                if not shutil.which("zstd"):
                    raise RuntimeError("zstd is not installed.")
                proc = subprocess.Popen(["zstd", "-dc", filepath], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
                try:
                    _copy_stream_guarded(proc.stdout, final_p)
                finally:
                    if proc.stdout:
                        proc.stdout.close()
                    proc.wait(timeout=30)
            extracted_files = 1

    elif fmt in ("7z", "rar"):
        return _extract_via_7z(
            filepath, dest_dir, selected_set=selected_set, password=password,
            overwrite_policy=overwrite_policy, flatten=flatten
        )
    else:
        raise RuntimeError(f"Unsupported archive format: {fmt}")

    return {
        "ok": True,
        "format": fmt,
        "extracted_files": extracted_files,
        "extracted_dirs": extracted_dirs,
        "skipped": skipped,
        "total_bytes": total_bytes,
        "elapsed_ms": int((time.monotonic() - t0) * 1000),
    }


def _extract_via_7z(filepath, dest_dir, selected_set=None, password="", overwrite_policy="overwrite", flatten=False):
    """Extract via 7z into a clean staging dir first, then copy safely with Zip-Slip/symlink/collision guards."""
    t0 = time.monotonic()
    # Pre-inspect archive listing before extracting to /tmp to defeat 7z/RAR zip bombs
    pre = _run_7z(["l", "-slt", "-sccUTF-8", "--", filepath], password=password, timeout=60)
    if pre.returncode == 0 and pre.stdout:
        pre_entries = _parse_7z_slt(pre.stdout)
        if len(pre_entries) > MAX_ENTRIES:
            raise RuntimeError(f"Extraction aborted: archive exceeds {MAX_ENTRIES} files limit.")
        est_bytes = sum(int(e.get("size", 0)) for e in pre_entries if not e.get("is_dir"))
        if est_bytes > MAX_EXTRACT_BYTES:
            raise RuntimeError("Extraction aborted: archive exceeds 4 GB safety limit.")

    stage_dir = tempfile.mkdtemp(prefix="isr_arc_x_")
    try:
        args = ["x", "-y", f"-o{stage_dir}", "--", filepath]
        if selected_set:
            safe_sel = [_safe_7z_entry_arg(p) for p in sorted(selected_set)]
            safe_sel = [p for p in safe_sel if p]
            if not safe_sel:
                raise RuntimeError("No valid entry paths selected.")
            args.extend(safe_sel)
        res = _run_7z(args, password=password, timeout=600)
        if res.returncode != 0:
            err = ((res.stderr or "") + "\n" + (res.stdout or "")).strip()
            if re.search(r"Wrong password|Cannot open encrypted|Data Error in encrypted", err, re.I):
                raise RuntimeError("Wrong or missing password for encrypted archive.")
            raise RuntimeError(f"Extraction failed: {err[:450]}")

        extracted_files = 0
        extracted_dirs = 0
        skipped = 0
        total_bytes = 0

        for root, dirs, files in os.walk(stage_dir, followlinks=False):
            rel_root = os.path.relpath(root, stage_dir)
            if rel_root == ".":
                rel_root = ""
            # Remove symlinked directories before traversing
            dirs[:] = [d for d in dirs if not os.path.islink(os.path.join(root, d))]
            if rel_root and not flatten:
                norm_d = _sanitize_arc_path(rel_root)
                if norm_d:
                    os.makedirs(_safe_dest_path(dest_dir, norm_d), exist_ok=True)
                    extracted_dirs += 1
            for fname in files:
                src_f = os.path.join(root, fname)
                if os.path.islink(src_f):
                    skipped += 1
                    continue
                rel_p = posixpath.join(rel_root.replace(os.sep, "/"), fname) if rel_root else fname
                norm_p = _sanitize_arc_path(rel_p)
                if not norm_p:
                    skipped += 1
                    continue
                if selected_set and not _matches_selection(norm_p, selected_set):
                    continue
                if extracted_files >= MAX_ENTRIES:
                    raise RuntimeError(f"Extraction aborted: archive exceeds {MAX_ENTRIES} files limit.")
                fsize = os.path.getsize(src_f)
                total_bytes += fsize
                if total_bytes > MAX_EXTRACT_BYTES:
                    raise RuntimeError("Extraction aborted: archive exceeds 4 GB safety limit.")
                target_rel = posixpath.basename(norm_p) if flatten else norm_p
                dst_p = _safe_dest_path(dest_dir, target_rel)
                final_p, was_skipped = _resolve_collision(dst_p, overwrite_policy)
                if was_skipped or not final_p:
                    skipped += 1
                    continue
                if os.path.islink(final_p):
                    raise RuntimeError(f"Blocked symlink overwrite: {target_rel}")
                os.makedirs(os.path.dirname(final_p), exist_ok=True)
                flags = os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, "O_NOFOLLOW", 0)
                with open(src_f, "rb") as fin, os.fdopen(os.open(final_p, flags, 0o644), "wb") as fout:
                    shutil.copyfileobj(fin, fout, length=65536)
                extracted_files += 1

        return {
            "ok": True,
            "format": detect_format(filepath),
            "extracted_files": extracted_files,
            "extracted_dirs": extracted_dirs,
            "skipped": skipped,
            "total_bytes": total_bytes,
            "elapsed_ms": int((time.monotonic() - t0) * 1000),
        }
    finally:
        shutil.rmtree(stage_dir, ignore_errors=True)


def _should_exclude(rel_name, patterns):
    if not patterns:
        return False
    base = posixpath.basename(rel_name)
    for pat in patterns:
        if fnmatch.fnmatch(base, pat) or fnmatch.fnmatch(rel_name, pat):
            return True
    return False


def _collect_sources(source_items, exclude_patterns=None):
    """
    Collect (abs_path, arcname, is_dir) tuples from a list of dicts:
    [{ "abs_path": "...", "arc_root": "name" }]
    """
    collected = []
    seen_arcs = set()
    total_src_bytes = 0

    for item in source_items:
        abs_p = item["abs_path"]
        base_name = item.get("arc_root") or os.path.basename(abs_p.rstrip(os.sep))
        if not base_name:
            continue
        if os.path.isfile(abs_p) and not os.path.islink(abs_p):
            if _should_exclude(base_name, exclude_patterns):
                continue
            arc = base_name
            # Deduplicate identical top-level names from multiple shares
            if arc in seen_arcs:
                stem, ext = os.path.splitext(arc)
                idx = 2
                while f"{stem}_{idx}{ext}" in seen_arcs:
                    idx += 1
                arc = f"{stem}_{idx}{ext}"
            seen_arcs.add(arc)
            total_src_bytes += os.path.getsize(abs_p)
            collected.append((abs_p, arc, False))
        elif os.path.isdir(abs_p) and not os.path.islink(abs_p):
            root_arc = base_name
            if root_arc in seen_arcs:
                idx = 2
                while f"{root_arc}_{idx}" in seen_arcs:
                    idx += 1
                root_arc = f"{root_arc}_{idx}"
            seen_arcs.add(root_arc)
            collected.append((abs_p, root_arc, True))
            for cur_root, dirs, files in os.walk(abs_p, followlinks=False):
                rel_dir = os.path.relpath(cur_root, abs_p)
                rel_dir_posix = "" if rel_dir == "." else rel_dir.replace(os.sep, "/")
                # Prune symlinks & excluded directories
                kept_dirs = []
                for d in dirs:
                    dp = os.path.join(cur_root, d)
                    if os.path.islink(dp):
                        continue
                    d_arc = posixpath.join(root_arc, rel_dir_posix, d) if rel_dir_posix else posixpath.join(root_arc, d)
                    if _should_exclude(d_arc, exclude_patterns):
                        continue
                    kept_dirs.append(d)
                    collected.append((dp, d_arc, True))
                dirs[:] = kept_dirs
                for f in files:
                    fp = os.path.join(cur_root, f)
                    if os.path.islink(fp):
                        continue
                    f_arc = posixpath.join(root_arc, rel_dir_posix, f) if rel_dir_posix else posixpath.join(root_arc, f)
                    if _should_exclude(f_arc, exclude_patterns):
                        continue
                    if len(collected) >= MAX_ENTRIES:
                        raise RuntimeError(f"Compression aborted: exceeds {MAX_ENTRIES} items limit.")
                    total_src_bytes += os.path.getsize(fp)
                    collected.append((fp, f_arc, False))

    return collected, total_src_bytes


def archive_create(
    source_items,
    out_archive_path,
    fmt="zip",
    level="normal",
    password="",
    exclude_patterns=None,
):
    """Create a new archive at `out_archive_path` from `source_items`."""
    t0 = time.monotonic()
    fmt = (fmt or "zip").lower().strip().lstrip(".")
    lvl = LEVEL_MAP.get((level or "normal").lower(), 6)
    patterns = [p.strip() for p in (exclude_patterns or []) if p and p.strip()]

    collected, total_src_bytes = _collect_sources(source_items, exclude_patterns=patterns)
    file_count = sum(1 for _, _, is_d in collected if not is_d)
    if not collected:
        raise RuntimeError("No readable files or folders selected to compress.")

    if fmt == "zip":
        if password:
            bin_7z = _find_7z()
            if bin_7z:
                _create_with_7z_staged(collected, out_archive_path, "zip", lvl, password=password)
            else:
                bin_zip = shutil.which("zip")
                if not bin_zip:
                    raise RuntimeError("Encrypted ZIP creation requires p7zip-full or zip. Install codecs in Archive Studio.")
                _create_zip_cli_staged(collected, out_archive_path, lvl, password=password)
        else:
            comp = zipfile.ZIP_STORED if lvl == 0 else zipfile.ZIP_DEFLATED
            with zipfile.ZipFile(out_archive_path, "w", compression=comp, compresslevel=(None if lvl == 0 else lvl)) as zf:
                for abs_p, arc, is_dir in collected:
                    if is_dir:
                        zf.writestr(arc.rstrip("/") + "/", b"")
                    else:
                        zf.write(abs_p, arcname=arc)

    elif fmt == "7z":
        if not _find_7z():
            raise RuntimeError("7z (p7zip-full) is not installed. Ask an admin to install codecs in Archive Studio.")
        _create_with_7z_staged(collected, out_archive_path, "7z", lvl, password=password)

    elif fmt in ("tar", "tar.gz", "tar.bz2", "tar.xz"):
        mode_map = {"tar": "w:", "tar.gz": "w:gz", "tar.bz2": "w:bz2", "tar.xz": "w:xz"}
        kwargs = {}
        if fmt in ("tar.gz", "tar.bz2"):
            kwargs["compresslevel"] = max(1, min(9, lvl or 1))
        elif fmt == "tar.xz":
            kwargs["preset"] = max(0, min(9, lvl))
        with tarfile.open(out_archive_path, mode_map[fmt], **kwargs) as tf:
            for abs_p, arc, is_dir in collected:
                tf.add(abs_p, arcname=arc, recursive=False)

    elif fmt == "tar.zst":
        if not shutil.which("zstd"):
            raise RuntimeError("zstd is not installed on this server.")
        z_lvl = {0: 1, 1: 3, 6: 9, 9: 16}.get(lvl, 9)
        proc = subprocess.Popen(
            ["zstd", f"-{z_lvl}", "-T0", "-f", "-o", out_archive_path],
            stdin=subprocess.PIPE, stderr=subprocess.PIPE
        )
        try:
            with tarfile.open(fileobj=proc.stdin, mode="w|") as tf:
                for abs_p, arc, is_dir in collected:
                    tf.add(abs_p, arcname=arc, recursive=False)
        finally:
            if proc.stdin:
                proc.stdin.close()
            _, err = proc.communicate(timeout=300)
            if proc.returncode != 0:
                raise RuntimeError(f"zstd compression failed: {err.decode('utf-8', errors='replace')[:300]}")
    else:
        raise RuntimeError(f"Unsupported creation format: {fmt}")

    out_size = os.path.getsize(out_archive_path)
    ratio_pct = round((1.0 - (out_size / total_src_bytes)) * 100.0, 1) if total_src_bytes > 0 else 0.0
    return {
        "ok": True,
        "format": fmt,
        "file_count": file_count,
        "entry_count": len(collected),
        "source_bytes": total_src_bytes,
        "archive_bytes": out_size,
        "ratio_pct": ratio_pct,
        "encrypted": bool(password and fmt in ("zip", "7z")),
        "elapsed_ms": int((time.monotonic() - t0) * 1000),
    }


def _stage_collected_tree(collected):
    """Build a symlink/hardlink staging directory so CLI archivers preserve exact arcnames."""
    stage = tempfile.mkdtemp(prefix="isr_arc_c_")
    for abs_p, arc, is_dir in collected:
        dst = _safe_dest_path(stage, arc)
        if is_dir:
            os.makedirs(dst, exist_ok=True)
        else:
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            try:
                os.link(abs_p, dst)
            except OSError:
                shutil.copyfile(abs_p, dst)
    return stage


def _create_with_7z_staged(collected, out_archive_path, fmt, lvl, password=""):
    bin_7z = _find_7z()
    stage = _stage_collected_tree(collected)
    try:
        if os.path.exists(out_archive_path):
            os.unlink(out_archive_path)
        cmd = [bin_7z, "a", f"-t{fmt}", f"-mx={lvl}", "-y"]
        if password:
            cmd.append(f"-p{password}")
            if fmt == "zip":
                cmd.append("-mem=AES256")
            elif fmt == "7z":
                cmd.append("-mhe=on")  # Encrypt headers too!
        cmd.extend([out_archive_path, "."])
        r = subprocess.run(cmd, cwd=stage, capture_output=True, text=True, timeout=600)
        if r.returncode != 0:
            raise RuntimeError(f"7z compression failed: {(r.stderr or r.stdout or '')[:400]}")
    finally:
        shutil.rmtree(stage, ignore_errors=True)


def _create_zip_cli_staged(collected, out_archive_path, lvl, password=""):
    bin_zip = shutil.which("zip")
    stage = _stage_collected_tree(collected)
    try:
        if os.path.exists(out_archive_path):
            os.unlink(out_archive_path)
        cmd = [bin_zip, "-r", f"-{lvl}", "-q"]
        if password:
            cmd.extend(["-P", password])
        cmd.extend([out_archive_path, "."])
        r = subprocess.run(cmd, cwd=stage, capture_output=True, text=True, timeout=600)
        if r.returncode != 0:
            raise RuntimeError(f"zip compression failed: {(r.stderr or r.stdout or '')[:400]}")
    finally:
        shutil.rmtree(stage, ignore_errors=True)


def archive_add_items(src_archive_path, out_archive_path, source_items, subdir="", password="", filename_hint=None):
    """Add files/folders to an existing ZIP or 7z archive (writes updated copy to `out_archive_path`)."""
    fmt = detect_format(src_archive_path, filename_hint=filename_hint)
    if fmt not in ("zip", "7z"):
        raise RuntimeError(f"Adding files is only supported for ZIP and 7Z archives (not {fmt.upper()}).")
    clean_sub = _sanitize_arc_path(subdir) if subdir else ""
    collected, added_bytes = _collect_sources(source_items)
    if not collected:
        raise RuntimeError("No items selected to add.")

    shutil.copyfile(src_archive_path, out_archive_path)

    if fmt == "zip" and not password:
        with zipfile.ZipFile(out_archive_path, "a", compression=zipfile.ZIP_DEFLATED) as zf:
            existing = set(zf.namelist())
            for abs_p, arc, is_dir in collected:
                full_arc = posixpath.join(clean_sub, arc) if clean_sub else arc
                if is_dir:
                    d_arc = full_arc.rstrip("/") + "/"
                    if d_arc not in existing:
                        zf.writestr(d_arc, b"")
                        existing.add(d_arc)
                else:
                    zf.write(abs_p, arcname=full_arc)
        return {"ok": True, "added_count": len(collected), "added_bytes": added_bytes}

    # 7z or password-protected ZIP
    if not _find_7z():
        raise RuntimeError("p7zip-full is required to modify 7Z or encrypted ZIP archives.")
    prefixed = [
        (abs_p, (posixpath.join(clean_sub, arc) if clean_sub else arc), is_dir)
        for abs_p, arc, is_dir in collected
    ]
    stage = _stage_collected_tree(prefixed)
    try:
        args = ["a", "-y", out_archive_path, "."]
        r = subprocess.run(
            [_find_7z(), *args, *([f"-p{password}"] if password else [])],
            cwd=stage, capture_output=True, text=True, timeout=600
        )
        if r.returncode != 0:
            raise RuntimeError(f"Failed to add files: {(r.stderr or r.stdout or '')[:400]}")
        return {"ok": True, "added_count": len(collected), "added_bytes": added_bytes}
    finally:
        shutil.rmtree(stage, ignore_errors=True)


def archive_delete_entries(src_archive_path, out_archive_path, target_paths, password="", filename_hint=None):
    """Remove selected entries from an existing ZIP or 7Z archive (writes updated copy to `out_archive_path`)."""
    fmt = detect_format(src_archive_path, filename_hint=filename_hint)
    if fmt not in ("zip", "7z"):
        raise RuntimeError(f"Deleting entries is only supported for ZIP and 7Z archives (not {fmt.upper()}).")
    del_set = set()
    for p in (target_paths or []):
        sp = _sanitize_arc_path(p)
        if sp:
            del_set.add(sp)
    if not del_set:
        raise RuntimeError("No entries selected to delete.")

    if fmt == "zip" and not password:
        removed = 0
        with zipfile.ZipFile(src_archive_path, "r") as zin, zipfile.ZipFile(out_archive_path, "w") as zout:
            for info in zin.infolist():
                norm_p = _sanitize_arc_path(info.filename)
                if norm_p and _matches_selection(norm_p, del_set):
                    removed += 1
                    continue
                if bool(info.flag_bits & 0x1):
                    raise RuntimeError("Encrypted ZIP modification requires password and p7zip-full.")
                zout.writestr(info, zin.read(info.filename))
        return {"ok": True, "removed_count": removed}

    if not _find_7z():
        raise RuntimeError("p7zip-full is required to modify 7Z or encrypted ZIP archives.")
    safe_del = [_safe_7z_entry_arg(p) for p in sorted(del_set)]
    safe_del = [p for p in safe_del if p]
    if not safe_del:
        raise RuntimeError("No valid archive entries to delete.")
    shutil.copyfile(src_archive_path, out_archive_path)
    res = _run_7z(["d", "-y", "--", out_archive_path, *safe_del], password=password, timeout=300)
    if res.returncode != 0:
        raise RuntimeError(f"Failed to delete entries: {(res.stderr or res.stdout or '')[:400]}")
    return {"ok": True, "removed_count": len(safe_del)}


def archive_test(filepath, password="", filename_hint=None):
    """Test archive integrity (CRC32 / stream readability)."""
    t0 = time.monotonic()
    fmt = detect_format(filepath, filename_hint=filename_hint)
    errors = []
    tested = 0

    if fmt == "zip":
        with zipfile.ZipFile(filepath, "r") as zf:
            infos = zf.infolist()
            has_enc = any(bool(i.flag_bits & 0x1) for i in infos)
            if has_enc and _find_7z():
                res = _run_7z(["t", "-y", "--", filepath], password=password, timeout=300)
                ok = res.returncode == 0
                if not ok:
                    errors.append(((res.stderr or "") + " " + (res.stdout or "")).strip()[:400])
                return {
                    "ok": True,
                    "valid": ok,
                    "format": fmt,
                    "tested_count": len(infos),
                    "errors": errors,
                    "elapsed_ms": int((time.monotonic() - t0) * 1000),
                }
            pwd_b = password.encode("utf-8") if password else None
            for info in infos:
                if info.is_dir():
                    continue
                tested += 1
                try:
                    with zf.open(info, "r", pwd=pwd_b) as f:
                        while f.read(65536):
                            pass
                except Exception as e:
                    errors.append(f"{info.filename}: {e}")
                    if len(errors) >= 20:
                        break

    elif fmt in ("tar", "tar.gz", "tar.bz2", "tar.xz"):
        mode_map = {"tar": "r:", "tar.gz": "r:gz", "tar.bz2": "r:bz2", "tar.xz": "r:xz"}
        try:
            with tarfile.open(filepath, mode_map[fmt]) as tf:
                for m in tf.getmembers():
                    if not m.isfile():
                        continue
                    tested += 1
                    f = tf.extractfile(m)
                    if f:
                        while f.read(65536):
                            pass
        except Exception as e:
            errors.append(str(e))

    elif fmt == "tar.zst":
        if not shutil.which("zstd"):
            raise RuntimeError("zstd is not installed.")
        r = subprocess.run(["zstd", "-t", filepath], capture_output=True, text=True, timeout=180)
        tested = 1
        if r.returncode != 0:
            errors.append((r.stderr or "zstd integrity check failed").strip())

    elif fmt in ("gz", "bz2", "xz", "zst"):
        tested = 1
        try:
            if fmt == "gz":
                with gzip.open(filepath, "rb") as f:
                    while f.read(65536):
                        pass
            elif fmt == "bz2":
                with bz2.open(filepath, "rb") as f:
                    while f.read(65536):
                        pass
            elif fmt == "xz":
                with lzma.open(filepath, "rb") as f:
                    while f.read(65536):
                        pass
            else:
                r = subprocess.run(["zstd", "-t", filepath], capture_output=True, text=True, timeout=180)
                if r.returncode != 0:
                    errors.append((r.stderr or "zstd test failed").strip())
        except Exception as e:
            errors.append(str(e))

    elif fmt in ("7z", "rar"):
        res = _run_7z(["t", "-y", filepath], password=password, timeout=300)
        tested = 1
        if res.returncode != 0:
            errors.append(((res.stderr or "") + "\n" + (res.stdout or "")).strip()[:450])
        else:
            m = re.search(r"Files:\s*(\d+)", res.stdout or "")
            if m:
                tested = int(m.group(1))
    else:
        raise RuntimeError(f"Integrity test unsupported for {fmt}")

    return {
        "ok": True,
        "valid": len(errors) == 0,
        "format": fmt,
        "tested_count": tested,
        "errors": errors,
        "elapsed_ms": int((time.monotonic() - t0) * 1000),
    }


def archive_convert(
    src_archive_path,
    out_archive_path,
    target_fmt="zip",
    level="normal",
    src_password="",
    dst_password="",
    filename_hint=None,
):
    """Convert an archive from any readable format into any writable format."""
    stage = tempfile.mkdtemp(prefix="isr_arc_conv_")
    try:
        archive_extract(
            src_archive_path, stage, password=src_password,
            overwrite_policy="overwrite", flatten=False, filename_hint=filename_hint
        )
        items = []
        for entry in sorted(os.listdir(stage)):
            items.append({"abs_path": os.path.join(stage, entry), "arc_root": entry})
        if not items:
            raise RuntimeError("Source archive is empty; nothing to convert.")
        return archive_create(
            items, out_archive_path, fmt=target_fmt, level=level, password=dst_password
        )
    finally:
        shutil.rmtree(stage, ignore_errors=True)

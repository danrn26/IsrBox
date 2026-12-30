#!/usr/bin/env python3
"""
IsrBox Photos Manager Engine
Provides fast recursive photo indexing with EXIF metadata caching,
EXIF-oriented WebP/JPEG thumbnail generation, per-user albums/favorites/ratings/tags,
exact SHA-256 duplicate detection, image rotation, and EXIF date-based organization.
"""
import grp
import hashlib
import json
import os
import re
import time
from datetime import datetime, timezone

PHOTOS_VAR_DIR = "/var/lib/isrbox-photos"
IMAGE_EXTS = {"jpg", "jpeg", "png", "webp", "gif", "bmp", "tif", "tiff", "svg", "avif"}
MAX_SCAN_ITEMS = 12000

try:
    from PIL import Image, ImageOps
    Image.MAX_IMAGE_PIXELS = 35_000_000
    HAS_PIL = True
except ImportError:
    Image = None
    ImageOps = None
    HAS_PIL = False


def _clean_user(username):
    u = re.sub(r"[^a-zA-Z0-9._-]", "_", str(username or "user")).strip(".-")
    if not u or u in (".", "..") or ".." in u:
        return "user"
    return u[:64]


def _user_dir(username):
    d = os.path.join(PHOTOS_VAR_DIR, _clean_user(username))
    os.makedirs(d, exist_ok=True)
    return d


def _thumbs_dir(username):
    d = os.path.join(_user_dir(username), "thumbs")
    os.makedirs(d, exist_ok=True)
    return d


def _atomic_write_json(path, data):
    tmp = f"{path}.tmp.{os.getpid()}"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)
    os.replace(tmp, path)


def _load_json(path, default):
    try:
        if os.path.isfile(path):
            with open(path, "r", encoding="utf-8") as f:
                val = json.load(f)
            if isinstance(val, type(default)):
                return val
    except Exception:
        pass
    return default


def load_library(username):
    p = os.path.join(_user_dir(username), "library.json")
    lib = _load_json(p, {})
    return {
        "favorites": list(dict.fromkeys(lib.get("favorites") or [])),
        "ratings": dict(lib.get("ratings") or {}),
        "tags": dict(lib.get("tags") or {}),
        "albums": list(lib.get("albums") or []),
    }


def save_library(username, lib):
    p = os.path.join(_user_dir(username), "library.json")
    _atomic_write_json(p, lib)


CACHE_META_VER = 2


def _clean_exif_str(val):
    if val is None:
        return ""
    if isinstance(val, bytes):
        try:
            val = val.decode("utf-8", errors="replace")
        except Exception:
            return ""
    return str(val).replace("\x00", "").strip()


def _ratio_to_float(v):
    try:
        if isinstance(v, tuple) and len(v) == 2:
            num, den = float(v[0]), float(v[1])
            return num / den if den else 0.0
        return float(v)
    except Exception:
        return None


def _dms_to_deg(dms, ref):
    try:
        if not isinstance(dms, (tuple, list)) or len(dms) < 3:
            return None
        d = _ratio_to_float(dms[0])
        m = _ratio_to_float(dms[1])
        s = _ratio_to_float(dms[2])
        if d is None or m is None or s is None:
            return None
        deg = d + (m / 60.0) + (s / 3600.0)
        r = _clean_exif_str(ref).upper()
        if r in ("S", "W"):
            deg = -abs(deg)
        if not (-180.0 <= deg <= 180.0):
            return None
        return round(deg, 6)
    except Exception:
        return None


def _parse_gps_ifd(gps):
    if not isinstance(gps, dict) or not gps:
        return None, None, None
    lat = _dms_to_deg(gps.get(2), gps.get(1))
    lon = _dms_to_deg(gps.get(4), gps.get(3))
    if lat is None or lon is None or not (-90.0 <= lat <= 90.0):
        return None, None, None
    alt = None
    alt_v = _ratio_to_float(gps.get(6))
    if alt_v is not None:
        alt_ref = gps.get(5, 0)
        if isinstance(alt_ref, bytes):
            alt_ref = alt_ref[0] if alt_ref else 0
        alt = round(-abs(alt_v) if int(alt_ref or 0) == 1 else abs(alt_v), 1)
    return lat, lon, alt


def _format_aspect(w, h):
    if not w or not h:
        return ""
    import math
    g = math.gcd(int(w), int(h))
    rw, rh = int(w) // g, int(h) // g
    if rw <= 21 and rh <= 21:
        return f"{rw}:{rh}"
    ratio = w / float(h)
    presets = [(16, 9), (4, 3), (3, 2), (1, 1), (5, 4), (21, 9), (9, 16), (3, 4), (2, 3)]
    for pw, ph in presets:
        if abs(ratio - (pw / ph)) < 0.04:
            return f"{pw}:{ph}"
    return f"{ratio:.2f}:1"


def _format_exposure(val):
    try:
        f = _ratio_to_float(val)
        if f is None or f <= 0:
            return ""
        if f < 1.0:
            denom = round(1.0 / f)
            return f"1/{denom}s"
        return f"{f:.1f}s"
    except Exception:
        return ""


def _parse_exif_datetime(raw):
    if not raw:
        return None
    s = _clean_exif_str(raw)
    m = re.match(r"^(\d{4})[:\-](\d{2})[:\-](\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?", s)
    if not m:
        return None
    try:
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
        hh = int(m.group(4) or 0)
        mm = int(m.group(5) or 0)
        ss = int(m.group(6) or 0)
        dt = datetime(y, mo, d, hh, mm, ss, tzinfo=timezone.utc)
        return int(dt.timestamp())
    except Exception:
        return None


def _load_geocode_cache():
    try:
        os.makedirs(PHOTOS_VAR_DIR, exist_ok=True)
    except Exception:
        return {}
    return _load_json(os.path.join(PHOTOS_VAR_DIR, "geocode_cache.json"), {})


def _save_geocode_cache(cache):
    try:
        os.makedirs(PHOTOS_VAR_DIR, exist_ok=True)
        _atomic_write_json(os.path.join(PHOTOS_VAR_DIR, "geocode_cache.json"), cache)
    except Exception:
        pass


def photos_reverse_geocode(lat, lon, lang="fr"):
    """Resolve (lat, lon) to a human-readable locality via Nominatim with persistent ~1km disk cache."""
    try:
        lat_f = round(float(lat), 6)
        lon_f = round(float(lon), 6)
    except Exception:
        raise RuntimeError("Invalid GPS coordinates.")
    if not (-90.0 <= lat_f <= 90.0 and -180.0 <= lon_f <= 180.0):
        raise RuntimeError("GPS coordinates out of range.")

    lang_clean = "en" if lang == "en" else ("es" if lang == "es" else "fr")
    ckey = f"{lat_f:.2f},{lon_f:.2f},{lang_clean}"
    cache = _load_geocode_cache()
    if ckey in cache and isinstance(cache[ckey], dict):
        out = dict(cache[ckey])
        out["ok"] = True
        out["cached"] = True
        out["lat"] = lat_f
        out["lon"] = lon_f
        return out

    import urllib.request
    import urllib.parse
    url = (
        "https://nominatim.openstreetmap.org/reverse?"
        + urllib.parse.urlencode({
            "format": "jsonv2",
            "lat": f"{lat_f:.6f}",
            "lon": f"{lon_f:.6f}",
            "zoom": "14",
            "addressdetails": "1",
            "accept-language": lang_clean,
        })
    )
    req = urllib.request.Request(url, headers={"User-Agent": "IsrBox-Photos/1.0 (self-hosted gallery)"})
    try:
        with urllib.request.urlopen(req, timeout=4.5) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="replace"))
        addr = data.get("address") or {}
        city = (
            addr.get("city") or addr.get("town") or addr.get("village")
            or addr.get("municipality") or addr.get("suburb") or addr.get("county") or ""
        )
        region = addr.get("state") or addr.get("region") or ""
        country = addr.get("country") or ""
        parts = [x for x in (city, region if region != city else "", country) if x]
        short_place = ", ".join(parts) if parts else str(data.get("display_name") or "").split(",")[0].strip()
        entry = {
            "place": short_place or f"{lat_f:.4f}, {lon_f:.4f}",
            "city": city,
            "region": region,
            "country": country,
            "country_code": str(addr.get("country_code") or "").upper(),
            "full": str(data.get("display_name") or short_place)[:200],
        }
        cache[ckey] = entry
        _save_geocode_cache(cache)
        return {"ok": True, "cached": False, "lat": lat_f, "lon": lon_f, **entry}
    except Exception:
        return {
            "ok": True,
            "cached": False,
            "offline": True,
            "lat": lat_f,
            "lon": lon_f,
            "place": f"{lat_f:.4f}, {lon_f:.4f}",
            "city": "",
            "region": "",
            "country": "",
            "country_code": "",
            "full": f"{lat_f:.6f}, {lon_f:.6f}",
        }


def _extract_image_meta(abs_path, mtime_sec):
    ext = abs_path.rsplit(".", 1)[-1].lower() if "." in abs_path else ""
    meta = {
        "v": CACHE_META_VER,
        "w": 0,
        "h": 0,
        "mp": "",
        "aspect": "",
        "format": ext.upper(),
        "color_mode": "",
        "dpi": "",
        "date_taken": int(mtime_sec),
        "date_source": "file",
        "camera": "",
        "lens": "",
        "iso": "",
        "fnumber": "",
        "exposure": "",
        "exp_bias": "",
        "focal": "",
        "focal35": "",
        "flash": "",
        "white_balance": "",
        "metering": "",
        "exp_program": "",
        "software": "",
        "artist": "",
        "copyright": "",
        "description": "",
        "gps_lat": None,
        "gps_lon": None,
        "gps_alt": None,
    }
    if not HAS_PIL or ext == "svg":
        return meta

    try:
        with Image.open(abs_path) as im:
            w, h = im.size
            meta["format"] = str(im.format or ext).upper()
            meta["color_mode"] = str(im.mode or "")
            dpi_v = im.info.get("dpi")
            if isinstance(dpi_v, (tuple, list)) and len(dpi_v) >= 2:
                try:
                    dx, dy = round(float(dpi_v[0])), round(float(dpi_v[1]))
                    if dx > 0 and dy > 0:
                        meta["dpi"] = f"{dx} DPI" if dx == dy else f"{dx}×{dy} DPI"
                except Exception:
                    pass

            exif = None
            try:
                exif = im.getexif()
            except Exception:
                exif = None

            if exif:
                orient = int(exif.get(274, 1) or 1)
                if orient in (5, 6, 7, 8):
                    w, h = h, w

                make = _clean_exif_str(exif.get(271))
                model = _clean_exif_str(exif.get(272))
                if model:
                    meta["camera"] = f"{make} {model}".strip() if (make and not model.lower().startswith(make.lower())) else model
                elif make:
                    meta["camera"] = make

                meta["software"] = _clean_exif_str(exif.get(305))[:80]
                meta["artist"] = _clean_exif_str(exif.get(315))[:80]
                meta["copyright"] = _clean_exif_str(exif.get(33432))[:100]
                meta["description"] = _clean_exif_str(exif.get(270))[:140]

                dt_ts = None
                try:
                    sub = exif.get_ifd(34665) if hasattr(exif, "get_ifd") else {}
                except Exception:
                    sub = {}
                if isinstance(sub, dict):
                    dt_ts = _parse_exif_datetime(sub.get(36867) or sub.get(36868))
                    iso_v = sub.get(34855)
                    if isinstance(iso_v, (tuple, list)) and iso_v:
                        iso_v = iso_v[0]
                    if iso_v:
                        meta["iso"] = f"ISO {iso_v}"
                    fn_v = _ratio_to_float(sub.get(33437))
                    if fn_v and fn_v > 0:
                        meta["fnumber"] = f"f/{fn_v:.1f}"
                    exp_v = sub.get(33434)
                    if exp_v is not None:
                        meta["exposure"] = _format_exposure(exp_v)
                    ev_v = _ratio_to_float(sub.get(37380))
                    if ev_v is not None:
                        meta["exp_bias"] = f"{ev_v:+.1f} EV" if abs(ev_v) > 0.01 else "0 EV"
                    fl_v = _ratio_to_float(sub.get(37386))
                    if fl_v and fl_v > 0:
                        meta["focal"] = f"{round(fl_v, 1):g}mm"
                    fl35 = sub.get(41989)
                    if fl35:
                        try:
                            meta["focal35"] = f"{int(fl35)}mm eq."
                        except Exception:
                            pass
                    lens_m = _clean_exif_str(sub.get(42036))
                    lens_mk = _clean_exif_str(sub.get(42035))
                    if lens_m:
                        meta["lens"] = f"{lens_mk} {lens_m}".strip() if (lens_mk and not lens_m.lower().startswith(lens_mk.lower())) else lens_m
                    flash_v = sub.get(37385)
                    if flash_v is not None:
                        try:
                            meta["flash"] = "On" if (int(flash_v) & 1) else "Off"
                        except Exception:
                            pass
                    wb_v = sub.get(41987)
                    if wb_v is not None:
                        try:
                            meta["white_balance"] = "Manual" if int(wb_v) == 1 else "Auto"
                        except Exception:
                            pass
                    met_map = {1: "Average", 2: "Center-weighted", 3: "Spot", 4: "Multi-spot", 5: "Multi-segment", 6: "Partial"}
                    if sub.get(37383) in met_map:
                        meta["metering"] = met_map[sub.get(37383)]
                    prog_map = {1: "Manual", 2: "Auto", 3: "Aperture Priority", 4: "Shutter Priority", 5: "Creative", 6: "Action", 7: "Portrait", 8: "Landscape"}
                    if sub.get(34850) in prog_map:
                        meta["exp_program"] = prog_map[sub.get(34850)]

                if dt_ts is None:
                    dt_ts = _parse_exif_datetime(exif.get(306))
                if dt_ts is not None:
                    meta["date_taken"] = dt_ts
                    meta["date_source"] = "exif"

                # GPSInfo IFD (34853)
                try:
                    gps_ifd = exif.get_ifd(34853) if hasattr(exif, "get_ifd") else {}
                except Exception:
                    gps_ifd = {}
                lat, lon, alt = _parse_gps_ifd(gps_ifd)
                if lat is not None and lon is not None:
                    meta["gps_lat"] = lat
                    meta["gps_lon"] = lon
                    meta["gps_alt"] = alt

            meta["w"] = int(w)
            meta["h"] = int(h)
            if w > 0 and h > 0:
                mp = (w * h) / 1_000_000.0
                meta["mp"] = f"{mp:.1f} MP" if mp >= 0.1 else f"{w}×{h}"
                meta["aspect"] = _format_aspect(w, h)
    except Exception:
        pass
    return meta


def photos_scan(username, roots, share_filter="", max_items=MAX_SCAN_ITEMS):
    """
    Scan all allowed Samba share roots (or one selected share) for photos,
    using per-user EXIF cache for fast repeated loads.
    """
    cache_path = os.path.join(_user_dir(username), "index_cache.json")
    cache = _load_json(cache_path, {})
    geo_cache = _load_geocode_cache()
    cache_dirty = False
    seen_cache_keys = set()

    lib = load_library(username)
    fav_set = set(lib["favorites"])
    ratings = lib["ratings"]
    tags_map = lib["tags"]

    photos = []
    folders_count = {}  # "share::folder" -> { share, path, label, count }
    shares_info = []
    total_bytes = 0

    for sh_key, info in roots.items():
        shares_info.append({"key": sh_key, "label": info["label"]})
        if share_filter and share_filter != "all" and sh_key != share_filter:
            continue
        base_dir = info["base"]
        if not os.path.isdir(base_dir):
            continue

        for cur_root, dirs, files in os.walk(base_dir, followlinks=False):
            # Skip hidden/system/temp folders
            dirs[:] = sorted(
                d for d in dirs
                if not d.startswith(".") and not os.path.islink(os.path.join(cur_root, d))
            )
            rel_dir = os.path.relpath(cur_root, base_dir)
            rel_dir_posix = "" if rel_dir == "." else rel_dir.replace(os.sep, "/")

            for fname in files:
                if fname.startswith("."):
                    continue
                ext = fname.rsplit(".", 1)[-1].lower() if "." in fname else ""
                if ext not in IMAGE_EXTS:
                    continue
                abs_p = os.path.join(cur_root, fname)
                if os.path.islink(abs_p):
                    continue
                try:
                    st = os.stat(abs_p)
                except OSError:
                    continue
                if not os.path.isfile(abs_p):
                    continue

                rel_p = f"{rel_dir_posix}/{fname}" if rel_dir_posix else fname
                pid = f"{sh_key}::{rel_p}"
                ckey = f"{abs_p}|{st.st_mtime_ns}|{st.st_size}"
                seen_cache_keys.add(ckey)

                meta = cache.get(ckey)
                if not isinstance(meta, dict) or meta.get("v") != CACHE_META_VER:
                    meta = _extract_image_meta(abs_p, st.st_mtime)
                    cache[ckey] = meta
                    cache_dirty = True

                dt_ts = int(meta.get("date_taken") or st.st_mtime)
                try:
                    ym = datetime.fromtimestamp(dt_ts, tz=timezone.utc).strftime("%Y-%m")
                except Exception:
                    ym = "1970-01"

                glat = meta.get("gps_lat")
                glon = meta.get("gps_lon")
                cached_place = ""
                if glat is not None and glon is not None:
                    for lg in ("fr", "en", "es"):
                        gk = f"{float(glat):.2f},{float(glon):.2f},{lg}"
                        if gk in geo_cache and isinstance(geo_cache[gk], dict):
                            cached_place = geo_cache[gk].get("place") or ""
                            break

                photos.append({
                    "id": pid,
                    "share": sh_key,
                    "rel": rel_p,
                    "folder": rel_dir_posix,
                    "name": fname,
                    "ext": ext,
                    "size": int(st.st_size),
                    "mtime": int(st.st_mtime),
                    "date": dt_ts,
                    "date_source": meta.get("date_source") or "file",
                    "ym": ym,
                    "w": int(meta.get("w") or 0),
                    "h": int(meta.get("h") or 0),
                    "mp": meta.get("mp") or "",
                    "aspect": meta.get("aspect") or "",
                    "format": meta.get("format") or ext.upper(),
                    "color_mode": meta.get("color_mode") or "",
                    "dpi": meta.get("dpi") or "",
                    "camera": meta.get("camera") or "",
                    "lens": meta.get("lens") or "",
                    "iso": meta.get("iso") or "",
                    "fnumber": meta.get("fnumber") or "",
                    "exposure": meta.get("exposure") or "",
                    "exp_bias": meta.get("exp_bias") or "",
                    "focal": meta.get("focal") or "",
                    "focal35": meta.get("focal35") or "",
                    "flash": meta.get("flash") or "",
                    "white_balance": meta.get("white_balance") or "",
                    "metering": meta.get("metering") or "",
                    "exp_program": meta.get("exp_program") or "",
                    "software": meta.get("software") or "",
                    "artist": meta.get("artist") or "",
                    "copyright": meta.get("copyright") or "",
                    "description": meta.get("description") or "",
                    "gps_lat": glat,
                    "gps_lon": glon,
                    "gps_alt": meta.get("gps_alt"),
                    "place": cached_place,
                    "fav": pid in fav_set,
                    "rating": int(ratings.get(pid, 0) or 0),
                    "tags": list(tags_map.get(pid, []) or []),
                })
                total_bytes += int(st.st_size)

                fkey = f"{sh_key}::{rel_dir_posix}"
                if fkey not in folders_count:
                    folders_count[fkey] = {
                        "key": fkey,
                        "share": sh_key,
                        "share_label": info["label"],
                        "path": rel_dir_posix,
                        "name": rel_dir_posix.split("/")[-1] if rel_dir_posix else info["label"],
                        "count": 0,
                    }
                folders_count[fkey]["count"] += 1

                if len(photos) >= max_items:
                    break
            if len(photos) >= max_items:
                break

    # Prune stale cache entries only when scanning all shares
    if (not share_filter or share_filter == "all") and len(cache) > len(seen_cache_keys) + 200:
        cache = {k: v for k, v in cache.items() if k in seen_cache_keys}
        cache_dirty = True

    if cache_dirty:
        try:
            _atomic_write_json(cache_path, cache)
        except Exception:
            pass

    # Default sort: newest taken first
    photos.sort(key=lambda p: (p["date"], p["mtime"]), reverse=True)

    # Collect unique tags across visible photos
    all_tags = sorted({t for p in photos for t in p["tags"]})
    folders_list = sorted(folders_count.values(), key=lambda x: (x["share"], x["path"].lower()))

    return {
        "ok": True,
        "has_pil": HAS_PIL,
        "shares": shares_info,
        "folders": folders_list,
        "albums": lib["albums"],
        "all_tags": all_tags,
        "photos": photos,
        "stats": {
            "total_count": len(photos),
            "total_bytes": total_bytes,
            "fav_count": sum(1 for p in photos if p["fav"]),
            "rated_count": sum(1 for p in photos if p["rating"] >= 4),
            "geo_count": sum(1 for p in photos if p["gps_lat"] is not None and p["gps_lon"] is not None),
            "truncated": len(photos) >= max_items,
        },
    }


def _chown_thumb_readable(tdir, final_p):
    try:
        www_gid = grp.getgrnam("www-data").gr_gid
        for d in (PHOTOS_VAR_DIR, os.path.dirname(tdir), tdir):
            os.chown(d, 0, www_gid)
            os.chmod(d, 0o750)
        os.chown(final_p, 0, www_gid)
        os.chmod(final_p, 0o640)
    except Exception:
        try:
            os.chmod(final_p, 0o644)
        except OSError:
            pass


def photos_get_or_create_thumb(username, abs_path, max_dim=420):
    """Generate and cache an EXIF-oriented WebP/JPEG thumbnail readable by www-data."""
    import shutil as _shutil
    if not os.path.isfile(abs_path):
        raise RuntimeError("Photo not found.")
    ext = abs_path.rsplit(".", 1)[-1].lower() if "." in abs_path else ""
    st = os.stat(abs_path)
    max_dim = max(120, min(800, int(max_dim or 420)))
    h = hashlib.sha1(f"{abs_path}|{st.st_mtime_ns}|{st.st_size}|{max_dim}".encode("utf-8")).hexdigest()
    tdir = _thumbs_dir(username)

    if ext == "svg":
        out_svg = os.path.join(tdir, f"{h}.svg")
        if not os.path.isfile(out_svg):
            if st.st_size > 10 * 1024 * 1024:
                raise RuntimeError("SVG file too large for thumbnail.")
            _shutil.copyfile(abs_path, out_svg)
            _chown_thumb_readable(tdir, out_svg)
        return {"ok": True, "path": out_svg, "mime": "image/svg+xml"}

    for cand_ext, cand_mime in (("webp", "image/webp"), ("jpg", "image/jpeg")):
        cand_p = os.path.join(tdir, f"{h}.{cand_ext}")
        if os.path.isfile(cand_p):
            return {"ok": True, "path": cand_p, "mime": cand_mime}

    if HAS_PIL:
        try:
            with Image.open(abs_path) as im:
                im = ImageOps.exif_transpose(im)
                if getattr(im, "n_frames", 1) > 1:
                    im.seek(0)
                if im.mode not in ("RGB", "RGBA"):
                    im = im.convert("RGB")
                im.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS if hasattr(Image, "Resampling") else Image.LANCZOS)

                out_webp = os.path.join(tdir, f"{h}.webp")
                tmp_p = f"{out_webp}.tmp.{os.getpid()}"
                try:
                    im.save(tmp_p, format="WEBP", quality=82, method=4)
                    os.replace(tmp_p, out_webp)
                    final_p, mime = out_webp, "image/webp"
                except Exception:
                    if os.path.exists(tmp_p):
                        try:
                            os.unlink(tmp_p)
                        except OSError:
                            pass
                    out_jpg = os.path.join(tdir, f"{h}.jpg")
                    tmp_j = f"{out_jpg}.tmp.{os.getpid()}"
                    rgb = im.convert("RGB") if im.mode != "RGB" else im
                    rgb.save(tmp_j, format="JPEG", quality=84, optimize=True)
                    os.replace(tmp_j, out_jpg)
                    final_p, mime = out_jpg, "image/jpeg"

            _chown_thumb_readable(tdir, final_p)
            return {"ok": True, "path": final_p, "mime": mime}
        except Image.DecompressionBombError:
            raise RuntimeError("Image resolution exceeds safe safety limit.")
        except Exception:
            pass

    # Fallback: copy small raw image into thumb cache so www-data can serve it safely
    safe_ext = re.sub(r"[^a-z0-9]", "", ext) or "bin"
    out_raw = os.path.join(tdir, f"{h}.{safe_ext}")
    if not os.path.isfile(out_raw):
        if st.st_size > 25 * 1024 * 1024:
            raise RuntimeError("Cannot generate thumbnail for this image.")
        _shutil.copyfile(abs_path, out_raw)
        _chown_thumb_readable(tdir, out_raw)
    mime_map = {"jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "gif": "image/gif", "webp": "image/webp", "avif": "image/avif", "bmp": "image/bmp"}
    return {"ok": True, "path": out_raw, "mime": mime_map.get(safe_ext, "application/octet-stream")}


def photos_library_action(username, op, payload):
    """Mutate per-user favorites, star ratings, tags, or virtual albums."""
    lib = load_library(username)
    ids = [str(x) for x in (payload.get("ids") or []) if x]
    if payload.get("id"):
        ids.append(str(payload["id"]))
    ids = list(dict.fromkeys(ids))

    if op == "toggle_favorite":
        favs = set(lib["favorites"])
        explicit = payload.get("value", None)
        for pid in ids:
            if explicit is True:
                favs.add(pid)
            elif explicit is False:
                favs.discard(pid)
            else:
                if pid in favs:
                    favs.remove(pid)
                else:
                    favs.add(pid)
        lib["favorites"] = sorted(favs)

    elif op == "set_rating":
        val = max(0, min(5, int(payload.get("rating", 0) or 0)))
        for pid in ids:
            if val == 0:
                lib["ratings"].pop(pid, None)
            else:
                lib["ratings"][pid] = val

    elif op == "add_tag":
        tag = re.sub(r"[\r\n\t]+", " ", str(payload.get("tag") or "")).strip()[:40]
        if not tag:
            raise RuntimeError("Tag cannot be empty.")
        for pid in ids:
            cur = list(lib["tags"].get(pid, []))
            if tag not in cur:
                cur.append(tag)
                lib["tags"][pid] = cur

    elif op == "remove_tag":
        tag = str(payload.get("tag") or "").strip()
        for pid in ids:
            cur = [t for t in lib["tags"].get(pid, []) if t != tag]
            if cur:
                lib["tags"][pid] = cur
            else:
                lib["tags"].pop(pid, None)

    elif op == "album_create":
        name = re.sub(r"[\r\n\t]+", " ", str(payload.get("name") or "")).strip()[:64]
        if not name:
            raise RuntimeError("Album name is required.")
        alb = {
            "id": "alb_" + hashlib.sha1(f"{name}|{time.time_ns()}".encode()).hexdigest()[:10],
            "name": name,
            "created_at": int(time.time()),
            "items": ids,
        }
        lib["albums"].append(alb)

    elif op == "album_rename":
        aid = str(payload.get("album_id") or "")
        name = re.sub(r"[\r\n\t]+", " ", str(payload.get("name") or "")).strip()[:64]
        if not name:
            raise RuntimeError("Album name is required.")
        for a in lib["albums"]:
            if a.get("id") == aid:
                a["name"] = name
                break

    elif op == "album_delete":
        aid = str(payload.get("album_id") or "")
        lib["albums"] = [a for a in lib["albums"] if a.get("id") != aid]

    elif op == "album_add_items":
        aid = str(payload.get("album_id") or "")
        for a in lib["albums"]:
            if a.get("id") == aid:
                existing = set(a.get("items") or [])
                for pid in ids:
                    if pid not in existing:
                        a.setdefault("items", []).append(pid)
                        existing.add(pid)
                break

    elif op == "album_remove_items":
        aid = str(payload.get("album_id") or "")
        rm = set(ids)
        for a in lib["albums"]:
            if a.get("id") == aid:
                a["items"] = [x for x in (a.get("items") or []) if x not in rm]
                break

    else:
        raise RuntimeError(f"Unknown library operation: {op}")

    save_library(username, lib)
    return {"ok": True, "library": lib}


def photos_remap_ids(username, mapping):
    """Preserve favorites, ratings, tags, and album entries when photos are moved or renamed."""
    if not mapping:
        return
    lib = load_library(username)
    lib["favorites"] = list(dict.fromkeys(mapping.get(x, x) for x in lib["favorites"]))
    lib["ratings"] = {mapping.get(k, k): v for k, v in lib["ratings"].items()}
    lib["tags"] = {mapping.get(k, k): v for k, v in lib["tags"].items()}
    for a in lib["albums"]:
        a["items"] = list(dict.fromkeys(mapping.get(x, x) for x in (a.get("items") or [])))
    save_library(username, lib)


def photos_prune_ids(username, removed_ids):
    if not removed_ids:
        return
    rm = set(removed_ids)
    lib = load_library(username)
    lib["favorites"] = [x for x in lib["favorites"] if x not in rm]
    for pid in rm:
        lib["ratings"].pop(pid, None)
        lib["tags"].pop(pid, None)
    for a in lib["albums"]:
        a["items"] = [x for x in (a.get("items") or []) if x not in rm]
    save_library(username, lib)


def photos_rotate_file(src_path, out_tmp_path, degrees=90):
    if not HAS_PIL:
        raise RuntimeError("Pillow (python3-pil) is required to rotate images.")
    deg = int(degrees) % 360
    if deg not in (90, 180, 270):
        raise RuntimeError("Rotation must be 90, 180, or 270 degrees.")
    with Image.open(src_path) as im:
        fmt = im.format or "JPEG"
        im = ImageOps.exif_transpose(im)
        # PIL rotate() is counter-clockwise; negate for intuitive clockwise degrees
        rotated = im.rotate(-deg, expand=True)
        save_kw = {}
        if fmt.upper() in ("JPEG", "JPG"):
            if rotated.mode != "RGB":
                rotated = rotated.convert("RGB")
            save_kw = {"quality": 93, "subsampling": 0}
        elif fmt.upper() == "WEBP":
            save_kw = {"quality": 92}
        rotated.save(out_tmp_path, format=fmt, **save_kw)
        return {"ok": True, "width": rotated.width, "height": rotated.height}


def photos_find_duplicates(roots, share_filter=""):
    """Fast 2-phase exact duplicate detector (file size -> SHA-256)."""
    by_size = {}
    for sh_key, info in roots.items():
        if share_filter and share_filter != "all" and sh_key != share_filter:
            continue
        base_dir = info["base"]
        if not os.path.isdir(base_dir):
            continue
        for cur_root, dirs, files in os.walk(base_dir, followlinks=False):
            dirs[:] = [d for d in dirs if not d.startswith(".") and not os.path.islink(os.path.join(cur_root, d))]
            rel_dir = os.path.relpath(cur_root, base_dir)
            rel_dir_posix = "" if rel_dir == "." else rel_dir.replace(os.sep, "/")
            for fname in files:
                if fname.startswith("."):
                    continue
                ext = fname.rsplit(".", 1)[-1].lower() if "." in fname else ""
                if ext not in IMAGE_EXTS:
                    continue
                abs_p = os.path.join(cur_root, fname)
                if os.path.islink(abs_p):
                    continue
                try:
                    st = os.stat(abs_p)
                except OSError:
                    continue
                if st.st_size <= 0:
                    continue
                rel_p = f"{rel_dir_posix}/{fname}" if rel_dir_posix else fname
                by_size.setdefault(st.st_size, []).append({
                    "id": f"{sh_key}::{rel_p}",
                    "share": sh_key,
                    "rel": rel_p,
                    "name": fname,
                    "size": int(st.st_size),
                    "mtime": int(st.st_mtime),
                    "abs": abs_p,
                })

    groups = []
    total_wasted = 0
    for sz, items in by_size.items():
        if len(items) < 2:
            continue
        # Phase 2a: fast 4KB head+tail partial hash to eliminate non-duplicates without reading full files
        by_partial = {}
        for it in items:
            try:
                ph = hashlib.blake2b(digest_size=16)
                with open(it["abs"], "rb") as f:
                    ph.update(f.read(4096))
                    if sz > 8192:
                        f.seek(-4096, os.SEEK_END)
                        ph.update(f.read(4096))
                by_partial.setdefault(ph.hexdigest(), []).append(it)
            except OSError:
                continue
        # Phase 2b: full SHA-256 only on colliding partial hashes
        by_hash = {}
        for p_items in by_partial.values():
            if len(p_items) < 2:
                continue
            for it in p_items:
                try:
                    h = hashlib.sha256()
                    with open(it["abs"], "rb") as f:
                        while True:
                            chunk = f.read(262144)
                            if not chunk:
                                break
                            h.update(chunk)
                    digest = h.hexdigest()
                    by_hash.setdefault(digest, []).append({k: v for k, v in it.items() if k != "abs"})
                except OSError:
                    continue
        for digest, dups in by_hash.items():
            if len(dups) >= 2:
                dups.sort(key=lambda x: (x["share"], x["rel"]))
                wasted = sz * (len(dups) - 1)
                total_wasted += wasted
                groups.append({
                    "hash": digest[:16],
                    "size": sz,
                    "wasted": wasted,
                    "items": dups,
                })

    groups.sort(key=lambda g: g["wasted"], reverse=True)
    return {
        "ok": True,
        "group_count": len(groups),
        "duplicate_files": sum(len(g["items"]) - 1 for g in groups),
        "wasted_bytes": total_wasted,
        "groups": groups[:200],
    }


def photos_plan_organize_by_date(base_dir, src_dir_rel="", recursive=False, pattern="YYYY/YYYY-MM"):
    """Compute move plan [(src_rel, dst_rel)] organizing photos into YYYY/YYYY-MM folders by EXIF date."""
    clean_src = (src_dir_rel or "").strip().strip("/")
    start_abs = os.path.join(base_dir, clean_src) if clean_src else base_dir
    if not os.path.isdir(start_abs):
        raise RuntimeError("Source folder not found.")

    plan = []
    for cur_root, dirs, files in os.walk(start_abs, followlinks=False):
        if not recursive:
            dirs[:] = []
        else:
            dirs[:] = [d for d in dirs if not d.startswith(".") and not os.path.islink(os.path.join(cur_root, d))]
        rel_dir = os.path.relpath(cur_root, base_dir)
        rel_dir_posix = "" if rel_dir == "." else rel_dir.replace(os.sep, "/")

        for fname in files:
            if fname.startswith("."):
                continue
            ext = fname.rsplit(".", 1)[-1].lower() if "." in fname else ""
            if ext not in IMAGE_EXTS:
                continue
            abs_p = os.path.join(cur_root, fname)
            if os.path.islink(abs_p) or not os.path.isfile(abs_p):
                continue
            try:
                st = os.stat(abs_p)
            except OSError:
                continue
            meta = _extract_image_meta(abs_p, st.st_mtime)
            dt = datetime.fromtimestamp(int(meta["date_taken"] or st.st_mtime), tz=timezone.utc)
            if pattern == "YYYY":
                sub = dt.strftime("%Y")
            elif pattern == "YYYY-MM":
                sub = dt.strftime("%Y-%m")
            else:
                sub = dt.strftime("%Y/%Y-%m")

            target_dir = f"{clean_src}/{sub}" if clean_src else sub
            src_rel = f"{rel_dir_posix}/{fname}" if rel_dir_posix else fname
            dst_rel = f"{target_dir}/{fname}"
            if src_rel == dst_rel:
                continue
            plan.append({"src_rel": src_rel, "dst_rel": dst_rel, "target_dir": target_dir})

    return plan

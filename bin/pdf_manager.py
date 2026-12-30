#!/usr/bin/env python3
"""
IsrBox PDF Editor Engine (PyMuPDF / fitz + Pillow + Ghostscript)
Provides rendering, visual annotations, redaction, page management,
merge, split, images<->PDF conversion, Ghostscript compression,
watermarks, page numbering, metadata, and AES-256 encryption.
"""
import base64
import io
import json
import math
import os
import re
import shutil
import subprocess
import tempfile

REQUIRED_APT_PKGS = ("python3-fitz", "python3-pil", "ghostscript")

PAGE_SIZES = {
    "A4": (595.0, 842.0),
    "A3": (842.0, 1191.0),
    "A5": (420.0, 595.0),
    "Letter": (612.0, 792.0),
    "Legal": (612.0, 1008.0),
}

GS_PRESETS = {
    "screen": "/screen",     # 72 dpi (maximum compression)
    "ebook": "/ebook",       # 150 dpi (balanced web/email)
    "printer": "/printer",   # 300 dpi (high quality)
    "prepress": "/prepress", # 300 dpi color-preserving
}

FONT_CANDIDATES = {
    ("sans", False, False): ("helv", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
    ("sans", True, False): ("hebo", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
    ("sans", False, True): ("heit", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf"),
    ("sans", True, True): ("hebi", "/usr/share/fonts/truetype/dejavu/DejaVuSans-BoldOblique.ttf"),
    ("serif", False, False): ("tiro", "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf"),
    ("serif", True, False): ("tibo", "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf"),
    ("serif", False, True): ("tiit", "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Italic.ttf"),
    ("serif", True, True): ("tibi", "/usr/share/fonts/truetype/dejavu/DejaVuSerif-BoldItalic.ttf"),
    ("mono", False, False): ("cour", "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"),
    ("mono", True, False): ("cobo", "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"),
    ("mono", False, True): ("coit", "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Oblique.ttf"),
    ("mono", True, True): ("cobi", "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-BoldOblique.ttf"),
}


def _import_fitz():
    try:
        import fitz  # PyMuPDF
        return fitz
    except ImportError:
        return None


def _import_pil():
    try:
        from PIL import Image
        return Image
    except ImportError:
        return None


def pdf_check_stack():
    fitz = _import_fitz()
    pil = _import_pil()
    gs = shutil.which("gs")
    missing = []
    if fitz is None:
        missing.append("python3-fitz")
    if pil is None:
        missing.append("python3-pil")
    if not gs:
        missing.append("ghostscript")
    return {
        "ok": True,
        "installed": len(missing) == 0,
        "fitz": fitz is not None,
        "pil": pil is not None,
        "gs": bool(gs),
        "missing": missing,
        "fitz_version": getattr(fitz, "__doc__", "")[:48] if fitz else "",
    }


def pdf_install():
    env = os.environ.copy()
    env["DEBIAN_FRONTEND"] = "noninteractive"
    r_upd = subprocess.run(["apt-get", "update", "-qq"], env=env, capture_output=True, text=True, timeout=180)
    r_ins = subprocess.run(
        ["apt-get", "install", "-y", "-qq", *REQUIRED_APT_PKGS],
        env=env, capture_output=True, text=True, timeout=300
    )
    if r_ins.returncode != 0:
        err = (r_ins.stderr or r_ins.stdout or r_upd.stderr or "apt-get failed").strip()
        raise RuntimeError(f"PDF stack installation failed: {err[:600]}")
    st = pdf_check_stack()
    if not st["installed"]:
        raise RuntimeError("PDF packages installed but components still missing: " + ", ".join(st["missing"]))
    return st


def ensure_pdf_stack():
    st = pdf_check_stack()
    if not st["installed"]:
        pdf_install()
    fitz = _import_fitz()
    if fitz is None:
        raise RuntimeError("PyMuPDF (python3-fitz) is not available.")
    return fitz


def _hex_to_rgb01(hex_color, default=(0.0, 0.0, 0.0)):
    if not hex_color:
        return default
    s = str(hex_color).strip().lstrip("#")
    if len(s) == 3:
        s = "".join(ch * 2 for ch in s)
    if len(s) != 6:
        return default
    try:
        return (int(s[0:2], 16) / 255.0, int(s[2:4], 16) / 255.0, int(s[4:6], 16) / 255.0)
    except ValueError:
        return default


def _resolve_font(family="sans", bold=False, italic=False):
    fam = family if family in ("sans", "serif", "mono") else "sans"
    base_name, ttf_path = FONT_CANDIDATES.get((fam, bool(bold), bool(italic)), ("helv", ""))
    if ttf_path and os.path.isfile(ttf_path):
        # Stable unique font alias per style
        alias = f"isr_{fam}_{int(bool(bold))}_{int(bool(italic))}"
        return alias, ttf_path
    return base_name, None


def _decode_data_url(data_url):
    if not data_url or not isinstance(data_url, str):
        return None
    if "," in data_url and data_url.startswith("data:"):
        _, b64 = data_url.split(",", 1)
    else:
        b64 = data_url
    try:
        return base64.b64decode(b64)
    except Exception:
        return None


def _open_pdf(path, password=""):
    fitz = ensure_pdf_stack()
    if not os.path.isfile(path):
        raise RuntimeError("PDF file not found.")
    doc = fitz.open(path)
    is_encrypted = bool(doc.is_encrypted)
    if doc.needs_pass:
        if not password or not doc.authenticate(password):
            doc.close()
            raise RuntimeError("PASSWORD_REQUIRED")
    return fitz, doc, is_encrypted


def parse_page_ranges(ranges_str, total_pages):
    """
    Parses strings like '1-3, 5, 7-9' into a list of 0-based page index lists:
    [[0, 1, 2], [4], [6, 7, 8]].
    'all' splits every page individually: [[0], [1], ..., [total_pages-1]].
    """
    total = int(total_pages)
    if total < 1:
        raise ValueError("Document has no pages.")
    raw = (ranges_str or "").strip().lower()
    if not raw or raw == "all":
        return [[i] for i in range(total)]

    groups = []
    for part in raw.split(","):
        token = part.strip()
        if not token:
            continue
        if "-" in token:
            a_s, b_s = token.split("-", 1)
            a = int(a_s.strip()) if a_s.strip() else 1
            b = int(b_s.strip()) if b_s.strip() else total
            if a < 1 or b < 1 or a > total or b > total or a > b:
                raise ValueError(f"Invalid page range: {token} (document has {total} pages)")
            groups.append(list(range(a - 1, b)))
        else:
            p = int(token)
            if p < 1 or p > total:
                raise ValueError(f"Invalid page number: {p} (document has {total} pages)")
            groups.append([p - 1])
    if not groups:
        raise ValueError("No valid page ranges specified.")
    return groups


def pdf_info(path, password="", thumb_width=130, max_thumbs=120):
    fitz, doc, is_encrypted = _open_pdf(path, password=password)
    try:
        pages = []
        n_pages = len(doc)
        for i in range(n_pages):
            pg = doc[i]
            rect = pg.rect
            thumb_b64 = ""
            if i < max_thumbs:
                scale = max(0.08, min(0.45, float(thumb_width) / max(1.0, rect.width)))
                pix = pg.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False)
                thumb_b64 = "data:image/jpeg;base64," + base64.b64encode(pix.tobytes("jpeg", jpg_quality=72)).decode("ascii")
            pages.append({
                "index": i,
                "width": round(float(rect.width), 2),
                "height": round(float(rect.height), 2),
                "rotation": int(pg.rotation),
                "thumb": thumb_b64,
            })
        meta = doc.metadata or {}
        return {
            "ok": True,
            "page_count": n_pages,
            "file_size": os.path.getsize(path),
            "encrypted": is_encrypted,
            "metadata": {
                "title": str(meta.get("title") or ""),
                "author": str(meta.get("author") or ""),
                "subject": str(meta.get("subject") or ""),
                "keywords": str(meta.get("keywords") or ""),
                "creator": str(meta.get("creator") or ""),
                "producer": str(meta.get("producer") or ""),
            },
            "pages": pages,
        }
    finally:
        doc.close()


def pdf_render_page(path, page_idx, dpi=150, password="", extra_rot=0):
    fitz, doc, _ = _open_pdf(path, password=password)
    try:
        idx = int(page_idx)
        if idx < 0 or idx >= len(doc):
            raise RuntimeError(f"Page index {idx} out of range (0..{len(doc) - 1}).")
        pg = doc[idx]
        if extra_rot:
            pg.set_rotation((pg.rotation + int(extra_rot)) % 360)
        dpi_clamped = max(72, min(300, int(dpi)))
        pix = pg.get_pixmap(dpi=dpi_clamped, alpha=False)
        img_b64 = "data:image/png;base64," + base64.b64encode(pix.tobytes("png")).decode("ascii")
        return {
            "ok": True,
            "page_index": idx,
            "width_pt": round(float(pg.rect.width), 2),
            "height_pt": round(float(pg.rect.height), 2),
            "width_px": pix.width,
            "height_px": pix.height,
            "dpi": dpi_clamped,
            "image": img_b64,
        }
    finally:
        doc.close()


def pdf_extract_text(path, page_idx=None, password=""):
    _, doc, _ = _open_pdf(path, password=password)
    try:
        if page_idx is not None and str(page_idx) != "" and int(page_idx) >= 0:
            idx = int(page_idx)
            if idx >= len(doc):
                raise RuntimeError("Page index out of range.")
            text = doc[idx].get_text("text")
            return {"ok": True, "scope": "page", "page_index": idx, "text": text}
        chunks = []
        for i in range(len(doc)):
            t = doc[i].get_text("text").strip()
            chunks.append(f"--- Page {i + 1} ---\n{t}")
        return {"ok": True, "scope": "all", "page_count": len(doc), "text": "\n\n".join(chunks)}
    finally:
        doc.close()


def pdf_search_text(path, query, password="", max_hits=300):
    """Search text across all pages and return normalized hit boxes + snippets."""
    _, doc, _ = _open_pdf(path, password=password)
    q = str(query or "").strip()
    if not q:
        doc.close()
        return {"ok": True, "query": "", "total_hits": 0, "pages": []}
    try:
        results = []
        total_hits = 0
        q_low = q.lower()
        for i in range(len(doc)):
            pg = doc[i]
            rects = pg.search_for(q)
            if not rects:
                continue
            pw = max(1.0, float(pg.rect.width))
            ph = max(1.0, float(pg.rect.height))
            boxes = []
            for r in rects:
                if total_hits >= max_hits:
                    break
                boxes.append({
                    "nx": round(max(0.0, r.x0 / pw), 5),
                    "ny": round(max(0.0, r.y0 / ph), 5),
                    "nw": round(max(0.004, (r.x1 - r.x0) / pw), 5),
                    "nh": round(max(0.004, (r.y1 - r.y0) / ph), 5),
                })
                total_hits += 1
            txt = pg.get_text("text") or ""
            pos = txt.lower().find(q_low)
            if pos >= 0:
                s0 = max(0, pos - 36)
                s1 = min(len(txt), pos + len(q) + 54)
                snippet = re.sub(r"\s+", " ", txt[s0:s1]).strip()
            else:
                snippet = ""
            results.append({"page": i, "count": len(boxes), "snippet": snippet, "boxes": boxes})
            if total_hits >= max_hits:
                break
        return {"ok": True, "query": q, "total_hits": total_hits, "pages": results}
    finally:
        doc.close()


def _apply_annotation(fitz, page, ann):
    rect_pg = page.rect
    pw, ph = float(rect_pg.width), float(rect_pg.height)
    kind = str(ann.get("type") or "").lower()

    if kind == "redact":
        x0 = max(0.0, min(pw, float(ann.get("nx", 0)) * pw))
        y0 = max(0.0, min(ph, float(ann.get("ny", 0)) * ph))
        x1 = max(x0 + 1.0, min(pw, x0 + float(ann.get("nw", 0.1)) * pw))
        y1 = max(y0 + 1.0, min(ph, y0 + float(ann.get("nh", 0.04)) * ph))
        fill = _hex_to_rgb01(ann.get("color", "#000000"), (0.0, 0.0, 0.0))
        page.add_redact_annot(fitz.Rect(x0, y0, x1, y1), fill=fill)
        return True  # needs apply_redactions()

    if kind == "whiteout":
        x0 = max(0.0, min(pw, float(ann.get("nx", 0)) * pw))
        y0 = max(0.0, min(ph, float(ann.get("ny", 0)) * ph))
        x1 = max(x0 + 1.0, min(pw, x0 + float(ann.get("nw", 0.1)) * pw))
        y1 = max(y0 + 1.0, min(ph, y0 + float(ann.get("nh", 0.04)) * ph))
        fill = _hex_to_rgb01(ann.get("color", "#ffffff"), (1.0, 1.0, 1.0))
        shape = page.new_shape()
        shape.draw_rect(fitz.Rect(x0, y0, x1, y1))
        shape.finish(color=None, fill=fill, fill_opacity=1.0)
        shape.commit(overlay=True)
        return False

    if kind == "highlight":
        x0 = max(0.0, min(pw, float(ann.get("nx", 0)) * pw))
        y0 = max(0.0, min(ph, float(ann.get("ny", 0)) * ph))
        x1 = max(x0 + 1.0, min(pw, x0 + float(ann.get("nw", 0.1)) * pw))
        y1 = max(y0 + 1.0, min(ph, y0 + float(ann.get("nh", 0.03)) * ph))
        fill = _hex_to_rgb01(ann.get("color", "#fde047"), (0.99, 0.88, 0.28))
        op = max(0.1, min(0.85, float(ann.get("opacity", 0.38))))
        shape = page.new_shape()
        shape.draw_rect(fitz.Rect(x0, y0, x1, y1))
        shape.finish(color=None, fill=fill, fill_opacity=op)
        shape.commit(overlay=True)
        return False

    if kind in ("rect", "ellipse"):
        x0 = max(0.0, min(pw, float(ann.get("nx", 0)) * pw))
        y0 = max(0.0, min(ph, float(ann.get("ny", 0)) * ph))
        x1 = max(x0 + 1.0, min(pw, x0 + float(ann.get("nw", 0.1)) * pw))
        y1 = max(y0 + 1.0, min(ph, y0 + float(ann.get("nh", 0.1)) * ph))
        r = fitz.Rect(x0, y0, x1, y1)
        stroke = _hex_to_rgb01(ann.get("color", "#2563eb"), (0.15, 0.39, 0.92))
        sw = max(0.5, min(24.0, float(ann.get("strokeWidth", 2.0))))
        filled = bool(ann.get("filled", False))
        fill_col = _hex_to_rgb01(ann.get("fillColor", ann.get("color", "#2563eb")), stroke) if filled else None
        fill_op = max(0.05, min(1.0, float(ann.get("fillOpacity", 0.25)))) if filled else 1.0
        shape = page.new_shape()
        if kind == "rect":
            shape.draw_rect(r)
        else:
            shape.draw_oval(r)
        shape.finish(color=stroke, fill=fill_col, width=sw, fill_opacity=fill_op, stroke_opacity=max(0.1, min(1.0, float(ann.get("opacity", 1.0)))))
        shape.commit(overlay=True)
        return False

    if kind in ("line", "arrow"):
        x1 = float(ann.get("nx1", 0)) * pw
        y1 = float(ann.get("ny1", 0)) * ph
        x2 = float(ann.get("nx2", 0.1)) * pw
        y2 = float(ann.get("ny2", 0.1)) * ph
        col = _hex_to_rgb01(ann.get("color", "#dc2626"), (0.86, 0.15, 0.15))
        sw = max(0.5, min(24.0, float(ann.get("strokeWidth", 2.5))))
        op = max(0.1, min(1.0, float(ann.get("opacity", 1.0))))
        shape = page.new_shape()
        shape.draw_line(fitz.Point(x1, y1), fitz.Point(x2, y2))
        shape.finish(color=col, width=sw, stroke_opacity=op, lineCap=1)
        if kind == "arrow":
            angle = math.atan2(y2 - y1, x2 - x1)
            head_len = max(8.0, sw * 4.2)
            p_left = fitz.Point(x2 - head_len * math.cos(angle - 0.45), y2 - head_len * math.sin(angle - 0.45))
            p_right = fitz.Point(x2 - head_len * math.cos(angle + 0.45), y2 - head_len * math.sin(angle + 0.45))
            shape.draw_polyline([p_left, fitz.Point(x2, y2), p_right, p_left])
            shape.finish(color=col, fill=col, width=1.0, fill_opacity=op, stroke_opacity=op)
        shape.commit(overlay=True)
        return False

    if kind == "pen":
        raw_pts = ann.get("points") or []
        if len(raw_pts) < 2:
            return False
        pts = [fitz.Point(float(p[0]) * pw, float(p[1]) * ph) for p in raw_pts if isinstance(p, (list, tuple)) and len(p) >= 2]
        if len(pts) < 2:
            return False
        col = _hex_to_rgb01(ann.get("color", "#1d4ed8"), (0.11, 0.31, 0.85))
        sw = max(0.5, min(24.0, float(ann.get("strokeWidth", 2.5))))
        op = max(0.1, min(1.0, float(ann.get("opacity", 1.0))))
        shape = page.new_shape()
        shape.draw_polyline(pts)
        shape.finish(color=col, width=sw, stroke_opacity=op, lineCap=1, lineJoin=1)
        shape.commit(overlay=True)
        return False

    if kind == "text":
        text = str(ann.get("text") or "").strip()
        if not text:
            return False
        x0 = max(0.0, min(pw - 10.0, float(ann.get("nx", 0.05)) * pw))
        y0 = max(0.0, min(ph - 10.0, float(ann.get("ny", 0.05)) * ph))
        nw = float(ann.get("nw", 0))
        nh = float(ann.get("nh", 0))
        fsize = max(6.0, min(120.0, float(ann.get("fontSize", 14.0))))
        col = _hex_to_rgb01(ann.get("color", "#111827"), (0.07, 0.09, 0.15))
        fname, ffile = _resolve_font(ann.get("family", "sans"), ann.get("bold", False), ann.get("italic", False))
        bg_hex = str(ann.get("bgColor") or "").strip()

        lines = text.splitlines() or [text]
        est_w = max(nw * pw, max(len(ln) for ln in lines) * fsize * 0.62 + 12.0)
        est_h = max(nh * ph, len(lines) * fsize * 1.38 + 8.0)
        box = fitz.Rect(x0, y0, min(pw, x0 + est_w), min(ph, y0 + est_h))

        if bg_hex and bg_hex.lower() != "transparent":
            bg_col = _hex_to_rgb01(bg_hex, (1.0, 1.0, 1.0))
            shape = page.new_shape()
            shape.draw_rect(box)
            shape.finish(color=None, fill=bg_col, fill_opacity=1.0)
            shape.commit(overlay=True)

        kw = {"fontsize": fsize, "color": col, "fontname": fname, "overlay": True}
        if ffile:
            kw["fontfile"] = ffile
        # Draw line by line so multi-line text never gets silently truncated by a tight box
        y_cur = y0 + fsize * 0.92
        for ln in lines:
            if y_cur <= ph - 2:
                page.insert_text(fitz.Point(x0 + 2.0, y_cur), ln, **kw)
            y_cur += fsize * 1.32
        return False

    if kind in ("image", "signature", "stamp"):
        img_bytes = _decode_data_url(ann.get("dataUrl"))
        x0 = max(0.0, min(pw - 4.0, float(ann.get("nx", 0.1)) * pw))
        y0 = max(0.0, min(ph - 4.0, float(ann.get("ny", 0.1)) * ph))
        x1 = max(x0 + 8.0, min(pw, x0 + float(ann.get("nw", 0.25)) * pw))
        y1 = max(y0 + 8.0, min(ph, y0 + float(ann.get("nh", 0.1)) * ph))
        r = fitz.Rect(x0, y0, x1, y1)
        if img_bytes:
            page.insert_image(r, stream=img_bytes, keep_proportion=False, overlay=True)
        elif kind == "stamp":
            label = str(ann.get("text") or "APPROVED").strip()
            col = _hex_to_rgb01(ann.get("color", "#dc2626"), (0.86, 0.15, 0.15))
            shape = page.new_shape()
            shape.draw_rect(r)
            shape.finish(color=col, width=2.4, stroke_opacity=0.85)
            shape.commit(overlay=True)
            fname, ffile = _resolve_font("sans", True, False)
            kw = {"fontsize": max(10.0, min(28.0, r.height * 0.48)), "color": col, "fontname": fname, "align": 1, "overlay": True}
            if ffile:
                kw["fontfile"] = ffile
            page.insert_textbox(r, label, **kw)
        return False

    if kind in ("check", "cross"):
        x0 = max(0.0, min(pw - 8.0, float(ann.get("nx", 0.1)) * pw))
        y0 = max(0.0, min(ph - 8.0, float(ann.get("ny", 0.1)) * ph))
        w = max(10.0, min(140.0, float(ann.get("nw", 0.032)) * pw))
        h = max(10.0, min(140.0, float(ann.get("nh", 0.024)) * ph))
        col = _hex_to_rgb01(ann.get("color", "#16a34a" if kind == "check" else "#dc2626"), (0.09, 0.64, 0.29))
        sw = max(1.8, min(12.0, float(ann.get("strokeWidth", 2.8))))
        shape = page.new_shape()
        if kind == "check":
            pts = [
                fitz.Point(x0 + w * 0.14, y0 + h * 0.54),
                fitz.Point(x0 + w * 0.42, y0 + h * 0.84),
                fitz.Point(x0 + w * 0.88, y0 + h * 0.18),
            ]
            shape.draw_polyline(pts)
        else:
            shape.draw_line(fitz.Point(x0 + w * 0.18, y0 + h * 0.18), fitz.Point(x0 + w * 0.82, y0 + h * 0.82))
            shape.draw_line(fitz.Point(x0 + w * 0.82, y0 + h * 0.18), fitz.Point(x0 + w * 0.18, y0 + h * 0.82))
        shape.finish(color=col, width=sw, lineCap=1, lineJoin=1)
        shape.commit(overlay=True)
        return False

    if kind == "note":
        text = str(ann.get("text") or "").strip()
        if not text:
            return False
        x0 = max(0.0, min(pw - 40.0, float(ann.get("nx", 0.1)) * pw))
        y0 = max(0.0, min(ph - 30.0, float(ann.get("ny", 0.1)) * ph))
        w = max(80.0, min(pw - x0, float(ann.get("nw", 0.24)) * pw))
        h = max(44.0, min(ph - y0, float(ann.get("nh", 0.11)) * ph))
        bg_col = _hex_to_rgb01(ann.get("bgColor", "#fef08a"), (0.996, 0.941, 0.541))
        bd_col = _hex_to_rgb01(ann.get("color", "#ca8a04"), (0.792, 0.541, 0.016))
        r = fitz.Rect(x0, y0, x0 + w, y0 + h)
        shape = page.new_shape()
        shape.draw_rect(r)
        shape.finish(color=bd_col, fill=bg_col, width=1.4, fill_opacity=0.95)
        shape.commit(overlay=True)
        fname, ffile = _resolve_font("sans", False, False)
        fsize = max(7.0, min(18.0, float(ann.get("fontSize", 10.0))))
        kw = {"fontsize": fsize, "color": (0.12, 0.12, 0.14), "fontname": fname, "overlay": True}
        if ffile:
            kw["fontfile"] = ffile
        page.insert_textbox(fitz.Rect(x0 + 6, y0 + 5, x0 + w - 6, y0 + h - 5), text, **kw)
        return False

    return False


def _apply_header_footer_to_page(fitz, page, hf_cfg, num, total):
    rect = page.rect
    pw, ph = float(rect.width), float(rect.height)
    fsize = max(7.0, min(20.0, float(hf_cfg.get("fontSize", 9.0))))
    col = _hex_to_rgb01(hf_cfg.get("color", "#475569"), (0.28, 0.33, 0.41))
    fname, ffile = _resolve_font("sans", False, False)
    mx = 28.0
    box_h = fsize * 1.65
    items = [
        (str(hf_cfg.get("headerLeft") or "").strip(), 14.0, 0),
        (str(hf_cfg.get("headerRight") or "").strip(), 14.0, 2),
        (str(hf_cfg.get("footerLeft") or "").strip(), max(12.0, ph - 24.0 - box_h * 0.4), 0),
        (str(hf_cfg.get("footerRight") or "").strip(), max(12.0, ph - 24.0 - box_h * 0.4), 2),
    ]
    for raw_txt, y0, align in items:
        if not raw_txt:
            continue
        txt = raw_txt.replace("{n}", str(num)).replace("{total}", str(total))
        box = fitz.Rect(mx, y0, max(mx + 40.0, pw - mx), y0 + box_h)
        kw = {"fontsize": fsize, "color": col, "fontname": fname, "align": align, "overlay": True}
        if ffile:
            kw["fontfile"] = ffile
        page.insert_textbox(box, txt, **kw)


_WM_PNG_CACHE = {}


def _apply_watermark_to_page(fitz, page, wm):
    text = str(wm.get("text") or "").strip()
    if not text:
        return
    rect = page.rect
    pw, ph = float(rect.width), float(rect.height)
    fsize = max(14.0, min(140.0, float(wm.get("fontSize", 54.0))))
    angle = float(wm.get("angle", 40.0))
    opacity = max(0.04, min(0.85, float(wm.get("opacity", 0.18))))
    col = _hex_to_rgb01(wm.get("color", "#dc2626"), (0.86, 0.15, 0.15))

    # Render watermark via Pillow RGBA image (capped to 1600px max side + cached across pages)
    PILImage = _import_pil()
    if PILImage is not None:
        PILImage.MAX_IMAGE_PIXELS = 35_000_000
        from PIL import ImageDraw, ImageFont
        max_dim = max(pw, ph, 1.0)
        scale = min(2.0, 1600.0 / max_dim)
        w_px = max(200, min(1600, int(pw * scale)))
        h_px = max(200, min(1600, int(ph * scale)))
        cache_key = (text, w_px, h_px, round(fsize * scale), round(angle, 1), round(opacity, 2), col)
        png_bytes = _WM_PNG_CACHE.get(cache_key)
        if png_bytes is None:
            img = PILImage.new("RGBA", (w_px, h_px), (0, 0, 0, 0))
            txt_layer = PILImage.new("RGBA", (w_px, h_px), (0, 0, 0, 0))
            draw = ImageDraw.Draw(txt_layer)
            ttf_path = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
            try:
                font = ImageFont.truetype(ttf_path, max(10, int(fsize * scale))) if os.path.isfile(ttf_path) else ImageFont.load_default()
            except Exception:
                font = ImageFont.load_default()
            bbox = draw.textbbox((0, 0), text, font=font)
            tw = bbox[2] - bbox[0]
            th = bbox[3] - bbox[1]
            rgba = (int(col[0] * 255), int(col[1] * 255), int(col[2] * 255), int(opacity * 255))
            draw.text(((w_px - tw) / 2, (h_px - th) / 2), text, font=font, fill=rgba)
            rotated = txt_layer.rotate(angle, resample=PILImage.BICUBIC, expand=False)
            img.alpha_composite(rotated)
            buf = io.BytesIO()
            img.save(buf, format="PNG")
            png_bytes = buf.getvalue()
            if len(_WM_PNG_CACHE) > 24:
                _WM_PNG_CACHE.clear()
            _WM_PNG_CACHE[cache_key] = png_bytes
        page.insert_image(rect, stream=png_bytes, keep_proportion=False, overlay=True)
        return

    # Vector fallback if PIL unavailable
    fname, ffile = _resolve_font("sans", True, False)
    center = fitz.Point(pw / 2.0, ph / 2.0)
    kw = {
        "fontsize": fsize,
        "color": col,
        "fontname": fname,
        "morph": (center, fitz.Matrix(angle)),
        "overlay": True,
    }
    if ffile:
        kw["fontfile"] = ffile
    page.insert_text(fitz.Point(pw * 0.22, ph * 0.52), text, **kw)


def _apply_page_number_to_page(fitz, page, pn_cfg, num, total):
    fmt = str(pn_cfg.get("format") or "{n} / {total}")
    label = fmt.replace("{n}", str(num)).replace("{total}", str(total))
    pos = str(pn_cfg.get("position") or "bottom-center").lower()
    fsize = max(7.0, min(28.0, float(pn_cfg.get("fontSize", 10.0))))
    col = _hex_to_rgb01(pn_cfg.get("color", "#475569"), (0.28, 0.33, 0.41))
    rect = page.rect
    pw, ph = float(rect.width), float(rect.height)
    margin_x = 28.0
    margin_y = 22.0
    box_h = fsize * 1.6

    if pos.startswith("top"):
        y0 = margin_y * 0.6
    else:
        y0 = max(10.0, ph - margin_y - box_h * 0.5)

    align = 1  # center
    if pos.endswith("left"):
        align = 0
    elif pos.endswith("right"):
        align = 2

    box = fitz.Rect(margin_x, y0, max(margin_x + 40.0, pw - margin_x), y0 + box_h)
    fname, ffile = _resolve_font("sans", False, False)
    kw = {"fontsize": fsize, "color": col, "fontname": fname, "align": align, "overlay": True}
    if ffile:
        kw["fontfile"] = ffile
    page.insert_textbox(box, label, **kw)


def _run_ghostscript_compress(in_path, out_path, preset="ebook", grayscale=False):
    import pwd
    gs_bin = shutil.which("gs")
    if not gs_bin:
        raise RuntimeError("Ghostscript (gs) is not installed.")
    gs_setting = GS_PRESETS.get(str(preset).lower(), "/ebook")

    drop_uid = drop_gid = None
    gs_box = None
    work_in = in_path
    work_out = out_path
    if os.geteuid() == 0:
        try:
            pw = pwd.getpwnam("nobody")
            drop_uid, drop_gid = pw.pw_uid, pw.pw_gid
            gs_box = tempfile.mkdtemp(prefix="isrgs_")
            os.chown(gs_box, drop_uid, drop_gid)
            os.chmod(gs_box, 0o700)
            work_in = os.path.join(gs_box, "in.pdf")
            work_out = os.path.join(gs_box, "out.pdf")
            shutil.copyfile(in_path, work_in)
            os.chown(work_in, drop_uid, drop_gid)
            os.chmod(work_in, 0o600)
        except Exception:
            if gs_box:
                shutil.rmtree(gs_box, ignore_errors=True)
                gs_box = None
            drop_uid = drop_gid = None
            work_in, work_out = in_path, out_path

    try:
        cmd = [
            gs_bin,
            "-dSAFER",
            "-sDEVICE=pdfwrite",
            "-dCompatibilityLevel=1.4",
            f"-dPDFSETTINGS={gs_setting}",
            "-dNOPAUSE",
            "-dQUIET",
            "-dBATCH",
            "-dDetectDuplicateImages=true",
            "-dCompressFonts=true",
            "-dSubsetFonts=true",
        ]
        if grayscale:
            cmd.extend([
                "-sColorConversionStrategy=Gray",
                "-dProcessColorModel=/DeviceGray",
            ])
        cmd.extend([
            f"-sOutputFile={work_out}",
            work_in,
        ])
        run_kw = {"capture_output": True, "text": True, "timeout": 180}
        if drop_uid is not None:
            run_kw["user"] = drop_uid
            run_kw["group"] = drop_gid
            run_kw["cwd"] = gs_box
        r = subprocess.run(cmd, **run_kw)
        if r.returncode != 0 or not os.path.isfile(work_out) or os.path.getsize(work_out) == 0:
            err = (r.stderr or r.stdout or "Ghostscript failed").strip()
            raise RuntimeError(f"PDF compression failed: {err[:400]}")
        if gs_box:
            shutil.copyfile(work_out, out_path)
    finally:
        if gs_box:
            shutil.rmtree(gs_box, ignore_errors=True)


def _write_temp_and_commit(tmp_src_path, commit_fn):
    try:
        commit_fn(tmp_src_path)
    finally:
        try:
            if os.path.exists(tmp_src_path):
                os.unlink(tmp_src_path)
        except OSError:
            pass


def pdf_save_edited(src_path, ops, commit_fn, password=""):
    """
    Applies page reordering/rotation/insertion/deletion, per-page annotations & redactions,
    optional watermark, page numbers, metadata, Ghostscript compression, and AES-256 encryption.
    Calls commit_fn(temp_output_pdf_path) to write to the user's share with proper permissions/quotas.
    """
    fitz = ensure_pdf_stack()
    src_doc = None
    orig_size = 0
    if src_path and os.path.isfile(src_path):
        orig_size = os.path.getsize(src_path)
        src_doc = fitz.open(src_path)
        if src_doc.needs_pass:
            if not password or not src_doc.authenticate(password):
                src_doc.close()
                raise RuntimeError("PASSWORD_REQUIRED")

    out_doc = fitz.open()
    tmp_dir = tempfile.mkdtemp(prefix="isrpdf_")
    try:
        page_specs = ops.get("pages")
        if not page_specs:
            if src_doc is not None and len(src_doc) > 0:
                page_specs = [{"src": i, "rot": 0, "annotations": []} for i in range(len(src_doc))]
            else:
                page_specs = [{"blank": True, "w": 595.0, "h": 842.0, "rot": 0, "annotations": []}]

        if len(page_specs) > 2000:
            raise RuntimeError("Too many pages (max 2000).")

        for spec in page_specs:
            is_blank = bool(spec.get("blank", False))
            extra_rot = int(spec.get("rot", 0)) % 360
            if is_blank or src_doc is None:
                bw = max(72.0, min(4000.0, float(spec.get("w", 595.0))))
                bh = max(72.0, min(4000.0, float(spec.get("h", 842.0))))
                pg = out_doc.new_page(width=bw, height=bh)
                if extra_rot:
                    pg.set_rotation(extra_rot)
            else:
                src_idx = int(spec.get("src", 0))
                if src_idx < 0 or src_idx >= len(src_doc):
                    continue
                out_doc.insert_pdf(src_doc, from_page=src_idx, to_page=src_idx)
                pg = out_doc[-1]
                if extra_rot:
                    pg.set_rotation((pg.rotation + extra_rot) % 360)

            anns = spec.get("annotations") or []
            needs_redact = False
            for ann in anns:
                if _apply_annotation(fitz, pg, ann):
                    needs_redact = True
            if needs_redact:
                pg.apply_redactions(images=fitz.PDF_REDACT_IMAGE_NONE)

        if len(out_doc) == 0:
            out_doc.new_page(width=595.0, height=842.0)

        # Global watermark
        wm = ops.get("watermark") or {}
        if wm.get("enabled") and str(wm.get("text") or "").strip():
            for pg in out_doc:
                _apply_watermark_to_page(fitz, pg, wm)

        # Global header & footer
        hf = ops.get("headerFooter") or {}
        if hf.get("enabled"):
            hf_skip_first = bool(hf.get("skipFirst", False))
            for i, pg in enumerate(out_doc):
                if hf_skip_first and i == 0:
                    continue
                _apply_header_footer_to_page(fitz, pg, hf, i + 1, len(out_doc))

        # Global page numbers
        pn = ops.get("pageNumbers") or {}
        if pn.get("enabled"):
            start_n = int(pn.get("start", 1))
            skip_first = bool(pn.get("skipFirst", False))
            total_n = len(out_doc) + start_n - 1 - (1 if skip_first else 0)
            for i, pg in enumerate(out_doc):
                if skip_first and i == 0:
                    continue
                pnum = start_n + i - (1 if skip_first else 0)
                _apply_page_number_to_page(fitz, pg, pn, pnum, max(1, total_n))

        # Metadata (or privacy strip)
        strip_meta = bool(ops.get("stripMetadata", False))
        if strip_meta:
            out_doc.set_metadata({"title": "", "author": "", "subject": "", "keywords": "", "creator": "", "producer": ""})
        else:
            meta_in = ops.get("metadata")
            if isinstance(meta_in, dict):
                cur_meta = out_doc.metadata or {}
                for k in ("title", "author", "subject", "keywords"):
                    if k in meta_in:
                        cur_meta[k] = str(meta_in[k] or "")
                cur_meta["producer"] = "IsrBox PDF Studio"
                out_doc.set_metadata(cur_meta)

        stage1 = os.path.join(tmp_dir, "stage1.pdf")
        out_doc.save(stage1, garbage=4, deflate=True, clean=True)
        out_doc.close()
        out_doc = None
        if src_doc is not None:
            src_doc.close()
            src_doc = None

        cur_file = stage1
        compress_preset = str(ops.get("compress") or "none").lower()
        grayscale = bool(ops.get("grayscale", False))
        if compress_preset in GS_PRESETS or grayscale:
            stage2 = os.path.join(tmp_dir, "stage2.pdf")
            eff_preset = compress_preset if compress_preset in GS_PRESETS else "printer"
            _run_ghostscript_compress(cur_file, stage2, preset=eff_preset, grayscale=grayscale)
            cur_file = stage2

        sec = ops.get("security") or {}
        sec_mode = str(sec.get("mode") or "keep").lower()
        if sec_mode == "protect":
            upw = str(sec.get("userPassword") or "")
            opw = str(sec.get("ownerPassword") or "") or upw
            if not upw and not opw:
                raise RuntimeError("Please specify a password to protect the PDF.")
            stage3 = os.path.join(tmp_dir, "stage3.pdf")
            enc_doc = fitz.open(cur_file)
            try:
                perms = fitz.PDF_PERM_ACCESSIBILITY
                if sec.get("allowPrint", True):
                    perms |= fitz.PDF_PERM_PRINT
                if sec.get("allowCopy", True):
                    perms |= fitz.PDF_PERM_COPY
                if sec.get("allowAnnotate", True):
                    perms |= fitz.PDF_PERM_ANNOTATE
                enc_doc.save(
                    stage3,
                    encryption=fitz.PDF_ENCRYPT_AES_256,
                    user_pw=upw,
                    owner_pw=opw,
                    permissions=perms,
                    garbage=3,
                    deflate=True,
                )
            finally:
                enc_doc.close()
            cur_file = stage3

        final_size = os.path.getsize(cur_file)
        saved_pct = round((1.0 - (final_size / orig_size)) * 100.0, 1) if orig_size > 0 else 0.0
        commit_fn(cur_file)
        return {
            "ok": True,
            "original_size": orig_size,
            "final_size": final_size,
            "saved_pct": saved_pct,
        }
    finally:
        if out_doc is not None:
            try:
                out_doc.close()
            except Exception:
                pass
        if src_doc is not None:
            try:
                src_doc.close()
            except Exception:
                pass
        shutil.rmtree(tmp_dir, ignore_errors=True)


def pdf_create_blank(size="A4", orientation="portrait", pages=1, commit_fn=None):
    fitz = ensure_pdf_stack()
    w, h = PAGE_SIZES.get(size, PAGE_SIZES["A4"])
    if str(orientation).lower() == "landscape":
        w, h = h, w
    n = max(1, min(100, int(pages)))
    tmp_dir = tempfile.mkdtemp(prefix="isrpdf_new_")
    try:
        doc = fitz.open()
        for _ in range(n):
            doc.new_page(width=w, height=h)
        doc.set_metadata({"creator": "IsrBox PDF Studio", "producer": "IsrBox PDF Studio"})
        out_p = os.path.join(tmp_dir, "new.pdf")
        doc.save(out_p, deflate=True)
        doc.close()
        sz = os.path.getsize(out_p)
        if commit_fn:
            commit_fn(out_p)
        return {"ok": True, "page_count": n, "file_size": sz}
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def pdf_merge(src_paths, commit_fn):
    fitz = ensure_pdf_stack()
    if len(src_paths) < 2:
        raise RuntimeError("Select at least 2 PDF files to merge.")
    tmp_dir = tempfile.mkdtemp(prefix="isrpdf_merge_")
    merged = fitz.open()
    try:
        total_pages = 0
        for p in src_paths:
            d = fitz.open(p)
            try:
                if d.needs_pass:
                    raise RuntimeError(f"Cannot merge password-protected PDF: {os.path.basename(p)}")
                merged.insert_pdf(d)
                total_pages += len(d)
            finally:
                d.close()
        out_p = os.path.join(tmp_dir, "merged.pdf")
        merged.save(out_p, garbage=4, deflate=True)
        merged.close()
        merged = None
        sz = os.path.getsize(out_p)
        commit_fn(out_p)
        return {"ok": True, "page_count": total_pages, "file_size": sz, "merged_files": len(src_paths)}
    finally:
        if merged is not None:
            try:
                merged.close()
            except Exception:
                pass
        shutil.rmtree(tmp_dir, ignore_errors=True)


def pdf_split(src_path, ranges_str, base_name, commit_item_fn, password=""):
    fitz, doc, _ = _open_pdf(src_path, password=password)
    tmp_dir = tempfile.mkdtemp(prefix="isrpdf_split_")
    try:
        groups = parse_page_ranges(ranges_str, len(doc))
        if len(groups) > 100:
            raise RuntimeError("Too many output files (max 100 per split).")
        safe_base = re.sub(r"[^a-zA-Z0-9._-]", "_", (base_name or "split").strip()) or "split"
        created = []
        for idx, page_list in enumerate(groups, start=1):
            part = fitz.open()
            for pi in page_list:
                part.insert_pdf(doc, from_page=pi, to_page=pi)
            if len(page_list) == 1:
                suffix = f"p{page_list[0] + 1}"
            else:
                suffix = f"p{page_list[0] + 1}-{page_list[-1] + 1}"
            fname = f"{safe_base}_{suffix}.pdf"
            out_p = os.path.join(tmp_dir, f"part_{idx}.pdf")
            part.save(out_p, garbage=3, deflate=True)
            part.close()
            commit_item_fn(out_p, fname)
            created.append(fname)
        return {"ok": True, "files": created, "count": len(created)}
    finally:
        doc.close()
        shutil.rmtree(tmp_dir, ignore_errors=True)


def pdf_images_to_pdf(image_paths, commit_fn, page_mode="fit"):
    fitz = ensure_pdf_stack()
    PILImage = _import_pil()
    if not image_paths:
        raise RuntimeError("Select at least one image.")
    tmp_dir = tempfile.mkdtemp(prefix="isrpdf_i2p_")
    doc = fitz.open()
    try:
        for idx, p in enumerate(image_paths):
            if not os.path.isfile(p):
                continue
            img_bytes = None
            w_px, h_px = 0, 0
            if PILImage is not None:
                with PILImage.open(p) as im:
                    if im.mode in ("RGBA", "LA", "P"):
                        bg = PILImage.new("RGB", im.size, (255, 255, 255))
                        rgba = im.convert("RGBA")
                        bg.paste(rgba, mask=rgba.split()[-1])
                        im_rgb = bg
                    else:
                        im_rgb = im.convert("RGB")
                    w_px, h_px = im_rgb.size
                    buf = io.BytesIO()
                    im_rgb.save(buf, format="JPEG", quality=90)
                    img_bytes = buf.getvalue()
            else:
                with open(p, "rb") as f:
                    img_bytes = f.read()
                w_px, h_px = 595, 842

            if page_mode == "a4":
                pw, ph = PAGE_SIZES["A4"]
                if w_px > h_px:
                    pw, ph = ph, pw
                pg = doc.new_page(width=pw, height=ph)
                margin = 24.0
                avail_w, avail_h = pw - 2 * margin, ph - 2 * margin
                scale = min(avail_w / max(1, w_px), avail_h / max(1, h_px))
                dw, dh = w_px * scale, h_px * scale
                x0 = (pw - dw) / 2.0
                y0 = (ph - dh) / 2.0
                pg.insert_image(fitz.Rect(x0, y0, x0 + dw, y0 + dh), stream=img_bytes)
            else:
                pt_w = max(72.0, round(w_px * 72.0 / 96.0, 2))
                pt_h = max(72.0, round(h_px * 72.0 / 96.0, 2))
                pg = doc.new_page(width=pt_w, height=pt_h)
                pg.insert_image(fitz.Rect(0, 0, pt_w, pt_h), stream=img_bytes)

        if len(doc) == 0:
            raise RuntimeError("No valid images could be read.")
        out_p = os.path.join(tmp_dir, "images.pdf")
        doc.save(out_p, garbage=3, deflate=True)
        n_pages = len(doc)
        doc.close()
        doc = None
        sz = os.path.getsize(out_p)
        commit_fn(out_p)
        return {"ok": True, "page_count": n_pages, "file_size": sz}
    finally:
        if doc is not None:
            try:
                doc.close()
            except Exception:
                pass
        shutil.rmtree(tmp_dir, ignore_errors=True)


def pdf_to_images(src_path, base_name, commit_item_fn, fmt="png", dpi=150, pages_spec="all", password=""):
    fitz, doc, _ = _open_pdf(src_path, password=password)
    PILImage = _import_pil()
    tmp_dir = tempfile.mkdtemp(prefix="isrpdf_p2i_")
    try:
        groups = parse_page_ranges(pages_spec, len(doc))
        flat_pages = []
        for g in groups:
            for pi in g:
                if pi not in flat_pages:
                    flat_pages.append(pi)
        if len(flat_pages) > 100:
            raise RuntimeError("Maximum 100 pages can be exported to images at once.")
        fmt_l = str(fmt or "png").lower()
        if fmt_l not in ("png", "jpg", "jpeg", "webp"):
            fmt_l = "png"
        ext = "jpg" if fmt_l in ("jpg", "jpeg") else fmt_l
        dpi_c = max(72, min(300, int(dpi)))
        safe_base = re.sub(r"[^a-zA-Z0-9._-]", "_", (base_name or "page").strip()) or "page"
        created = []
        for pi in flat_pages:
            pix = doc[pi].get_pixmap(dpi=dpi_c, alpha=False)
            fname = f"{safe_base}_page_{pi + 1:03d}.{ext}"
            out_p = os.path.join(tmp_dir, fname)
            if ext == "png":
                pix.save(out_p)
            elif ext == "jpg":
                with open(out_p, "wb") as f:
                    f.write(pix.tobytes("jpeg", jpg_quality=88))
            elif ext == "webp":
                if PILImage is None:
                    raise RuntimeError("Pillow is required for WebP export.")
                im = PILImage.frombytes("RGB", [pix.width, pix.height], pix.samples)
                im.save(out_p, format="WEBP", quality=86)
            commit_item_fn(out_p, fname)
            created.append(fname)
        return {"ok": True, "files": created, "count": len(created)}
    finally:
        doc.close()
        shutil.rmtree(tmp_dir, ignore_errors=True)


def pdf_compress_file(src_path, preset, commit_fn, password=""):
    fitz, doc, _ = _open_pdf(src_path, password=password)
    orig_size = os.path.getsize(src_path)
    tmp_dir = tempfile.mkdtemp(prefix="isrpdf_cmp_")
    try:
        dec_path = os.path.join(tmp_dir, "in.pdf")
        doc.save(dec_path, garbage=3, deflate=True)
        doc.close()
        doc = None
        out_path = os.path.join(tmp_dir, "compressed.pdf")
        _run_ghostscript_compress(dec_path, out_path, preset=preset)
        final_size = os.path.getsize(out_path)
        saved_pct = round((1.0 - (final_size / orig_size)) * 100.0, 1) if orig_size > 0 else 0.0
        commit_fn(out_path)
        return {
            "ok": True,
            "original_size": orig_size,
            "final_size": final_size,
            "saved_pct": saved_pct,
        }
    finally:
        if doc is not None:
            try:
                doc.close()
            except Exception:
                pass
        shutil.rmtree(tmp_dir, ignore_errors=True)

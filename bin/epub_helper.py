import os, re, json, uuid, pwd, zipfile, base64, posixpath, datetime, html as html_lib
import xml.etree.ElementTree as ET


_ALLOWED_IMG_MIMES = {
    "image/jpeg": "jpg",
    "image/jpg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
}


_MAX_EPUB_UNCOMPRESSED = 50 * 1024 * 1024  # 50 MB total uncompressed read cap
_MAX_EPUB_ENTRY_BYTES = 10 * 1024 * 1024   # 10 MB per member


def _safe_zip_read(zf, member_name, budget, max_entry=_MAX_EPUB_ENTRY_BYTES):
    """Read a ZIP member with strict streaming size caps to defeat zip bombs."""
    info = zf.getinfo(member_name)
    if info.file_size > max_entry or budget["used"] + info.file_size > _MAX_EPUB_UNCOMPRESSED:
        raise RuntimeError("EPUB archive exceeds safe uncompressed size limit.")
    chunks = []
    total = 0
    with zf.open(info, "r") as fp:
        while True:
            blk = fp.read(65536)
            if not blk:
                break
            total += len(blk)
            if total > max_entry or budget["used"] + total > _MAX_EPUB_UNCOMPRESSED:
                raise RuntimeError("EPUB archive exceeds safe uncompressed size limit.")
            chunks.append(blk)
    budget["used"] += total
    return b"".join(chunks)


def _safe_xml_fromstring(raw_bytes):
    if isinstance(raw_bytes, bytes):
        txt_chk = raw_bytes.replace(b"\x00", b"").lower()
        if b"<!entity" in txt_chk or b"<!doctype" in txt_chk:
            raise RuntimeError("XML entity/DOCTYPE declarations are forbidden in EPUB metadata.")
    else:
        low = str(raw_bytes).lower()
        if "<!entity" in low or "<!doctype" in low:
            raise RuntimeError("XML entity/DOCTYPE declarations are forbidden in EPUB metadata.")
    return ET.fromstring(raw_bytes)


def _inline_chapter_images(body_html, ch_href, zf, names, budget=None):
    """Inline relative image src references from the EPUB archive as safe data URIs."""
    ch_dir = posixpath.dirname(ch_href)
    if budget is None:
        budget = {"used": 0}

    def _repl(m):
        prefix, raw_src, suffix = m.group(1), m.group(2), m.group(3)
        src = raw_src.strip()
        if not src or src.startswith(("data:", "http://", "https://", "#")):
            return m.group(0)
        resolved = posixpath.normpath(posixpath.join(ch_dir, src)) if ch_dir else posixpath.normpath(src)
        resolved = resolved.lstrip("/")
        if resolved not in names:
            return m.group(0)
        ext = posixpath.splitext(resolved)[1].lower().lstrip(".")
        mime_map = {"jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp", "gif": "image/gif"}
        mime = mime_map.get(ext)
        if not mime:
            return m.group(0)
        try:
            raw = _safe_zip_read(zf, resolved, budget, max_entry=8 * 1024 * 1024)
            b64 = base64.b64encode(raw).decode("ascii")
            return f'{prefix}data:{mime};base64,{b64}{suffix}'
        except Exception:
            return m.group(0)

    return re.sub(r'(<img\b[^>]*?\bsrc=["\'])([^"\']+)(["\'])', _repl, body_html, flags=re.I)


def _extract_chapter_images(body_html, img_store):
    """Extract base64 data:image/* URIs from chapter HTML into OEBPS/images/ entries."""
    def _repl(m):
        prefix, raw_mime, b64_data, suffix = m.group(1), m.group(2).lower(), m.group(3), m.group(4)
        norm_mime = "image/jpeg" if raw_mime == "image/jpg" else raw_mime
        ext = _ALLOWED_IMG_MIMES.get(norm_mime)
        if not ext:
            return m.group(0)
        try:
            raw = base64.b64decode(re.sub(r"\s+", "", b64_data))
        except Exception:
            return m.group(0)
        idx = len(img_store) + 1
        fname = f"images/img_{idx}.{ext}"
        img_store.append({"id": f"img_{idx}", "href": fname, "mime": norm_mime, "data": raw})
        return f"{prefix}{fname}{suffix}"

    return re.sub(
        r'(<img\b[^>]*?\bsrc=["\'])data:(image/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)(["\'])',
        _repl,
        body_html,
        flags=re.I,
    )


def _xhtml_safe_body(raw_html):
    """Normalize common HTML5 void tags and strip invalid XML control chars for strict e-readers."""
    s = str(raw_html or "")
    s = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", s)
    s = re.sub(r"<(br|hr|wbr)(\s[^>]*)?(?<!/)>", r"<\1\2/>", s, flags=re.I)
    s = re.sub(r"<(img|col)(\s[^>]*?)(?<!/)>", r"<\1\2/>", s, flags=re.I)
    s = s.replace("&nbsp;", "&#160;")
    return s


def _inject_h2_anchors(body_html, chap_idx):
    """Ensure every <h2> heading has a stable id and return (updated_html, [(id, title), ...])."""
    subs = []
    sec_num = 0

    def _repl(m):
        nonlocal sec_num
        attrs, inner = m.group(1) or "", m.group(2) or ""
        plain = html_lib.unescape(re.sub(r"<[^>]+>", "", inner)).strip()
        if not plain:
            return m.group(0)
        sec_num += 1
        m_id = re.search(r'\bid=["\']([^"\']+)["\']', attrs, re.I)
        if m_id:
            aid = m_id.group(1)
            subs.append((aid, plain))
            return m.group(0)
        aid = f"c{chap_idx}_s{sec_num}"
        subs.append((aid, plain))
        return f'<h2 id="{aid}"{attrs}>{inner}</h2>'

    updated = re.sub(r"<h2(\b[^>]*)>(.*?)</h2>", _repl, body_html, flags=re.I | re.S)
    return updated, subs


def read_epub_file(target_path, base_real):
    if target_path == base_real or not os.path.isfile(target_path):
        raise RuntimeError("EPUB file not found.")

    meta = {
        "title": os.path.splitext(os.path.basename(target_path))[0],
        "subtitle": "",
        "author": "",
        "language": "en",
        "direction": "ltr",
        "publisher": "",
        "description": "",
        "isbn": "",
        "rights": "",
        "subjects": "",
        "pubdate": "",
        "series": "",
        "series_index": "",
    }
    chapters = []
    css_parts = []
    cover_b64 = ""
    studio_meta = {}

    with zipfile.ZipFile(target_path, "r") as zf:
        budget = {"used": 0}
        names = set(zf.namelist())
        if "META-INF/isrbox-studio.json" in names:
            try:
                raw_sm = _safe_zip_read(zf, "META-INF/isrbox-studio.json", budget, max_entry=1024 * 1024)
                parsed_sm = json.loads(raw_sm.decode("utf-8", errors="replace"))
                if isinstance(parsed_sm, dict):
                    studio_meta = parsed_sm
            except Exception:
                pass
        opf_path = ""
        if "META-INF/container.xml" in names:
            try:
                croot = _safe_xml_fromstring(_safe_zip_read(zf, "META-INF/container.xml", budget, max_entry=1024 * 1024))
                rf = croot.find(".//{urn:oasis:names:tc:opendocument:xmlns:container}rootfile")
                if rf is not None:
                    opf_path = rf.attrib.get("full-path", "")
            except Exception:
                pass
        if not opf_path:
            for n in names:
                if n.lower().endswith(".opf"):
                    opf_path = n
                    break

        opf_dir = posixpath.dirname(opf_path) if opf_path else ""
        manifest = {}
        spine_ids = []
        cover_id = ""
        subjects = []

        if opf_path and opf_path in names:
            try:
                oroot = _safe_xml_fromstring(_safe_zip_read(zf, opf_path, budget, max_entry=2 * 1024 * 1024))

                def _txt(tag):
                    el = oroot.find(f".//{{http://purl.org/dc/elements/1.1/}}{tag}")
                    return (el.text or "").strip() if el is not None else ""

                meta["title"] = _txt("title") or meta["title"]
                meta["author"] = _txt("creator")
                meta["language"] = _txt("language") or "en"
                meta["publisher"] = _txt("publisher")
                meta["description"] = _txt("description")
                meta["rights"] = _txt("rights")
                meta["pubdate"] = _txt("date")

                ident = _txt("identifier")
                if ident and not ident.lower().startswith("urn:uuid:"):
                    meta["isbn"] = ident

                for subj in oroot.findall(".//{http://purl.org/dc/elements/1.1/}subject"):
                    val = (subj.text or "").strip()
                    if val:
                        subjects.append(val)
                meta["subjects"] = ", ".join(subjects)

                for m_el in oroot.iter():
                    t_low = m_el.tag.split("}")[-1].lower()
                    if t_low == "spine":
                        ppd = (m_el.attrib.get("page-progression-direction") or "").strip().lower()
                        if ppd in ("rtl", "ltr"):
                            meta["direction"] = ppd
                    elif t_low == "meta":
                        m_name = m_el.attrib.get("name", "")
                        m_prop = m_el.attrib.get("property", "")
                        if m_name == "cover":
                            cover_id = m_el.attrib.get("content", "")
                        elif m_name == "calibre:series" or m_prop == "belongs-to-collection":
                            meta["series"] = (m_el.attrib.get("content") or m_el.text or "").strip()
                        elif m_name == "calibre:series_index" or m_prop == "group-position":
                            meta["series_index"] = (m_el.attrib.get("content") or m_el.text or "").strip()
                        elif m_name == "isrbox:subtitle" or m_prop == "title-type":
                            if m_name == "isrbox:subtitle":
                                meta["subtitle"] = (m_el.attrib.get("content") or "").strip()
                    elif t_low == "item":
                        iid = m_el.attrib.get("id", "")
                        href = m_el.attrib.get("href", "")
                        mtype = m_el.attrib.get("media-type", "")
                        props = m_el.attrib.get("properties", "")
                        if iid and href:
                            full_h = posixpath.normpath(posixpath.join(opf_dir, href)) if opf_dir else href
                            manifest[iid] = {"href": full_h, "type": mtype, "props": props}
                            if "cover-image" in props:
                                cover_id = iid
                    elif t_low == "itemref":
                        idref = m_el.attrib.get("idref", "")
                        if idref:
                            spine_ids.append(idref)
            except Exception:
                pass

        if meta["direction"] != "rtl":
            lang_low = (meta.get("language") or "").lower()
            if lang_low.startswith(("he", "iw", "ar", "fa", "ur")):
                meta["direction"] = "rtl"

        for item in manifest.values():
            if "css" in item["type"] and item["href"] in names:
                try:
                    part = _safe_zip_read(zf, item["href"], budget, max_entry=2 * 1024 * 1024).decode("utf-8", errors="replace").strip()
                    if part:
                        css_parts.append(part)
                except Exception:
                    pass

        if cover_id and cover_id in manifest and manifest[cover_id]["href"] in names:
            c_item = manifest[cover_id]
            try:
                raw_img = _safe_zip_read(zf, c_item["href"], budget, max_entry=10 * 1024 * 1024)
                raw_mtype = (c_item["type"] or "").strip().lower()
                mtype = raw_mtype if raw_mtype in ("image/jpeg", "image/png", "image/webp", "image/gif") else "image/jpeg"
                cover_b64 = f"data:{mtype};base64," + base64.b64encode(raw_img).decode("ascii")
            except Exception:
                pass

        ch_studio_list = studio_meta.get("chapters") if isinstance(studio_meta.get("chapters"), list) else []
        idx = 1
        for sid in spine_ids:
            item = manifest.get(sid)
            if not item or item["href"] not in names or "nav" in item.get("props", ""):
                continue
            if sid.lower() == "cover" and cover_b64:
                continue
            raw_html = _safe_zip_read(zf, item["href"], budget, max_entry=5 * 1024 * 1024).decode("utf-8", errors="replace")
            m_h1 = re.search(r"<h[12][^>]*>(.*?)</h[12]>", raw_html, re.I | re.S)
            m_title = re.search(r"<title[^>]*>(.*?)</title>", raw_html, re.I | re.S)
            ch_title = ""
            if m_h1:
                ch_title = html_lib.unescape(re.sub(r"<[^>]+>", "", m_h1.group(1)).strip())
            if not ch_title and m_title:
                ch_title = html_lib.unescape(re.sub(r"<[^>]+>", "", m_title.group(1)).strip())
            if not ch_title:
                ch_title = f"Chapter {idx}"
            m_body = re.search(r"<body[^>]*>(.*?)</body>", raw_html, re.I | re.S)
            body_html = m_body.group(1).strip() if m_body else raw_html.strip()
            body_html = _inline_chapter_images(body_html, item["href"], zf, names, budget=budget)
            ch_extra = ch_studio_list[idx - 1] if (idx - 1) < len(ch_studio_list) and isinstance(ch_studio_list[idx - 1], dict) else {}
            ch_status = ch_extra.get("status") if ch_extra.get("status") in ("draft", "review", "done") else "draft"
            ch_note = str(ch_extra.get("note") or "")
            chapters.append({"id": f"chap_{idx}", "title": ch_title, "html": body_html, "status": ch_status, "note": ch_note})
            idx += 1

    if not chapters:
        chapters = [{"id": "chap_1", "title": "Chapter 1", "html": "<h1>Chapter 1</h1><p></p>", "status": "draft", "note": ""}]
    css_text = "\n\n".join(css_parts).strip()
    if not css_text:
        css_text = "body { font-family: Georgia, serif; line-height: 1.65; margin: 1.2em; }\nh1, h2, h3 { font-family: sans-serif; }\np { text-indent: 1.2em; margin: 0.4em 0; }\n"

    return {
        "name": os.path.basename(target_path),
        "rel": os.path.relpath(target_path, base_real).replace(os.sep, "/"),
        "metadata": meta,
        "chapters": chapters,
        "css": css_text,
        "cover_b64": cover_b64,
    }


def save_epub_file(username, target_path, base_real, payload_json):
    os.makedirs(os.path.dirname(target_path), exist_ok=True)
    data = json.loads(payload_json)
    meta = data.get("metadata") or {}
    chapters = data.get("chapters") or [{"title": "Chapter 1", "html": "<h1>Chapter 1</h1><p></p>"}]
    css_text = data.get("css") or "body { font-family: Georgia, serif; line-height: 1.6; }"
    cover_b64 = data.get("cover_b64") or ""

    isbn_raw = str(meta.get("isbn") or "").strip()
    book_uid = html_lib.escape(isbn_raw) if isbn_raw else ("urn:uuid:" + str(uuid.uuid4()))
    title = html_lib.escape(str(meta.get("title") or "Untitled"))
    subtitle = html_lib.escape(str(meta.get("subtitle") or "").strip())
    author = html_lib.escape(str(meta.get("author") or username))
    lang = html_lib.escape(str(meta.get("language") or "en"))
    direction = "rtl" if str(meta.get("direction") or "").strip().lower() == "rtl" else "ltr"
    dir_attr = f' dir="{direction}"' if direction == "rtl" else ""
    publisher = html_lib.escape(str(meta.get("publisher") or "").strip())
    desc = html_lib.escape(str(meta.get("description") or "").strip())
    rights = html_lib.escape(str(meta.get("rights") or "").strip())
    pubdate = html_lib.escape(str(meta.get("pubdate") or "").strip())
    series = html_lib.escape(str(meta.get("series") or "").strip())
    series_index = html_lib.escape(str(meta.get("series_index") or "").strip())
    subjects_raw = str(meta.get("subjects") or "").strip()
    subject_tags = [
        f"<dc:subject>{html_lib.escape(s.strip())}</dc:subject>"
        for s in re.split(r"[,;]", subjects_raw)
        if s.strip()
    ]
    now_iso = datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")

    cover_bytes = None
    cover_ext = "jpg"
    cover_mime = "image/jpeg"
    if cover_b64.startswith("data:image/"):
        m = re.match(r"^data:(image/(?:jpeg|jpg|png|webp|gif));base64,(.*)$", cover_b64, re.I | re.S)
        if m:
            raw_mime = m.group(1).lower()
            cover_mime = "image/jpeg" if raw_mime == "image/jpg" else raw_mime
            cover_ext = _ALLOWED_IMG_MIMES.get(cover_mime, "jpg")
            cover_bytes = base64.b64decode(m.group(2))

    tmp_epub = target_path + ".tmp_" + os.urandom(6).hex()
    try:
        with zipfile.ZipFile(tmp_epub, "w") as zf:
            zf.writestr("mimetype", "application/epub+zip", compress_type=zipfile.ZIP_STORED)
            zf.writestr("META-INF/container.xml", (
                '<?xml version="1.0" encoding="UTF-8"?>\n'
                '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n'
                '  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>\n'
                '</container>'
            ), compress_type=zipfile.ZIP_DEFLATED)
            zf.writestr("OEBPS/style.css", css_text.encode("utf-8"), compress_type=zipfile.ZIP_DEFLATED)

            manifest_items = [
                '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
                '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
                '<item id="css" href="style.css" media-type="text/css"/>',
            ]
            spine_items, nav_lis, ncx_points = [], [], []
            meta_cover_tag = ""

            if cover_bytes:
                cover_fname = f"cover.{cover_ext}"
                zf.writestr(f"OEBPS/{cover_fname}", cover_bytes, compress_type=zipfile.ZIP_DEFLATED)
                manifest_items.append(f'<item id="cover-img" href="{cover_fname}" media-type="{cover_mime}" properties="cover-image"/>')
                manifest_items.append('<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>')
                spine_items.append('<itemref idref="cover"/>')
                meta_cover_tag = '<meta name="cover" content="cover-img"/>'
                cover_html = (
                    f'<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n'
                    f'<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="{lang}"{dir_attr}>\n'
                    f'<head><meta charset="UTF-8"/><title>Cover</title><style>body{{margin:0;text-align:center}}img{{max-width:100%;max-height:100vh}}</style></head>\n'
                    f'<body><img src="{cover_fname}" alt="Cover"/></body></html>'
                )
                zf.writestr("OEBPS/cover.xhtml", cover_html.encode("utf-8"), compress_type=zipfile.ZIP_DEFLATED)

            img_store = []
            studio_chapters = []
            play_order = 0
            has_subheadings = False
            for idx, ch in enumerate(chapters, 1):
                cid = f"chap_{idx}"
                cfname = f"{cid}.xhtml"
                ctitle = html_lib.escape(str(ch.get("title") or f"Chapter {idx}"))
                cbody = _extract_chapter_images(str(ch.get("html") or ""), img_store)
                cbody, subs = _inject_h2_anchors(cbody, idx)
                cbody = _xhtml_safe_body(cbody)
                ch_xhtml = (
                    f'<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n'
                    f'<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="{lang}"{dir_attr}>\n'
                    f'<head><meta charset="UTF-8"/><title>{ctitle}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>\n'
                    f'<body>{cbody}</body></html>'
                )
                zf.writestr(f"OEBPS/{cfname}", ch_xhtml.encode("utf-8"), compress_type=zipfile.ZIP_DEFLATED)
                manifest_items.append(f'<item id="{cid}" href="{cfname}" media-type="application/xhtml+xml"/>')
                spine_items.append(f'<itemref idref="{cid}"/>')
                play_order += 1
                ch_po = play_order
                if subs:
                    has_subheadings = True
                    sub_nav = "\n".join(
                        f'          <li><a href="{cfname}#{html_lib.escape(aid)}">{html_lib.escape(st)}</a></li>'
                        for aid, st in subs
                    )
                    nav_lis.append(f'      <li><a href="{cfname}">{ctitle}</a>\n        <ol>\n{sub_nav}\n        </ol>\n      </li>')
                    sub_ncx_parts = []
                    for s_i, (aid, st) in enumerate(subs, 1):
                        play_order += 1
                        sub_ncx_parts.append(
                            f'      <navPoint id="navPoint-{idx}-{s_i}" playOrder="{play_order}">'
                            f'<navLabel><text>{html_lib.escape(st)}</text></navLabel>'
                            f'<content src="{cfname}#{html_lib.escape(aid)}"/></navPoint>'
                        )
                    ncx_points.append(
                        f'    <navPoint id="navPoint-{idx}" playOrder="{ch_po}">'
                        f'<navLabel><text>{ctitle}</text></navLabel><content src="{cfname}"/>\n'
                        + "\n".join(sub_ncx_parts) + '\n    </navPoint>'
                    )
                else:
                    nav_lis.append(f'      <li><a href="{cfname}">{ctitle}</a></li>')
                    ncx_points.append(
                        f'    <navPoint id="navPoint-{idx}" playOrder="{ch_po}">'
                        f'<navLabel><text>{ctitle}</text></navLabel><content src="{cfname}"/></navPoint>'
                    )
                st_val = ch.get("status") if ch.get("status") in ("draft", "review", "done") else "draft"
                studio_chapters.append({"status": st_val, "note": str(ch.get("note") or "")[:4000]})

            if any(c["status"] != "draft" or c["note"] for c in studio_chapters):
                zf.writestr(
                    "META-INF/isrbox-studio.json",
                    json.dumps({"v": 1, "chapters": studio_chapters}, ensure_ascii=False).encode("utf-8"),
                    compress_type=zipfile.ZIP_DEFLATED,
                )

            for img in img_store:
                zf.writestr(f"OEBPS/{img['href']}", img["data"], compress_type=zipfile.ZIP_DEFLATED)
                manifest_items.append(f'<item id="{img["id"]}" href="{img["href"]}" media-type="{img["mime"]}"/>')

            nav_xhtml = (
                f'<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n'
                f'<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="{lang}"{dir_attr}>\n'
                f'<head><meta charset="UTF-8"/><title>Table of Contents</title></head>\n'
                f'<body><nav epub:type="toc" id="toc"><h1>Table of Contents</h1><ol>\n' + "\n".join(nav_lis) + '\n</ol></nav></body></html>'
            )
            zf.writestr("OEBPS/nav.xhtml", nav_xhtml.encode("utf-8"), compress_type=zipfile.ZIP_DEFLATED)

            ncx_depth = 2 if has_subheadings else 1
            toc_ncx = (
                f'<?xml version="1.0" encoding="UTF-8"?>\n'
                f'<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">\n'
                f'  <head><meta name="dtb:uid" content="{book_uid}"/><meta name="dtb:depth" content="{ncx_depth}"/></head>\n'
                f'  <docTitle><text>{title}</text></docTitle>\n'
                f'  <navMap>\n' + "\n".join(ncx_points) + '\n  </navMap>\n</ncx>'
            )
            zf.writestr("OEBPS/toc.ncx", toc_ncx.encode("utf-8"), compress_type=zipfile.ZIP_DEFLATED)

            extra_meta = []
            if publisher:
                extra_meta.append(f"<dc:publisher>{publisher}</dc:publisher>")
            if desc:
                extra_meta.append(f"<dc:description>{desc}</dc:description>")
            if rights:
                extra_meta.append(f"<dc:rights>{rights}</dc:rights>")
            if pubdate:
                extra_meta.append(f"<dc:date>{pubdate}</dc:date>")
            extra_meta.extend(subject_tags)
            if subtitle:
                extra_meta.append(f'<meta name="isrbox:subtitle" content="{subtitle}"/>')
            if series:
                extra_meta.append(f'<meta name="calibre:series" content="{series}"/>')
                extra_meta.append(f'<meta property="belongs-to-collection" id="c01">{series}</meta>')
            if series_index:
                extra_meta.append(f'<meta name="calibre:series_index" content="{series_index}"/>')
                if series:
                    extra_meta.append(f'<meta refines="#c01" property="group-position">{series_index}</meta>')
            if meta_cover_tag:
                extra_meta.append(meta_cover_tag)

            spine_dir = f' page-progression-direction="{direction}"' if direction == "rtl" else ""
            opf_xml = (
                f'<?xml version="1.0" encoding="UTF-8"?>\n'
                f'<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="BookId">\n'
                f'  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n'
                f'    <dc:identifier id="BookId">{book_uid}</dc:identifier>\n'
                f'    <dc:title>{title}</dc:title>\n'
                f'    <dc:creator>{author}</dc:creator>\n'
                f'    <dc:language>{lang}</dc:language>\n'
                f'    <meta property="dcterms:modified">{now_iso}</meta>\n'
                + ("\n".join("    " + tag for tag in extra_meta) + "\n" if extra_meta else "")
                + '  </metadata>\n'
                + '  <manifest>\n    ' + "\n    ".join(manifest_items) + '\n  </manifest>\n'
                + f'  <spine toc="ncx"{spine_dir}>\n    ' + "\n    ".join(spine_items) + '\n  </spine>\n'
                + '</package>'
            )
            zf.writestr("OEBPS/content.opf", opf_xml.encode("utf-8"), compress_type=zipfile.ZIP_DEFLATED)

        os.replace(tmp_epub, target_path)
        try:
            pw = pwd.getpwnam(username)
            os.chown(target_path, pw.pw_uid, pw.pw_gid)
            os.chmod(target_path, 0o664)
        except Exception:
            pass
    finally:
        if os.path.exists(tmp_epub):
            os.unlink(tmp_epub)

    norm_rel = os.path.relpath(target_path, base_real).replace(os.sep, "/")
    return {"ok": True, "rel": norm_rel, "name": os.path.basename(target_path)}


def _run_calibre_unprivileged(ebook_bin, in_path, out_path, tmpd):
    import subprocess
    env = {
        "PATH": os.environ.get("PATH", "/usr/local/bin:/usr/bin:/bin"),
        "HOME": tmpd,
        "CALIBRE_CONFIG_DIRECTORY": tmpd,
        "TMPDIR": tmpd,
    }
    run_kw = dict(stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=240, env=env)
    try:
        nb = pwd.getpwnam("nobody")
        for root_d, dirs, files in os.walk(tmpd):
            os.chown(root_d, nb.pw_uid, nb.pw_gid)
            for f in files:
                os.chown(os.path.join(root_d, f), nb.pw_uid, nb.pw_gid)
        os.chmod(tmpd, 0o700)
        run_kw["user"] = nb.pw_uid
        run_kw["group"] = nb.pw_gid
    except Exception:
        pass
    return subprocess.run([ebook_bin, in_path, out_path], **run_kw)


def convert_epub_format(username, target_dir, base_name, out_fmt, payload_json, base_real):
    import shutil, tempfile
    ebook_bin = shutil.which("ebook-convert")
    if not ebook_bin:
        raise RuntimeError("Calibre (ebook-convert) is not installed on the server. Run: apt install -y calibre")

    fmt = re.sub(r"[^a-z0-9]", "", (out_fmt or "").lower())
    if fmt not in ("docx", "mobi", "azw3", "rtf", "odt", "pdf"):
        raise RuntimeError(f"Unsupported export format: {fmt}")

    clean_base = re.sub(r"\.epub$", "", os.path.basename(base_name or "book"), flags=re.I)
    clean_base = re.sub(r"[^a-zA-Z0-9._ -]", "_", clean_base).strip() or "book"
    os.makedirs(target_dir, exist_ok=True)

    out_name = f"{clean_base}.{fmt}"
    out_path = os.path.join(target_dir, out_name)
    idx = 1
    while os.path.exists(out_path):
        out_name = f"{clean_base} ({idx}).{fmt}"
        out_path = os.path.join(target_dir, out_name)
        idx += 1

    with tempfile.TemporaryDirectory(prefix="epub_conv_") as tmpd:
        tmp_epub = os.path.join(tmpd, "source.epub")
        save_epub_file(username, tmp_epub, tmpd, payload_json)
        tmp_out = os.path.join(tmpd, f"output.{fmt}")
        proc = _run_calibre_unprivileged(ebook_bin, tmp_epub, tmp_out, tmpd)
        if proc.returncode != 0 or not os.path.isfile(tmp_out):
            err = (proc.stderr or proc.stdout or "Conversion failed").strip()[-350:]
            raise RuntimeError(f"ebook-convert error: {err}")
        shutil.copy2(tmp_out, out_path)

    try:
        pw = pwd.getpwnam(username)
        os.chown(out_path, pw.pw_uid, pw.pw_gid)
        os.chmod(out_path, 0o664)
    except Exception:
        pass

    norm_rel = os.path.relpath(out_path, base_real).replace(os.sep, "/")
    return {"ok": True, "rel": norm_rel, "name": out_name, "format": fmt}


def import_file_as_epub(staged_path, orig_filename):
    import shutil, tempfile
    try:
        if not os.path.isfile(staged_path):
            raise RuntimeError("Uploaded file not found.")
        ext = os.path.splitext(orig_filename or "")[1].lower()
        if ext == ".epub":
            return read_epub_file(staged_path, os.path.dirname(staged_path))

        ebook_bin = shutil.which("ebook-convert")
        if not ebook_bin:
            raise RuntimeError("Calibre (ebook-convert) is not installed on the server. Run: apt install -y calibre")

        with tempfile.TemporaryDirectory(prefix="epub_imp_") as tmpd:
            safe_in = os.path.join(tmpd, "input" + (ext or ".bin"))
            shutil.copy2(staged_path, safe_in)
            out_epub = os.path.join(tmpd, "converted.epub")
            proc = _run_calibre_unprivileged(ebook_bin, safe_in, out_epub, tmpd)
            if proc.returncode != 0 or not os.path.isfile(out_epub):
                err = (proc.stderr or proc.stdout or "Import conversion failed").strip()[-350:]
                raise RuntimeError(f"ebook-convert error: {err}")
            res = read_epub_file(out_epub, tmpd)
            base_title = os.path.splitext(os.path.basename(orig_filename or "imported"))[0]
            if not res.get("metadata", {}).get("title") or res["metadata"]["title"] == "converted":
                res["metadata"]["title"] = base_title
            res["name"] = base_title + ".epub"
            res["rel"] = base_title + ".epub"
            return res
    finally:
        if staged_path and os.path.exists(staged_path):
            try:
                os.unlink(staged_path)
            except Exception:
                pass

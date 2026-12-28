import os, re, json, uuid, pwd, zipfile, base64, posixpath, datetime, html as html_lib
import xml.etree.ElementTree as ET

def read_epub_file(target_path, base_real):
    if target_path == base_real or not os.path.isfile(target_path):
        raise RuntimeError("EPUB file not found.")

    meta = {
        "title": os.path.splitext(os.path.basename(target_path))[0],
        "author": "",
        "language": "en",
        "publisher": "",
        "description": ""
    }
    chapters = []
    css_text = ""
    cover_b64 = ""

    with zipfile.ZipFile(target_path, "r") as zf:
        names = set(zf.namelist())
        opf_path = ""
        if "META-INF/container.xml" in names:
            try:
                croot = ET.fromstring(zf.read("META-INF/container.xml"))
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

        if opf_path and opf_path in names:
            try:
                oroot = ET.fromstring(zf.read(opf_path))
                def _txt(tag):
                    el = oroot.find(f".//{{http://purl.org/dc/elements/1.1/}}{tag}")
                    return (el.text or "").strip() if el is not None else ""
                meta["title"] = _txt("title") or meta["title"]
                meta["author"] = _txt("creator")
                meta["language"] = _txt("language") or "en"
                meta["publisher"] = _txt("publisher")
                meta["description"] = _txt("description")

                for m_el in oroot.iter():
                    t_low = m_el.tag.split("}")[-1].lower()
                    if t_low == "meta" and m_el.attrib.get("name") == "cover":
                        cover_id = m_el.attrib.get("content", "")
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

        for item in manifest.values():
            if "css" in item["type"] and item["href"] in names:
                try:
                    css_text = zf.read(item["href"]).decode("utf-8", errors="replace")
                    break
                except Exception:
                    pass

        if cover_id and cover_id in manifest and manifest[cover_id]["href"] in names:
            c_item = manifest[cover_id]
            try:
                raw_img = zf.read(c_item["href"])
                raw_mtype = (c_item["type"] or "").strip().lower()
                mtype = raw_mtype if raw_mtype in ("image/jpeg", "image/png", "image/webp", "image/gif") else "image/jpeg"
                cover_b64 = f"data:{mtype};base64," + base64.b64encode(raw_img).decode("ascii")
            except Exception:
                pass

        idx = 1
        for sid in spine_ids:
            item = manifest.get(sid)
            if not item or item["href"] not in names or "nav" in item.get("props", ""):
                continue
            raw_html = zf.read(item["href"]).decode("utf-8", errors="replace")
            m_h1 = re.search(r"<h[12][^>]*>(.*?)</h[12]>", raw_html, re.I | re.S)
            m_title = re.search(r"<title[^>]*>(.*?)</title>", raw_html, re.I | re.S)
            ch_title = ""
            if m_h1:
                ch_title = re.sub(r"<[^>]+>", "", m_h1.group(1)).strip()
            if not ch_title and m_title:
                ch_title = re.sub(r"<[^>]+>", "", m_title.group(1)).strip()
            if not ch_title:
                ch_title = f"Chapter {idx}"
            m_body = re.search(r"<body[^>]*>(.*?)</body>", raw_html, re.I | re.S)
            body_html = m_body.group(1).strip() if m_body else raw_html.strip()
            chapters.append({"id": f"chap_{idx}", "title": ch_title, "html": body_html})
            idx += 1

    if not chapters:
        chapters = [{"id": "chap_1", "title": "Chapter 1", "html": "<h1>Chapter 1</h1><p></p>"}]
    if not css_text:
        css_text = "body { font-family: Georgia, serif; line-height: 1.65; margin: 1.2em; }\nh1, h2, h3 { font-family: sans-serif; }\np { text-indent: 1.2em; margin: 0.4em 0; }\n"

    return {
        "name": os.path.basename(target_path),
        "rel": os.path.relpath(target_path, base_real).replace(os.sep, "/"),
        "metadata": meta,
        "chapters": chapters,
        "css": css_text,
        "cover_b64": cover_b64
    }

def save_epub_file(username, target_path, base_real, payload_json):
    os.makedirs(os.path.dirname(target_path), exist_ok=True)
    data = json.loads(payload_json)
    meta = data.get("metadata") or {}
    chapters = data.get("chapters") or [{"title": "Chapter 1", "html": "<h1>Chapter 1</h1><p></p>"}]
    css_text = data.get("css") or "body { font-family: Georgia, serif; line-height: 1.6; }"
    cover_b64 = data.get("cover_b64") or ""

    book_uid = "urn:uuid:" + str(uuid.uuid4())
    title = html_lib.escape(str(meta.get("title") or "Untitled"))
    author = html_lib.escape(str(meta.get("author") or username))
    lang = html_lib.escape(str(meta.get("language") or "en"))
    publisher = html_lib.escape(str(meta.get("publisher") or ""))
    desc = html_lib.escape(str(meta.get("description") or ""))
    now_iso = datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")

    cover_bytes = None
    cover_ext = "jpg"
    cover_mime = "image/jpeg"
    if cover_b64.startswith("data:image/"):
        m = re.match(r"^data:(image/(?:jpeg|jpg|png|webp|gif));base64,(.*)$", cover_b64, re.I | re.S)
        if m:
            raw_mime = m.group(1).lower()
            cover_mime = "image/jpeg" if raw_mime == "image/jpg" else raw_mime
            cover_ext = "png" if "png" in cover_mime else ("webp" if "webp" in cover_mime else ("gif" if "gif" in cover_mime else "jpg"))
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
                '<item id="css" href="style.css" media-type="text/css"/>'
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
                    f'<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="{lang}">\n'
                    f'<head><title>Cover</title><style>body{{margin:0;text-align:center}}img{{max-width:100%;max-height:100vh}}</style></head>\n'
                    f'<body><img src="{cover_fname}" alt="Cover"/></body></html>'
                )
                zf.writestr("OEBPS/cover.xhtml", cover_html.encode("utf-8"), compress_type=zipfile.ZIP_DEFLATED)

            for idx, ch in enumerate(chapters, 1):
                cid = f"chap_{idx}"
                cfname = f"{cid}.xhtml"
                ctitle = html_lib.escape(str(ch.get("title") or f"Chapter {idx}"))
                cbody = str(ch.get("html") or "")
                ch_xhtml = (
                    f'<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n'
                    f'<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="{lang}">\n'
                    f'<head><meta charset="UTF-8"/><title>{ctitle}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>\n'
                    f'<body>{cbody}</body></html>'
                )
                zf.writestr(f"OEBPS/{cfname}", ch_xhtml.encode("utf-8"), compress_type=zipfile.ZIP_DEFLATED)
                manifest_items.append(f'<item id="{cid}" href="{cfname}" media-type="application/xhtml+xml"/>')
                spine_items.append(f'<itemref idref="{cid}"/>')
                nav_lis.append(f'      <li><a href="{cfname}">{ctitle}</a></li>')
                ncx_points.append(
                    f'    <navPoint id="navPoint-{idx}" playOrder="{idx}">'
                    f'<navLabel><text>{ctitle}</text></navLabel><content src="{cfname}"/></navPoint>'
                )

            nav_xhtml = (
                f'<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n'
                f'<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="{lang}">\n'
                f'<head><meta charset="UTF-8"/><title>Table of Contents</title></head>\n'
                f'<body><nav epub:type="toc" id="toc"><h1>Table of Contents</h1><ol>\n' + "\n".join(nav_lis) + '\n</ol></nav></body></html>'
            )
            zf.writestr("OEBPS/nav.xhtml", nav_xhtml.encode("utf-8"), compress_type=zipfile.ZIP_DEFLATED)

            toc_ncx = (
                f'<?xml version="1.0" encoding="UTF-8"?>\n'
                f'<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">\n'
                f'  <head><meta name="dtb:uid" content="{book_uid}"/><meta name="dtb:depth" content="1"/></head>\n'
                f'  <docTitle><text>{title}</text></docTitle>\n'
                f'  <navMap>\n' + "\n".join(ncx_points) + '\n  </navMap>\n</ncx>'
            )
            zf.writestr("OEBPS/toc.ncx", toc_ncx.encode("utf-8"), compress_type=zipfile.ZIP_DEFLATED)

            pub_tag = f"<dc:publisher>{publisher}</dc:publisher>" if publisher else ""
            desc_tag = f"<dc:description>{desc}</dc:description>" if desc else ""
            opf_xml = (
                f'<?xml version="1.0" encoding="UTF-8"?>\n'
                f'<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="BookId">\n'
                f'  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n'
                f'    <dc:identifier id="BookId">{book_uid}</dc:identifier>\n'
                f'    <dc:title>{title}</dc:title>\n'
                f'    <dc:creator>{author}</dc:creator>\n'
                f'    <dc:language>{lang}</dc:language>\n'
                f'    {pub_tag}{desc_tag}\n'
                f'    <meta property="dcterms:modified">{now_iso}</meta>\n'
                f'    {meta_cover_tag}\n'
                f'  </metadata>\n'
                f'  <manifest>\n    ' + "\n    ".join(manifest_items) + '\n  </manifest>\n'
                f'  <spine toc="ncx">\n    ' + "\n    ".join(spine_items) + '\n  </spine>\n'
                f'</package>'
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

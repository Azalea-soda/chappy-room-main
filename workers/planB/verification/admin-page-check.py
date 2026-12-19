from html.parser import HTMLParser
from pathlib import Path
import subprocess
import tempfile

HTML_PATH = Path("preview/admin.html")
html = HTML_PATH.read_text(encoding="utf-8")


class AdminPageParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = []
        self.inline_scripts = []
        self._in_script = False
        self._script_parts = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if attrs.get("id"):
            self.ids.append(attrs["id"])
        if tag.lower() == "script" and not attrs.get("src"):
            self._in_script = True
            self._script_parts = []

    def handle_data(self, data):
        if self._in_script:
            self._script_parts.append(data)

    def handle_endtag(self, tag):
        if tag.lower() == "script" and self._in_script:
            self.inline_scripts.append("".join(self._script_parts))
            self._script_parts = []
            self._in_script = False


parser = AdminPageParser()
parser.feed(html)
parser.close()

assert parser.inline_scripts, "Admin page must contain its inline application script"
assert len(parser.ids) == len(set(parser.ids)), "Admin page contains duplicate element IDs"

required_ids = {
    "loginPanel", "loginForm", "adminPassword", "manager", "recordForm",
    "category", "drawerName", "content", "pendingCandidates", "records",
    "recordSummary", "refreshButton", "logoutButton", "message",
}
missing_ids = sorted(required_ids - set(parser.ids))
assert not missing_ids, f"Required admin controls are missing: {missing_ids}"

assert '<script src="./worker-config.js"></script>' in html, "Admin page must use shared Plan-B worker config"
assert "const API_URL = window.CHAPPY_WORKER_URL || '';" in html, "Admin API must use shared worker URL"
assert "if (!API_URL)" in html, "Admin page must safely stop when the Worker URL is blank"
assert "/admin/records" in html, "Formal record API route marker missing"
assert "/admin/pending-memory-items" in html, "Pending-memory API route marker missing"

render_start = html.find("function renderRecords()")
assert render_start >= 0, "Formal record renderer not found"
render_end = html.find("\n  function beginEdit(", render_start + 1)
render_block = html[render_start:render_end if render_end >= 0 else len(html)]
assert "(record.origin_label || '出所不明')" in render_block, "Formal record provenance label is not rendered"
assert "record.status || ''" in render_block, "Existing formal record status metadata is missing"
assert "record.drawer_name || '引き出し未設定'" in render_block, "Existing drawer metadata is missing"

assert "(candidate.origin_label || '出所不明')" in html, "Pending candidate provenance label is missing"
assert "body.textContent = candidate.content_original || ''" in html, "Candidate content must be rendered as text"
assert "body.textContent = record.content || ''" in html, "Formal record content must be rendered as text"
assert 'name="origin_label"' not in html, "Manual entry form must not expose a user-editable provenance field"

for index, script in enumerate(parser.inline_scripts):
    with tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8", delete=False) as handle:
        handle.write(script)
        script_path = Path(handle.name)
    try:
        subprocess.run(["node", "--check", str(script_path)], check=True)
    finally:
        script_path.unlink(missing_ok=True)

print("PASS: actual preview/admin.html structure, unique/core IDs, disconnected Worker guard, API markers, formal/candidate provenance display, safe text rendering, and inline JavaScript syntax.")

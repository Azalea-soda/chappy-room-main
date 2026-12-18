from html.parser import HTMLParser
from pathlib import Path
import subprocess
import tempfile

html_path = Path("workers/planB/verification/admin-review-prototype.html")
html = html_path.read_text(encoding="utf-8")

class InlineScripts(HTMLParser):
    def __init__(self):
        super().__init__()
        self.in_script = False
        self.parts = []
        self.current = []

    def handle_starttag(self, tag, attrs):
        if tag.lower() == "script":
            self.in_script = True
            self.current = []

    def handle_data(self, data):
        if self.in_script:
            self.current.append(data)

    def handle_endtag(self, tag):
        if tag.lower() == "script" and self.in_script:
            self.parts.append("".join(self.current))
            self.in_script = False

parser = InlineScripts()
parser.feed(html)
assert parser.parts, "No inline script found in prototype"
assert "const API_URL = '';" in html, "Prototype must remain disconnected from all APIs"
assert "/admin/pending-memory-items" in html, "Shared pending endpoint adapter missing"
assert "candidate.domain !== 'unknown'" in html, "Unknown domain must not expose approval"
assert "status: 'ignored'" in html and "status: 'reviewed'" in html, "Review status actions missing"
assert "pendingDomainNames" in html, "Domain labels missing"


assert "テスト専用Worker" not in html, "Prototype copy must not retain legacy TEST-worker wording"
assert "const API_URL = '';" in parser.parts[0], "Inline script must keep API URL disconnected"
assert "textContent = candidate.content_original || ''" in html, "Candidate content must be rendered as text, not HTML"
assert "innerHTML" not in parser.parts[0], "Candidate data must not be inserted as HTML"
assert "pendingDomainNames" in parser.parts[0] and "unknown: '出所不明（確認専用）'" in parser.parts[0], "All domain labels including unknown must be explicit"

for index, script in enumerate(parser.parts):
    with tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8", delete=False) as f:
        f.write(script)
        temp_path = f.name
    try:
        subprocess.run(["node", "--check", temp_path], check=True)
    finally:
        Path(temp_path).unlink(missing_ok=True)

print("PASS: isolated admin prototype API guard, shared pending adapter markers, unknown approval guard, and inline JavaScript syntax.")

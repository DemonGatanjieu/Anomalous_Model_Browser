"""The words a model page gives, made safe to keep and show (link_modelscope.py, link_civitai.py).

- html_of: ModelScope's description and read-me are plain text or Markdown. Every character is
  escaped first; then only headings, lists, code blocks, paragraphs and http(s) links become
  tags. The page shows it through its own allow-list as well (safe_dom.js): no script, no
  attribute but a link's address, nothing that loads.
- plain_of: an HTML description (Civitai's) as text, for looking things up in it.
- weight_hint: the line where the author gives the weight to use ("推荐权重 0.8", "weight:
  0.6-0.8"), so it can go into the notes; "" when there is none.
"""

import html
import re

MAX_TEXT = 20000
MAX_HINT = 120
_LINK = re.compile(r"\[([^\]\n]{1,200})\]\((https?://[^\s)]{1,500})\)")
_WEIGHT_WORDS = re.compile(r"(权重|強度|强度|weight|strength)", re.IGNORECASE)
_WEIGHT_NUMBER = re.compile(r"(?<![\d.])(?:0?\.\d{1,2}|1(?:\.\d{1,2})?|2(?:\.0{1,2})?)(?![\d.])")


def _inline(line):
    text = html.escape(line, quote=True)
    # The link's words and address are both escaped already; only the tag is ours.
    text = _LINK.sub(lambda match: f'<a href="{match.group(2)}">{match.group(1)}</a>', text)
    return re.sub(r"\*\*([^*]{1,200})\*\*", r"<strong>\1</strong>", text)


def html_of(text):
    """Plain text or Markdown as a little safe HTML; "" for nothing."""
    lines = str(text or "")[:MAX_TEXT].replace("\r\n", "\n").split("\n")
    out, paragraph, items, code = [], [], [], None

    def flush():
        if paragraph:
            out.append("<p>" + "<br>".join(_inline(line) for line in paragraph) + "</p>")
            paragraph.clear()
        if items:
            out.append("<ul>" + "".join(f"<li>{_inline(item)}</li>" for item in items) + "</ul>")
            items.clear()

    for line in lines:
        if line.strip().startswith("```"):
            if code is None:
                flush()
                code = []
            else:
                out.append("<pre><code>" + html.escape("\n".join(code)) + "</code></pre>")
                code = None
            continue
        if code is not None:
            code.append(line)
            continue
        stripped = line.strip()
        heading = re.match(r"^(#{1,6})\s+(.*)$", stripped)
        bullet = re.match(r"^(?:[-*+]|\d{1,3}[.)])\s+(.*)$", stripped)
        if not stripped:
            flush()
        elif heading:
            flush()
            out.append(f"<h4>{_inline(heading.group(2))}</h4>")
        elif bullet:
            if paragraph:
                flush()
            items.append(bullet.group(1))
        else:
            if items:
                flush()
            paragraph.append(stripped)
    if code is not None:
        out.append("<pre><code>" + html.escape("\n".join(code)) + "</code></pre>")
    flush()
    return "".join(out)


def plain_of(markup):
    """An HTML description as text: tags gone, entities read, one line per block."""
    text = re.sub(r"(?i)<\s*(br|/p|/div|/li|/h\d)\s*/?>", "\n", str(markup or "")[:MAX_TEXT * 2])
    text = re.sub(r"<[^>]*>", "", text)
    return html.unescape(text)


def weight_hint(*texts):
    """The first line of these texts that names a weight and gives a number for it."""
    for text in texts:
        for line in str(text or "").splitlines():
            clean = re.sub(r"\s+", " ", line).strip().lstrip("-*#>| ").strip()
            if _WEIGHT_WORDS.search(clean) and _WEIGHT_NUMBER.search(clean):
                return clean[:MAX_HINT]
    return ""

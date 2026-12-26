import re
from collections import defaultdict
from collections.abc import Sequence
from urllib.parse import quote

from ..models import Node

STATUS = {
    "known": "Знаю", "learning": "Изучаю / знаю плохо", "want_to_learn": "Хочу знать",
    "maybe_needed": "Может нужно", "not_needed": "Не нужно", "unreviewed": "Не просмотрено",
}
VERIFICATION = {"verified": "Подтверждено", "partial": "Частично", "gap": "Есть пробелы"}


def attachment(title: str) -> str:
    name = re.sub(r'[\x00-\x1f<>:"/\\|?*]', "_", title).strip(" .")[:60] or "MindForge"
    return f"attachment; filename=\"mindforge.md\"; filename*=UTF-8''{quote(name)}.md"


def heading(title: str, depth: int) -> str:
    return "#" * min(depth, 6) + " " + " ".join(title.splitlines())


def markdown(title: str, nodes: Sequence[Node], root: Node | None) -> str:
    children = defaultdict(list)
    for node in nodes:
        children[node.parent_id].append(node)

    parts = [] if root else [heading(title, 1)]
    stack = [(root, 1)] if root else [(n, 2) for n in reversed(children[None])]
    while stack:
        node, depth = stack.pop()
        parts.append(heading(node.title, depth))
        status = f"**Статус** — {STATUS[node.status]} (`{node.status}`)"
        if node.verified_status:
            status += f" · {VERIFICATION[node.verified_status]} (`{node.verified_status}`)"
        parts.append(status)
        if node.content_md:
            parts.append(node.content_md)
        stack.extend((child, depth + 1) for child in reversed(children[node.id]))
    return "\n\n".join(parts) + "\n"

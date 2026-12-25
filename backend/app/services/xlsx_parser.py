from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from typing import BinaryIO, Literal, get_args
from zipfile import BadZipFile, ZipFile

import openpyxl
from openpyxl.utils.exceptions import InvalidFileException

from ..schemas import ImportSummary, Status

FILL_STATUS: dict[str, Status] = {
    "FF00FF00": "known",
    "FFFFFF00": "learning",
    "FFFF9900": "want_to_learn",
    "FFA4C2F4": "maybe_needed",
    "FFD9D9D9": "not_needed",
}


class RoadMapError(ValueError):
    """The uploaded workbook cannot be read as a RoadMap."""


@dataclass(frozen=True)
class ParsedNode:
    node_type: Literal["domain", "topic", "skill"]
    title: str
    excel_cell: str
    parent_cell: str | None
    order_index: int
    status: Status = "unreviewed"
    is_custom: bool = False


@dataclass
class RoadMap:
    nodes: list[ParsedNode]

    @property
    def summary(self) -> ImportSummary:
        types = Counter(n.node_type for n in self.nodes)
        counts = Counter(n.status for n in self.nodes if n.node_type == "skill")
        return ImportSummary(
            domains=types["domain"], topics=types["topic"], skills=types["skill"],
            status_counts={status: counts[status] for status in get_args(Status)},
        )


def _title(cell) -> str:
    text = "" if cell.value is None else str(cell.value).strip()
    return "" if text.startswith("<") and text.endswith(">") else text


def _status(cell) -> Status:
    fill = cell.fill
    if fill and fill.fill_type == "solid" and fill.fgColor and fill.fgColor.type == "rgb":
        return FILL_STATUS.get(fill.fgColor.rgb.upper(), "unreviewed")
    return "unreviewed"


def _read_sheet(sheet) -> RoadMap:
    if sheet is None or not hasattr(sheet, "iter_rows"):
        raise RoadMapError("Нет активного листа с данными.")
    if (sheet.max_column or 0) * (sheet.max_row or 0) > 5_000_000:
        raise RoadMapError("Лист слишком большой. Удалите лишние строки и столбцы.")

    rows = sheet.iter_rows(min_row=5, min_col=2)
    domain_row, topic_row = next(rows, ()), next(rows, ())
    domains: dict[str, str] = {}
    topics: dict[int, str] = {}
    nodes = []
    for column, (domain_cell, topic_cell) in enumerate(zip(domain_row, topic_row)):
        domain, topic = _title(domain_cell), _title(topic_cell)
        if not domain or not topic:
            continue
        if domain not in domains:
            domains[domain] = domain_cell.coordinate
            nodes.append(ParsedNode("domain", domain, domain_cell.coordinate, None, column))
        topics[column] = topic_cell.coordinate
        nodes.append(ParsedNode("topic", topic, topic_cell.coordinate, domains[domain], column))

    if not topics:
        raise RoadMapError("Не найдены домены и направления в строках 5 и 6, начиная с B.")
    for row in rows:
        for column, parent in topics.items():
            if column >= len(row):
                continue
            cell = row[column]
            title = _title(cell)
            if title:
                nodes.append(ParsedNode(
                    "skill", title, cell.coordinate, parent, cell.row - 7,
                    status=_status(cell), is_custom=title.startswith("*"),
                ))
    return RoadMap(nodes)


def parse_xlsx(source: Path | str | BinaryIO) -> RoadMap:
    try:
        with ZipFile(source) as archive:
            if sum(entry.file_size for entry in archive.infolist()) > 64 * 1024 * 1024:
                raise RoadMapError("Содержимое книги превышает 64 МБ после распаковки.")
        workbook = openpyxl.load_workbook(source, data_only=True, read_only=True, keep_links=False)
        try:
            return _read_sheet(workbook.active)
        finally:
            workbook.close()
    except RoadMapError:
        raise
    except (BadZipFile, InvalidFileException, OSError, SyntaxError, ValueError,
            KeyError, IndexError, TypeError, RuntimeError) as exc:
        raise RoadMapError("Не удалось прочитать книгу. Проверьте формат .xlsx.") from exc

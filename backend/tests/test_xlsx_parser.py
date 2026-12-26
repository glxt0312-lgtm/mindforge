import json
from collections import Counter
from io import BytesIO
from pathlib import Path

from fastapi.testclient import TestClient
from openpyxl import Workbook
from openpyxl.styles import Color, PatternFill

from app.main import app
from app.services.xlsx_parser import parse_xlsx

SAMPLE = Path(__file__).resolve().parents[2] / "sample_data" / "RoadMap.xlsx"
EXPECTED = {
    "known": 53, "learning": 38, "want_to_learn": 27, "maybe_needed": 17,
    "not_needed": 1, "unreviewed": 313,
}


def test_sample_roadmap():
    roadmap = parse_xlsx(SAMPLE)
    assert roadmap.summary.model_dump() == {
        "domains": 10, "topics": 32, "skills": 449, "status_counts": EXPECTED,
    }
    cells = {node.excel_cell: node for node in roadmap.nodes}
    assert len(cells) == 491
    assert not {"X11", "AG25", "AH6"} & cells.keys()
    assert len({n.title for n in roadmap.nodes if n.node_type == "domain"}) == 10
    for node in roadmap.nodes:
        if node.node_type == "skill":
            assert cells[node.parent_cell].node_type == "topic"
            assert node.order_index == int(node.excel_cell.lstrip("ABCDEFGHIJKLMNOPQRSTUVWXYZ")) - 7
        if node.node_type == "topic":
            assert cells[node.parent_cell].node_type == "domain"


def test_active_sheet_custom_skills_and_fills():
    book = Workbook()
    sheet = book.create_sheet()
    book.active = sheet
    for column in "BCDE":
        sheet[column + "5"] = "math"
        sheet[column + "7"] = "  <пример> "
        sheet[column + "9"] = " *Свой навык "
    sheet["B6"], sheet["C6"], sheet["D6"] = "Алгебра", "Анализ", " <шаблон> "
    sheet["B9"].fill = PatternFill("solid", fgColor="FF00FF00")
    sheet["C9"].fill = PatternFill("solid", fgColor=Color(indexed=3))
    sheet["B10"] = "Полосы"
    sheet["B10"].fill = PatternFill("darkGrid", fgColor="FF00FF00")
    sheet["B11"] = "Неизвестный цвет"
    sheet["B11"].fill = PatternFill("solid", fgColor="FF123456")
    stream = BytesIO()
    book.save(stream)
    nodes = {n.excel_cell: n for n in parse_xlsx(stream).nodes}
    assert set(nodes) == {"B5", "B6", "C6", "B9", "C9", "B10", "B11"}
    assert nodes["C6"].parent_cell == "B5"
    assert nodes["B9"].is_custom and nodes["B9"].order_index == 2
    assert nodes["B9"].status == "known"
    assert all(nodes[cell].status == "unreviewed" for cell in ["C9", "B10", "B11"])


def test_import_isolation_and_skill_stats(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path / 'import.db'}")
    with TestClient(app) as client:
        ws = "/api/workspaces"
        first = client.post(ws, json={"name": "RoadMap", "type": "roadmap"}).json()["id"]
        second = client.post(ws, json={"name": "ВКР"}).json()["id"]
        base = f"{ws}/{first}"
        client.post(f"{base}/nodes", json={"title": "Моя заметка", "node_type": "note"})
        url = f"{base}/import/xlsx"
        for name in ["bad.xlsx", "bad.csv"]:
            assert client.post(url, files={"file": (name, b"invalid")}).status_code == 422
        assert len(client.get(f"{base}/graph").json()["nodes"]) == 1
        with SAMPLE.open("rb") as stream:
            response = client.post(url, files={"file": (SAMPLE.name, stream)})
        assert response.status_code == 200, response.text
        assert response.json() == {
            "domains": 10, "topics": 32, "skills": 449, "status_counts": EXPECTED,
        }
        assert client.get(f"{ws}/{second}/graph").json() == {"nodes": [], "edges": []}
        graph = client.get(f"{base}/graph").json()
        nodes = {node["id"]: node for node in graph["nodes"]}
        assert len(nodes) == 492
        assert len(graph["edges"]) == 481
        for edge in graph["edges"]:
            assert edge["relation_type"] == "hierarchy"
            assert nodes[edge["target_id"]]["parent_id"] == edge["source_id"]
        for kind in ("topic", "domain"):
            totals = Counter()
            for node in nodes.values():
                if node["node_type"] == kind:
                    totals.update(node["stats"])
            assert totals == EXPECTED
        skill = next(n for n in nodes.values() if n["node_type"] == "skill" and n["status"] == "learning")
        meta = json.loads(skill["metadata_json"])
        assert meta["excel_cell"] and meta["is_custom"] is False
        assert skill["position_x"] is None and skill["position_y"] is None
        topic = nodes[skill["parent_id"]]
        domain = nodes[topic["parent_id"]]
        assert client.patch(f"/api/nodes/{skill['id']}", json={"status": "known"}).is_success
        updated = client.get(f"{base}/graph").json()["nodes"]
        for parent in (topic, domain):
            stats = next(n["stats"] for n in updated if n["id"] == parent["id"])
            assert stats["known"] == parent["stats"]["known"] + 1
            assert stats["learning"] == parent["stats"]["learning"] - 1


def test_replace_existing_is_atomic_and_scoped(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path / 'replace.db'}")
    book = Workbook()
    book.active["B5"], book.active["B6"], book.active["B7"] = "math", "Алгебра", "Вектор"
    stream = BytesIO()
    book.save(stream)
    files = {"file": ("new.xlsx", stream.getvalue())}
    with TestClient(app) as client:
        ws = "/api/workspaces"
        first, other = [f"{ws}/" + client.post(ws, json={"name": name}).json()["id"]
                        for name in ("Первая", "Вторая")]
        for path in (first, other, first):
            assert client.post(f"{path}/import/xlsx", files=files).is_success
        before = client.get(f"{first}/graph").json()
        untouched = client.get(f"{other}/graph").json()
        assert len(before["nodes"]) == 6 and len(before["edges"]) == 4
        url = f"{first}/import/xlsx"
        bad = client.post(url, files={"file": ("bad.xlsx", b"bad")}, params={"replace_existing": True})
        assert bad.status_code == 422 and client.get(f"{first}/graph").json() == before
        for source in ("data", "params"):
            assert client.post(url, files=files, **{source: {"replace_existing": "true"}}).is_success
            graph = client.get(f"{first}/graph").json()
            assert len(graph["nodes"]) == 3 and len(graph["edges"]) == 2
            assert not {n["id"] for n in before["nodes"]} & {n["id"] for n in graph["nodes"]}
            assert client.get(f"{other}/graph").json() == untouched

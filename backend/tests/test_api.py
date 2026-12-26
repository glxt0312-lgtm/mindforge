import pytest
from fastapi.testclient import TestClient
from sqlalchemy import inspect
from sqlalchemy.orm import Session

from app.main import app
from app.models import AgentRun, ExamSession

WS = "/api/workspaces"


@pytest.fixture
def database(monkeypatch, tmp_path):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path / 'test.db'}")


@pytest.fixture
def client(database):
    with TestClient(app) as http:
        yield http


def create(client, path, **payload):
    response = client.post(path, json=payload)
    assert response.status_code == 201, response.text
    return response.json()["id"]


def test_workspace_isolation_and_restart(database):
    with TestClient(app) as client:
        a = create(client, WS, name="Skill RoadMap", type="roadmap")
        b = create(client, WS, name="ВКР", type="research")
        root = create(client, f"{WS}/{a}/nodes", title="Python", node_type="topic")
        child = create(client, f"{WS}/{a}/nodes", title="Типы", parent_id=root)
        other = create(client, f"{WS}/{b}/nodes", title="Обзор литературы")
        assert client.patch(f"/api/nodes/{child}", json={
            "title": "Типы данных", "status": "known", "position_x": 0,
            "position_y": -12.5, "content_md": "**int**",
        }).is_success
        assert client.patch(f"{WS}/{b}", json={"name": "ВКР 2026"}).is_success

    with TestClient(app) as client:
        stats = client.get(f"{WS}/{a}").json()
        assert stats["total_nodes"] == 2 and stats["known_percent"] == 50
        assert client.get(f"{WS}/{b}").json()["name"] == "ВКР 2026"
        assert len(client.get(WS).json()) == 2
        graph = client.get(f"{WS}/{a}/graph").json()
        assert {n["id"] for n in graph["nodes"]} == {root, child}
        stats = next(n["stats"] for n in graph["nodes"] if n["id"] == root)
        assert stats["known"] == 1 and sum(stats.values()) == 1
        edge, = graph["edges"]
        assert (edge["source_id"], edge["target_id"]) == (root, child)
        node = client.get(f"/api/nodes/{child}").json()
        assert node["title"] == "Типы данных" and node["content_md"] == "**int**"
        assert (node["position_x"], node["position_y"]) == (0, -12.5)
        graph_b = client.get(f"{WS}/{b}/graph").json()
        assert [n["id"] for n in graph_b["nodes"]] == [other]
        assert graph_b["edges"] == []


def test_reject_foreign_nodes(client):
    a = create(client, WS, name="A")
    b = create(client, WS, name="B")
    first = create(client, f"{WS}/{a}/nodes", title="A1")
    second = create(client, f"{WS}/{a}/nodes", title="A2")
    foreign = create(client, f"{WS}/{b}/nodes", title="B1")
    assert client.post(f"{WS}/{a}/nodes", json={
        "title": "Bad", "parent_id": foreign,
    }).status_code == 404
    for source, target in [(first, foreign), (foreign, first)]:
        assert client.post(f"{WS}/{a}/edges", json={
            "source_id": source, "target_id": target,
        }).status_code == 404
    edge = create(client, f"{WS}/{a}/edges", source_id=first, target_id=second)
    assert client.patch(f"/api/edges/{edge}", json={"target_id": foreign}).status_code == 404
    assert client.get(f"/api/nodes/{second}").json()["parent_id"] == first
    assert client.patch(f"/api/nodes/{second}", json={"workspace_id": b}).status_code == 422


def test_edge_crud_and_hierarchy(client):
    ws = create(client, WS, name="Map")
    nodes, edges = f"{WS}/{ws}/nodes", f"{WS}/{ws}/edges"
    a = create(client, nodes, title="A")
    b = create(client, nodes, title="B", parent_id=a)
    c = create(client, nodes, title="C")
    edge = create(client, edges, source_id=b, target_id=c)
    for source, target in [(c, a), (a, c), (b, c)]:
        assert client.post(edges, json={
            "source_id": source, "target_id": target,
        }).status_code == 409
    assert client.get(f"/api/nodes/{c}").json()["parent_id"] == b
    path = f"/api/edges/{edge}"
    assert client.patch(path, json={"relation_type": "semantic", "label": "см."}).is_success
    assert client.get(path).json()["label"] == "см."
    assert client.get(f"/api/nodes/{c}").json()["parent_id"] is None
    assert client.patch(path, json={"source_id": a, "relation_type": "hierarchy"}).is_success
    assert client.get(f"/api/nodes/{c}").json()["parent_id"] == a
    assert client.delete(path).status_code == 204
    assert client.get(path).status_code == 404
    assert client.get(f"/api/nodes/{c}").json()["parent_id"] is None
    assert client.delete(f"/api/nodes/{a}").status_code == 204
    assert client.get(f"/api/nodes/{b}").json()["parent_id"] is None
    assert client.get(f"{WS}/{ws}/graph").json()["edges"] == []


def test_schema_and_cascades(client):
    engine = app.state.engine
    assert set(inspect(engine).get_table_names()) == {
        "workspaces", "nodes", "edges", "exam_sessions", "agent_runs",
    }
    ws = create(client, WS, name="Test")
    other = create(client, WS, name="Other")
    a = create(client, f"{WS}/{ws}/nodes", title="A")
    b = create(client, f"{WS}/{ws}/nodes", title="B")
    edge = create(client, f"{WS}/{ws}/edges", source_id=a, target_id=b)
    with Session(engine) as db:
        db.add(ExamSession(id="s", workspace_id=ws, mode="blitz", node_ids_json="[]"))
        db.add(AgentRun(id="r", workspace_id=ws, agent_name="test", model="test"))
        db.commit()
    assert client.delete(f"{WS}/{ws}").status_code == 204
    assert client.get(f"{WS}/{ws}/graph").status_code == 404
    assert client.get(f"/api/nodes/{a}").status_code == 404
    assert client.get(f"/api/edges/{edge}").status_code == 404
    assert client.get(f"{WS}/{other}/graph").json() == {"nodes": [], "edges": []}
    with Session(engine) as db:
        assert db.get(ExamSession, "s") is None
        assert db.get(AgentRun, "r").workspace_id is None


def test_validation(client):
    assert client.post(WS, json={"name": "  "}).status_code == 422
    ws = create(client, WS, name="Test")
    node = create(client, f"{WS}/{ws}/nodes", title="A")
    for payload in [{"title": None}, {"title": "  "}, {"status": "unexpected"}]:
        assert client.patch(f"/api/nodes/{node}", json=payload).status_code == 422
    assert client.post(f"{WS}/{ws}/edges", json={
        "source_id": node, "target_id": node,
    }).status_code == 422


def test_rejected_edge_change_preserves_hierarchy(client):
    ws = create(client, WS, name="Map")
    nodes, edges = f"{WS}/{ws}/nodes", f"{WS}/{ws}/edges"
    a = create(client, nodes, title="A")
    b = create(client, nodes, title="B")
    c = create(client, nodes, title="C", parent_id=b)
    edge = create(client, edges, source_id=a, target_id=b)
    create(client, edges, source_id=a, target_id=b, relation_type="semantic")
    path = f"/api/edges/{edge}"
    assert client.patch(path, json={"source_id": c}).status_code == 409
    assert client.patch(path, json={"relation_type": "semantic"}).status_code == 409
    assert client.get(f"/api/nodes/{b}").json()["parent_id"] == a
    assert client.get(path).json()["relation_type"] == "hierarchy"


def test_markdown_workspace_and_branch(client):
    ws = create(client, WS, name="Карта")
    path = f"{WS}/{ws}"
    root = create(client, f"{path}/nodes", title="Алгебра")
    create(client, f"{path}/nodes", title="Позже", parent_id=root, order_index=2)
    notes = "Строка $x^2$\n\n$$\n\\sum_i x_i\n$$"
    leaf = create(client, f"{path}/nodes", title="Сначала", parent_id=root,
                  content_md=notes, order_index=1, status="known")
    client.patch(f"/api/nodes/{leaf}", json={"verified_status": "verified"})
    separate = create(client, f"{path}/nodes", title="Отдельно")
    create(client, f"{path}/edges", source_id=root, target_id=separate, relation_type="semantic")
    other = create(client, WS, name="Другая")
    foreign = create(client, f"{WS}/{other}/nodes", title="Скрыто")
    url = f"{path}/export/markdown"
    response = client.get(url)
    assert response.headers["content-type"].startswith("text/markdown")
    assert "attachment" in response.headers["content-disposition"]
    assert response.text.startswith("# Карта\n") and "## Отдельно" in response.text
    assert "Скрыто" not in response.text and notes in response.text
    branch = client.get(url, params={"node_id": root})
    assert branch.headers["content-disposition"].endswith(".md")
    assert branch.text.startswith("# Алгебра\n") and "Отдельно" not in branch.text
    assert branch.text.index("## Сначала") < branch.text.index("## Позже")
    assert all(s in branch.text for s in (notes, "known", "verified"))
    assert client.get(url, params={"node_id": foreign}).status_code == 404

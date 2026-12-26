import json
from datetime import datetime, timedelta
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient
from openai import OpenAI
from sqlalchemy.orm import Session

from app.main import app
from app.models import AgentRun, ExamSession
from app.services import llm_client

SESSIONS = "/api/examiner/sessions"
SUMMARY = "/api/telemetry/summary"
QUESTION = {
    "step_feedback": "Привет!", "next_question": "Для чего нужно $x^2$?",
    "is_finished": False, "final_evaluation": None,
}


def verdict(score=0.75, verification="verified", status="known", gaps="- Повторите $x^2$"):
    return {
        "step_feedback": "Разбор", "next_question": None, "is_finished": True,
        "final_evaluation": {
            "score": score, "verified_status": verification,
            "suggested_node_status": status, "gaps_md": gaps,
        },
    }


@pytest.fixture
def llm(monkeypatch, tmp_path):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{tmp_path / 'exam.db'}")
    monkeypatch.setenv("LLM_TIMEOUT", "17")
    monkeypatch.setenv("LLM_BASE_URL", "http://mock.test/v1")
    monkeypatch.setenv("LLM_API_KEY", "secret-test-key")
    monkeypatch.setenv("LLM_TEMPERATURE", "0.2")
    monkeypatch.setenv("LLM_MODEL", "test-model")
    mock = SimpleNamespace(calls=[], outputs=[])

    def handler(request):
        mock.calls.append(json.loads(request.content))
        output = mock.outputs.pop(0)
        if isinstance(output, int):
            return httpx.Response(output, json={"error": {"message": "unsupported response_format"
                                  if output == 400 else "error secret-test-key"}})
        if isinstance(output, Exception):
            raise output
        content = output if isinstance(output, str) else json.dumps(output)
        return httpx.Response(200, json={
            "id": "example", "object": "chat.completion", "model": "test-model", "created": 1,
            "choices": [{"index": 0, "message": {"role": "assistant", "content": content},
                         "finish_reason": "stop"}],
            "usage": {"prompt_tokens": 10, "completion_tokens": 3, "total_tokens": 13},
        })

    def sdk(**kwargs):
        assert kwargs["timeout"] == 17 and kwargs["max_retries"] == 0
        return OpenAI(http_client=httpx.Client(transport=httpx.MockTransport(handler)), **kwargs)

    monkeypatch.setattr(llm_client, "OpenAI", sdk)
    return mock


@pytest.fixture
def client(llm):
    with TestClient(app) as http:
        yield http


@pytest.fixture
def selection(client):
    ws = client.post("/api/workspaces", json={"name": "Карта"}).json()["id"]
    path = f"/api/workspaces/{ws}/nodes"
    parent = None
    for title in ["math", "Алгебра", "Матрица"]:
        parent = client.post(path, json={
            "title": title, "parent_id": parent, "content_md": "Мои заметки",
        }).json()["id"]
    return {"workspace_id": ws, "node_ids": [parent], "mode": "blitz"}


def answer(client, session, text="Объяснение"):
    return client.post(f"{SESSIONS}/{session['id']}/reply", json={"answer": text})


def test_blitz_history_apply_and_telemetry(client, llm, selection):
    llm.outputs = [QUESTION, QUESTION, QUESTION, verdict()]
    response = client.post(SESSIONS, json=selection)
    assert response.status_code == 201, response.text
    exam = response.json()
    assert QUESTION["next_question"] in exam["messages"][0]["content"]
    call = llm.calls[0]
    assert call["response_format"] == {"type": "json_object"}
    assert call["temperature"] == 0.2 and call["model"] == "test-model"
    prompt = call["messages"][0]["content"]
    assert all(s in prompt for s in ("math / Алгебра", "Матрица", "Мои заметки"))
    apply = f"{SESSIONS}/{exam['id']}/apply"
    assert client.post(apply).status_code == 409
    assert answer(client, exam, " ").status_code == 422
    node = f"/api/nodes/{selection['node_ids'][0]}"
    for index in range(3):
        assert exam["status"] == "active"
        exam = answer(client, exam, f"Ответ {index}").json()
    assert exam["status"] == "completed" and exam["score"] == 0.75
    graph = client.get(f"/api/workspaces/{selection['workspace_id']}/graph").json()
    checked = next(n for n in graph["nodes"] if n["id"] == selection["node_ids"][0])
    assert checked["mode_verifications"] == {"blitz": {"status": "verified", "score": 0.75}}
    assert checked["verified_status"] is None
    assert len(exam["messages"]) == 7 and exam["finished_at"]
    assert llm.calls[-1]["messages"][2]["content"] == "Ответ 0"
    assert answer(client, exam).status_code == 409
    assert client.get(node).json()["verified_at"] is None
    assert client.get(f"{node}/sessions").json() == [exam]
    for _ in range(2):
        assert client.post(apply).json()["applied"]
    current = client.get(node).json()
    assert current["status"] == "known" and current["verified_status"] == "verified"
    assert current["verified_at"] and current["content_md"].startswith("Мои заметки")
    assert current["content_md"].count("- Повторите $x^2$") == 1
    stats = client.get(SUMMARY).json()
    assert stats["total_calls"] == 4 and stats["failed_calls"] == 0
    assert stats["prompt_tokens"] == 40 and stats["completion_tokens"] == 12
    assert stats["total_tokens"] == stats["by_model"]["test-model"]["total_tokens"] == 52
    assert stats["by_agent"]["examiner_eval"]["total_calls"] == 3
    assert stats["avg_latency_ms"] >= 0
    assert all(r["success"] and r["workspace_id"] == selection["workspace_id"]
               and r["latency_ms"] >= 0 for r in stats["recent_runs"])


@pytest.mark.parametrize("wrapper", ["Текст\n```json\n%s\n```", "Ответ %s конец", "%s\nконец"])
def test_fallback_logs_both_attempts(client, llm, selection, wrapper):
    llm.outputs = [400, wrapper % json.dumps(QUESTION)]
    assert client.post(SESSIONS, json=selection).status_code == 201
    first, retry = llm.calls
    assert first.pop("response_format") == {"type": "json_object"} and first == retry
    success, error = client.get(SUMMARY).json()["recent_runs"]
    assert not error["success"] and "400" in error["error_text"] and error["total_tokens"] == 0
    assert success["success"] and success["total_tokens"] == 13


@pytest.mark.parametrize(("bad", "error"), [("{broken", "json_invalid"), ({}, "missing"),
                                            (verdict(), "Продолжи экзамен")])
def test_exactly_one_validation_retry(client, llm, selection, bad, error):
    llm.outputs = [bad, QUESTION]
    assert client.post(SESSIONS, json=selection).status_code == 201
    assert len(llm.calls) == 2 and error in llm.calls[1]["messages"][-1]["content"]
    stats = client.get(SUMMARY).json()
    assert stats["failed_calls"] == 1 and stats["total_tokens"] == 26
    assert error in stats["recent_runs"][-1]["error_text"]


def test_failure_preserves_chat_and_no_hidden_retries(client, llm, selection):
    llm.outputs = [QUESTION, "{", "{", 503, httpx.ReadTimeout("timeout")]
    exam = client.post(SESSIONS, json=selection).json()
    for _ in range(3):
        assert answer(client, exam).status_code == 502
    assert len(llm.calls) == 5
    assert client.get(f"/api/nodes/{exam['node_ids'][0]}/sessions").json() == [exam]
    stats = client.get(SUMMARY).json()
    assert stats["failed_calls"] == 4 and stats["total_calls"] == 5
    assert all(r["error_text"] for r in stats["recent_runs"][:4])
    assert "secret-test-key" not in json.dumps(stats)


@pytest.mark.parametrize("steps", [1, 3])
def test_feynman(client, llm, selection, steps):
    selection["mode"] = "feynman"
    llm.outputs = [QUESTION] * steps + [verdict(0.4, "partial", "learning", "")]
    exam = client.post(SESSIONS, json=selection).json()
    for _ in range(steps):
        exam = answer(client, exam).json()
    assert exam["verified_status"] == "partial"
    assert client.post(f"{SESSIONS}/{exam['id']}/apply").is_success
    assert client.get(f"/api/nodes/{exam['node_ids'][0]}").json()["content_md"] == "Мои заметки"


def test_cross_node_isolation_and_limits(client, llm, selection):
    a = selection["node_ids"][0]
    ws = selection["workspace_id"]
    b = client.post(f"/api/workspaces/{ws}/nodes", json={"title": "Вектор"}).json()["id"]
    other = client.post("/api/workspaces", json={"name": "Другая"}).json()["id"]
    foreign = client.post(f"/api/workspaces/{other}/nodes", json={"title": "X"}).json()["id"]
    assert client.post(SESSIONS, json={**selection, "node_ids": [a, b]}).status_code == 422
    selection["mode"] = "cross_node"
    for ids, status in [([a], 422), ([a, a], 422), ([a, foreign], 404)]:
        assert client.post(SESSIONS, json={**selection, "node_ids": ids}).status_code == status
    assert llm.calls == []
    llm.outputs = [QUESTION, QUESTION, QUESTION, verdict(0.2, "gap", "want_to_learn")]
    exam = client.post(SESSIONS, json={**selection, "node_ids": [a, b]}).json()
    assert "Вектор" in llm.calls[0]["messages"][0]["content"]
    assert answer(client, exam).json()["status"] == "active"
    final = answer(client, exam).json()
    assert final["status"] == "completed" and len(llm.calls) == 4
    assert client.post(f"{SESSIONS}/{exam['id']}/apply").is_success
    for node_id in (a, b):
        url = f"/api/nodes/{node_id}"
        assert client.get(url).json()["verified_status"] == "gap"
        assert client.get(f"{url}/sessions").json()[0]["applied"]
    assert client.get(f"/api/nodes/{foreign}/sessions").json() == []


@pytest.mark.parametrize("options", [{"json": {"update_status": False}}, {"params": {"update_status": False}}])
def test_apply_preserves_both_statuses(client, llm, selection, options):
    ws = selection["workspace_id"]
    first = selection["node_ids"][0]
    second = client.post(f"/api/workspaces/{ws}/nodes", json={
        "title": "Вектор", "status": "known",
    }).json()["id"]
    llm.outputs = [QUESTION, QUESTION, verdict(0.72, "partial", "learning")]
    exam = client.post(SESSIONS, json={
        "workspace_id": ws, "node_ids": [first, second], "mode": "cross_node",
    }).json()
    assert answer(client, exam).json()["status"] == "active"
    assert answer(client, exam).json()["status"] == "completed"
    url = f"{SESSIONS}/{exam['id']}/apply"
    assert client.post(url, **options).json()["applied"]
    assert client.post(url).json()["applied"]
    for node_id, status in ((first, "unreviewed"), (second, "known")):
        node = client.get(f"/api/nodes/{node_id}").json()
        assert node["status"] == status and node["verified_status"] == "partial"
        assert node["verified_at"] and node["content_md"].count("- Повторите $x^2$") == 1


def test_graph_latest_completed_per_node_and_mode(client, selection):
    ws = selection["workspace_id"]
    path = f"/api/workspaces/{ws}"
    a = selection["node_ids"][0]
    b, c = [client.post(f"{path}/nodes", json={"title": title}).json()["id"] for title in ("B", "C")]
    other = client.post("/api/workspaces", json={"name": "Другая"}).json()["id"]
    start = datetime(2026, 1, 1)

    def session(ids, mode, score, minute, workspace_id=ws, status="completed"):
        return ExamSession(
            workspace_id=workspace_id, node_ids_json=json.dumps(ids), mode=mode, score=score,
            status=status, finished_at=start + timedelta(minutes=minute),
        )

    with Session(app.state.engine) as db:
        db.add_all([
            session([a], "blitz", 0.8, 2), session([a], "blitz", 0.2, 1),
            session([a], "blitz", 0.1, 3, status="active"),
            session([a], "blitz", 0.6, 4, workspace_id=other),
            session([a], "feynman", 0.4, 1),
            session([a, b], "cross_node", 0.0, 2), session([b, c], "cross_node", 0.75, 3),
        ])
        db.commit()
    nodes = client.get(f"{path}/graph").json()["nodes"]
    summaries = {node["id"]: node["mode_verifications"] for node in nodes}
    assert summaries[a] == {
        "blitz": {"status": "verified", "score": 0.8},
        "feynman": {"status": "partial", "score": 0.4},
        "cross_node": {"status": "gap", "score": 0.0},
    }
    assert summaries[b] == summaries[c] == {"cross_node": {"status": "verified", "score": 0.75}}
    assert all(not summary for key, summary in summaries.items() if key not in (a, b, c))


def test_telemetry_empty_and_last_50(client):
    assert client.get(SUMMARY).json()["total_calls"] == 0
    with Session(app.state.engine) as db:
        db.add_all(AgentRun(agent_name="agent", model=str(i % 2), latency_ms=i) for i in range(55))
        db.commit()
    stats = client.get(SUMMARY).json()
    assert stats["total_calls"] == 55 and stats["avg_latency_ms"] == 27
    assert stats["by_model"]["0"]["total_calls"] == 28
    assert [r["latency_ms"] for r in stats["recent_runs"]] == list(range(54, 4, -1))

import json
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Request
from sqlalchemy import func, literal_column, select, update

from ..db import DB
from ..models import ExamSession
from ..schemas import ExamApply, ExamCreate, ExamReply, ExamSessionOut
from ..services.examiner import next_step, prompt_for
from ..services.llm_client import LLMError
from .graph import require_node

router = APIRouter(tags=["examiner"])


def require_exam(db: DB, session_id: str) -> ExamSession:
    exam = db.get(ExamSession, session_id)
    if not exam:
        raise HTTPException(404, "Проверка не найдена")
    return exam


def present(exam: ExamSession) -> ExamSessionOut:
    messages = json.loads(exam.messages_json)
    meta = messages[-1]["meta"] if messages else {}
    evaluation = meta.get("final_evaluation") or {}
    return ExamSessionOut(
        id=exam.id, workspace_id=exam.workspace_id, node_ids=json.loads(exam.node_ids_json),
        mode=exam.mode, messages=messages, status=exam.status, score=exam.score,
        suggested_status=exam.suggested_status, gaps_md=exam.gaps_md,
        verified_status=evaluation.get("verified_status"), applied=meta.get("applied", False),
        created_at=exam.created_at, finished_at=exam.finished_at,
    )


def save_turn(db: DB, session_id: str, previous: str, **values) -> ExamSession:
    # An overlapping reply or apply must never overwrite newer messages.
    result = db.execute(
        update(ExamSession)
        .where(ExamSession.id == session_id, ExamSession.messages_json == previous)
        .values(**values)
    )
    if not result.rowcount:
        raise HTTPException(409, "Проверка уже изменилась. Откройте её заново из истории.")
    return require_exam(db, session_id)


def advance(
    request: Request, db: DB, data: ExamCreate,
    exam: ExamSession | None = None, answer: str | None = None,
) -> ExamSessionOut:
    nodes = [require_node(db, node_id, data.workspace_id) for node_id in data.node_ids]
    prompt = prompt_for(db, data.mode, nodes)
    previous = exam.messages_json if exam else "[]"
    session_id = exam.id if exam else None
    history = json.loads(previous)
    if answer is not None:
        history.append({"role": "user", "content": answer, "meta": {}})

    # Release the connection during inference. Telemetry commits independently.
    db.close()
    try:
        step = next_step(request.app.state.llm, data.workspace_id, data.mode, prompt, history)
    except LLMError as exc:
        raise HTTPException(502, str(exc)) from exc

    for node_id in data.node_ids:
        require_node(db, node_id, data.workspace_id)
    content = "\n\n".join(filter(None, [step.step_feedback, step.next_question]))
    history.append({"role": "assistant", "content": content, "meta": step.model_dump()})
    values = {"messages_json": json.dumps(history, ensure_ascii=False)}
    if evaluation := step.final_evaluation:
        values.update(
            status="completed", score=evaluation.score, suggested_status=evaluation.suggested_node_status,
            gaps_md=evaluation.gaps_md, finished_at=datetime.now(timezone.utc).replace(tzinfo=None),
        )
    if session_id:
        saved = save_turn(db, session_id, previous, **values)
    else:
        saved = ExamSession(
            workspace_id=data.workspace_id, node_ids_json=json.dumps(data.node_ids),
            mode=data.mode, created_at=datetime.now(timezone.utc).replace(tzinfo=None), **values,
        )
        db.add(saved)
    db.commit()
    return present(saved)


@router.post("/examiner/sessions", status_code=201)
def start(data: ExamCreate, db: DB, request: Request) -> ExamSessionOut:
    return advance(request, db, data)


@router.post("/examiner/sessions/{session_id}/reply")
def reply(session_id: str, data: ExamReply, db: DB, request: Request) -> ExamSessionOut:
    exam = require_exam(db, session_id)
    if exam.status != "active":
        raise HTTPException(409, "Проверка уже завершена")
    selection = ExamCreate(
        workspace_id=exam.workspace_id, node_ids=json.loads(exam.node_ids_json), mode=exam.mode,
    )
    return advance(request, db, selection, exam, data.answer)


@router.post("/examiner/sessions/{session_id}/apply")
def apply(
    session_id: str, db: DB, data: ExamApply | None = None, update_status: bool = True,
) -> ExamSessionOut:
    exam = require_exam(db, session_id)
    result = present(exam)
    if result.status != "completed" or not result.verified_status or not result.suggested_status:
        raise HTTPException(409, "Сначала завершите проверку")
    if result.applied:
        return result

    if data is not None:
        update_status = update_status and data.update_status

    # Store acceptance with the verdict, in the same transaction as both nodes.
    messages = json.loads(exam.messages_json)
    messages[-1]["meta"]["applied"] = True
    save_turn(db, exam.id, exam.messages_json, messages_json=json.dumps(messages, ensure_ascii=False))
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    for node_id in result.node_ids:
        node = require_node(db, node_id, result.workspace_id)
        if update_status:
            node.status = result.suggested_status
        node.verified_status = result.verified_status
        node.verified_at = now
        if result.gaps_md.strip():
            separator = "\n\n" if node.content_md else ""
            node.content_md += f"{separator}**Разбор экзаменатора**\n\n{result.gaps_md}"
    db.commit()
    return present(exam)


@router.get("/nodes/{node_id}/sessions")
def history(node_id: str, db: DB) -> list[ExamSessionOut]:
    node = require_node(db, node_id)
    ids = func.json_each(ExamSession.node_ids_json).table_valued("value")
    exams = db.scalars(
        select(ExamSession)
        .where(ExamSession.workspace_id == node.workspace_id,
               select(ids.c.value).where(ids.c.value == node_id).exists())
        .order_by(ExamSession.created_at.desc(), literal_column("rowid").desc())
    )
    return [present(exam) for exam in exams]

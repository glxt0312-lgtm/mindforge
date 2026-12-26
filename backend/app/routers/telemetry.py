from fastapi import APIRouter
from sqlalchemy import func, literal_column, select

from ..db import DB
from ..models import AgentRun
from ..schemas import TelemetrySummary

router = APIRouter(prefix="/telemetry", tags=["telemetry"])


@router.get("/summary")
def summary(db: DB) -> TelemetrySummary:
    metrics = (
        func.count(AgentRun.id).label("total_calls"),
        func.count().filter(AgentRun.success.is_(False)).label("failed_calls"),
        func.coalesce(func.sum(AgentRun.prompt_tokens), 0).label("prompt_tokens"),
        func.coalesce(func.sum(AgentRun.completion_tokens), 0).label("completion_tokens"),
        func.coalesce(func.sum(AgentRun.total_tokens), 0).label("total_tokens"),
        func.coalesce(func.avg(AgentRun.latency_ms), 0).label("avg_latency_ms"),
    )

    def grouped(column):
        rows = db.execute(select(column.label("key"), *metrics).group_by(column).order_by(column))
        return {row["key"]: {m.name: row[m.name] for m in metrics} for row in rows.mappings()}

    totals = db.execute(select(*metrics)).mappings().one()
    recent = db.scalars(
        select(AgentRun)
        .order_by(AgentRun.created_at.desc(), literal_column("rowid").desc()).limit(50)
    ).all()
    return TelemetrySummary(
        **totals, by_model=grouped(AgentRun.model), by_agent=grouped(AgentRun.agent_name),
        recent_runs=recent,
    )

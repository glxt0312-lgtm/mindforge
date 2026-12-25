from datetime import datetime
from uuid import uuid4

from sqlalchemy import ForeignKey, Index, Text, UniqueConstraint, func, text
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


class Record(Base):
    __abstract__ = True
    id: Mapped[str] = mapped_column(Text, primary_key=True, default=lambda: str(uuid4()))


class Timestamped(Record):
    __abstract__ = True
    created_at: Mapped[datetime] = mapped_column(server_default=func.current_timestamp())


class Workspace(Timestamped):
    __tablename__ = "workspaces"

    name: Mapped[str] = mapped_column(Text)
    type: Mapped[str] = mapped_column(Text, server_default="custom")
    description: Mapped[str] = mapped_column(Text, server_default="")
    settings_json: Mapped[str] = mapped_column(Text, server_default="{}")


class Node(Timestamped):
    __tablename__ = "nodes"
    __table_args__ = (Index("idx_nodes_workspace", "workspace_id"),)

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    parent_id: Mapped[str | None] = mapped_column(ForeignKey("nodes.id", ondelete="SET NULL"))
    node_type: Mapped[str] = mapped_column(Text, server_default="skill")
    title: Mapped[str] = mapped_column(Text)
    content_md: Mapped[str] = mapped_column(Text, server_default="")
    status: Mapped[str] = mapped_column(Text, server_default="unreviewed")
    verified_status: Mapped[str | None] = mapped_column(Text)
    verified_at: Mapped[datetime | None]
    order_index: Mapped[int] = mapped_column(server_default="0")
    position_x: Mapped[float | None]
    position_y: Mapped[float | None]
    embedding_blob: Mapped[bytes | None]
    metadata_json: Mapped[str] = mapped_column(Text, server_default="{}")
    updated_at: Mapped[datetime] = mapped_column(
        server_default=func.current_timestamp(), onupdate=func.current_timestamp()
    )


class Edge(Record):
    __tablename__ = "edges"
    __table_args__ = (
        Index("idx_edges_workspace", "workspace_id"),
        Index(
            "idx_edges_one_parent", "target_id",
            unique=True, sqlite_where=text("relation_type = 'hierarchy'"),
        ),
        UniqueConstraint("source_id", "target_id", "relation_type"),
    )

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    source_id: Mapped[str] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"))
    target_id: Mapped[str] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"))
    relation_type: Mapped[str] = mapped_column(Text, server_default="hierarchy")
    label: Mapped[str] = mapped_column(Text, server_default="")


class ExamSession(Timestamped):
    __tablename__ = "exam_sessions"

    workspace_id: Mapped[str] = mapped_column(ForeignKey("workspaces.id", ondelete="CASCADE"))
    node_ids_json: Mapped[str] = mapped_column(Text)
    mode: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, server_default="active")
    messages_json: Mapped[str] = mapped_column(Text, server_default="[]")
    score: Mapped[float | None]
    suggested_status: Mapped[str | None] = mapped_column(Text)
    gaps_md: Mapped[str] = mapped_column(Text, server_default="")
    finished_at: Mapped[datetime | None]


class AgentRun(Timestamped):
    __tablename__ = "agent_runs"
    __table_args__ = (Index("idx_runs_workspace", "workspace_id"),)

    workspace_id: Mapped[str | None] = mapped_column(
        ForeignKey("workspaces.id", ondelete="SET NULL")
    )
    agent_name: Mapped[str] = mapped_column(Text)
    model: Mapped[str] = mapped_column(Text)
    prompt_tokens: Mapped[int] = mapped_column(server_default="0")
    completion_tokens: Mapped[int] = mapped_column(server_default="0")
    total_tokens: Mapped[int] = mapped_column(server_default="0")
    latency_ms: Mapped[int] = mapped_column(server_default="0")
    success: Mapped[bool] = mapped_column(server_default="1")
    error_text: Mapped[str | None] = mapped_column(Text)

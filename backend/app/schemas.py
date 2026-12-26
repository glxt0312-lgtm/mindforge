from datetime import datetime
from typing import Annotated, Literal

from pydantic import (
    BaseModel, ConfigDict, Field, FiniteFloat, StringConstraints, field_validator, model_validator,
)

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
WorkspaceType = Literal["roadmap", "research", "custom"]
NodeType = Literal["domain", "topic", "skill", "paper", "concept", "note"]
Status = Literal[
    "unreviewed", "not_needed", "maybe_needed", "want_to_learn", "learning", "known"
]
Verification = Literal["gap", "partial", "verified"]
ExamMode = Literal["blitz", "feynman", "cross_node"]
Relation = Literal["hierarchy", "prerequisite", "semantic", "contradiction"]


class Payload(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)


class Patch(Payload):
    # Omitted fields remain unchanged. Only these columns accept an explicit null.
    @field_validator("*")
    @classmethod
    def validate_null(cls, value, info):
        if value is None and info.field_name not in {"position_x", "position_y", "verified_status"}:
            raise ValueError("Поле не может быть null")
        return value


class WorkspaceCreate(Payload):
    name: Name
    type: WorkspaceType = "custom"
    description: str = ""


class WorkspacePatch(Patch):
    name: Name | None = None
    type: WorkspaceType | None = None
    description: str | None = None


class WorkspaceOut(WorkspaceCreate):
    id: str
    created_at: datetime
    settings_json: str
    total_nodes: int = 0
    known_percent: float = 0


class NodeCreate(Payload):
    title: Name
    parent_id: Name | None = None
    node_type: NodeType = "skill"
    content_md: str = ""
    status: Status = "unreviewed"
    order_index: int = 0
    position_x: FiniteFloat | None = None
    position_y: FiniteFloat | None = None


class NodePatch(Patch):
    title: Name | None = None
    node_type: NodeType | None = None
    content_md: str | None = None
    status: Status | None = None
    verified_status: Verification | None = None
    order_index: int | None = None
    position_x: FiniteFloat | None = None
    position_y: FiniteFloat | None = None


class NodeOut(NodeCreate):
    id: str
    workspace_id: str
    created_at: datetime
    updated_at: datetime
    verified_status: Verification | None
    verified_at: datetime | None
    metadata_json: str


class EdgeCreate(Payload):
    source_id: Name
    target_id: Name
    relation_type: Relation = "hierarchy"
    label: str = ""


class EdgePatch(Patch):
    source_id: Name | None = None
    target_id: Name | None = None
    relation_type: Relation | None = None
    label: str | None = None


class EdgeOut(EdgeCreate):
    id: str
    workspace_id: str


class ModeVerification(BaseModel):
    status: Verification
    score: float = Field(ge=0, le=1)


class GraphNode(NodeOut):
    stats: dict[Status, int] | None = None
    mode_verifications: dict[ExamMode, ModeVerification] = Field(default_factory=dict)


class GraphOut(BaseModel):
    nodes: list[GraphNode]
    edges: list[EdgeOut]


class ImportSummary(BaseModel):
    domains: int
    topics: int
    skills: int
    status_counts: dict[Status, int]


class ExamCreate(Payload):
    workspace_id: Name
    node_ids: list[Name]
    mode: ExamMode

    @model_validator(mode="after")
    def check_selection(self):
        count = 2 if self.mode == "cross_node" else 1
        if len(self.node_ids) != count or len(set(self.node_ids)) != count:
            raise ValueError("Для сравнения нужны два разных узла, для остальных режимов — один")
        return self


class ExamReply(Payload):
    answer: Name


class ExamApply(Payload):
    update_status: bool = True


class ExamMessage(Payload):
    role: Literal["assistant", "user"]
    content: str
    meta: dict = {}


class ExamSessionOut(Payload):
    id: str
    workspace_id: str
    node_ids: list[str]
    mode: ExamMode
    status: Literal["active", "completed"]
    messages: list[ExamMessage]
    score: float | None
    verified_status: Verification | None
    suggested_status: Status | None
    gaps_md: str
    created_at: datetime
    finished_at: datetime | None
    applied: bool


class RunStats(BaseModel):
    total_calls: int
    failed_calls: int
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    avg_latency_ms: float


class AgentRunOut(Payload):
    id: str
    workspace_id: str | None
    agent_name: str
    model: str
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    latency_ms: int
    success: bool
    error_text: str | None
    created_at: datetime


class TelemetrySummary(RunStats):
    by_model: dict[str, RunStats]
    by_agent: dict[str, RunStats]
    recent_runs: list[AgentRunOut]

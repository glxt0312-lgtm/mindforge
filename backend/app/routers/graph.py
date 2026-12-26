from collections import Counter, defaultdict
from typing import get_args

from fastapi import APIRouter, HTTPException, Response
from sqlalchemy import func, literal_column, select, true
from sqlalchemy.exc import IntegrityError

from ..db import DB
from ..models import Edge, ExamSession, Node
from ..schemas import (
    EdgeCreate, EdgeOut, EdgePatch, ExamMode, GraphNode, GraphOut, ModeVerification,
    NodeCreate, NodeOut, NodePatch, Status,
)
from ..services import exporter
from ..services.examiner import verification_for_score
from .workspaces import require_workspace

router = APIRouter(tags=["graph"])


def require_node(db: DB, node_id: str, workspace_id: str | None = None) -> Node:
    node = db.get(Node, node_id)
    if node is None or (workspace_id is not None and node.workspace_id != workspace_id):
        raise HTTPException(404, "Узел не найден в пространстве")
    return node


def require_edge(db: DB, edge_id: str) -> Edge:
    edge = db.get(Edge, edge_id)
    if edge is None:
        raise HTTPException(404, "Связь не найдена")
    return edge


@router.get("/workspaces/{workspace_id}/export/markdown")
def export_markdown(workspace_id: str, db: DB, node_id: str | None = None) -> Response:
    workspace = require_workspace(db, workspace_id)
    root = require_node(db, node_id, workspace_id) if node_id is not None else None
    nodes = db.scalars(
        select(Node).where(Node.workspace_id == workspace_id)
        .order_by(Node.order_index, Node.created_at, Node.id)
    ).all()
    return Response(
        exporter.markdown(workspace.name, nodes, root), media_type="text/markdown",
        headers={"Content-Disposition": exporter.attachment(root.title if root else workspace.name)},
    )


def latest_verifications(
    db: DB, workspace_id: str,
) -> dict[str, dict[ExamMode, ModeVerification]]:
    # Expand cross-node pairs before ranking. A later comparison may replace
    # the result for only one of the two nodes. No chat transcripts are loaded.
    ids = func.json_each(ExamSession.node_ids_json).table_valued("value")
    rank = func.row_number().over(
        partition_by=(ids.c.value, ExamSession.mode),
        order_by=(ExamSession.finished_at.desc(), literal_column("exam_sessions.rowid").desc()),
    )
    ranked = (
        select(ids.c.value.label("node_id"), ExamSession.mode, ExamSession.score, rank.label("rank"))
        .select_from(ExamSession).join(ids, true())
        .where(ExamSession.workspace_id == workspace_id, ExamSession.status == "completed",
               ExamSession.score.is_not(None))
        .subquery()
    )
    rows = select(ranked.c.node_id, ranked.c.mode, ranked.c.score).where(ranked.c.rank == 1)
    results = defaultdict(dict)
    for node_id, mode, score in db.execute(rows):
        results[node_id][mode] = ModeVerification(status=verification_for_score(score), score=score)
    return results


@router.get("/workspaces/{workspace_id}/graph")
def read_graph(workspace_id: str, db: DB) -> GraphOut:
    require_workspace(db, workspace_id)
    nodes = db.scalars(
        select(Node)
        .where(Node.workspace_id == workspace_id)
        .order_by(Node.order_index, Node.created_at, Node.id)
    ).all()
    edges = db.scalars(select(Edge).where(Edge.workspace_id == workspace_id)).all()
    # Count only skills, walking up the hierarchy in memory (no extra SQL queries).
    parents = {node.id: node.parent_id for node in nodes}
    counts = defaultdict(Counter)
    for node in nodes:
        if node.node_type != "skill":
            continue
        ancestor = node.parent_id
        while ancestor:
            counts[ancestor][node.status] += 1
            ancestor = parents.get(ancestor)
    verifications = latest_verifications(db, workspace_id)
    result = [GraphNode.model_validate(node) for node in nodes]
    for node in result:
        node.mode_verifications = verifications.get(node.id, {})
        if node.node_type in {"domain", "topic"}:
            node.stats = {status: counts[node.id][status] for status in get_args(Status)}
    return GraphOut(nodes=result, edges=edges)


@router.post("/workspaces/{workspace_id}/nodes", status_code=201)
def create_node(workspace_id: str, data: NodeCreate, db: DB) -> NodeOut:
    require_workspace(db, workspace_id)
    if data.parent_id is not None:
        require_node(db, data.parent_id, workspace_id)
    node = Node(workspace_id=workspace_id, **data.model_dump())
    db.add(node)
    if data.parent_id is not None:
        db.flush()
        db.add(Edge(workspace_id=workspace_id, source_id=data.parent_id, target_id=node.id))
    db.commit()
    return NodeOut.model_validate(node)


@router.get("/nodes/{node_id}")
def read_node(node_id: str, db: DB) -> NodeOut:
    return NodeOut.model_validate(require_node(db, node_id))


@router.patch("/nodes/{node_id}")
def update_node(node_id: str, data: NodePatch, db: DB) -> NodeOut:
    node = require_node(db, node_id)
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(node, field, value)
    db.commit()
    return NodeOut.model_validate(node)


@router.delete("/nodes/{node_id}", status_code=204)
def delete_node(node_id: str, db: DB) -> None:
    db.delete(require_node(db, node_id))
    db.commit()


def detach_parent(db: DB, edge: Edge) -> None:
    if edge.relation_type == "hierarchy":
        require_node(db, edge.target_id, edge.workspace_id).parent_id = None


def save_edge(db: DB, workspace_id: str, data: EdgeCreate, edge: Edge | None = None) -> EdgeOut:
    source = require_node(db, data.source_id, workspace_id)
    target = require_node(db, data.target_id, workspace_id)
    if source.id == target.id:
        raise HTTPException(422, "Выберите два разных узла")

    # The hierarchy edge and parent_id always change in the same transaction.
    if edge is not None:
        detach_parent(db, edge)
    if data.relation_type == "hierarchy":
        if target.parent_id is not None:
            raise HTTPException(409, "У узла уже есть родитель")
        ancestor = source
        while ancestor.parent_id is not None:
            if ancestor.parent_id == target.id:
                raise HTTPException(409, "Эта связь создаст цикл в иерархии")
            ancestor = require_node(db, ancestor.parent_id, workspace_id)
        target.parent_id = source.id

    if edge is None:
        edge = Edge(workspace_id=workspace_id)
        db.add(edge)
    for field, value in data.model_dump().items():
        setattr(edge, field, value)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "Такая связь уже существует") from exc
    return EdgeOut.model_validate(edge)


@router.post("/workspaces/{workspace_id}/edges", status_code=201)
def create_edge(workspace_id: str, data: EdgeCreate, db: DB) -> EdgeOut:
    require_workspace(db, workspace_id)
    return save_edge(db, workspace_id, data)


@router.get("/edges/{edge_id}")
def read_edge(edge_id: str, db: DB) -> EdgeOut:
    return EdgeOut.model_validate(require_edge(db, edge_id))


@router.patch("/edges/{edge_id}")
def update_edge(edge_id: str, data: EdgePatch, db: DB) -> EdgeOut:
    edge = require_edge(db, edge_id)
    fields = EdgeCreate.model_validate(edge).model_dump()
    fields.update(data.model_dump(exclude_unset=True))
    return save_edge(db, edge.workspace_id, EdgeCreate(**fields), edge)


@router.delete("/edges/{edge_id}", status_code=204)
def delete_edge(edge_id: str, db: DB) -> None:
    edge = require_edge(db, edge_id)
    detach_parent(db, edge)
    db.delete(edge)
    db.commit()

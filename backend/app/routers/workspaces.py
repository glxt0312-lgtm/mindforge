from fastapi import APIRouter, HTTPException
from sqlalchemy import func, select

from ..db import DB
from ..models import Node, Workspace
from ..schemas import WorkspaceCreate, WorkspaceOut, WorkspacePatch

router = APIRouter(prefix="/workspaces", tags=["workspaces"])


def require_workspace(db: DB, workspace_id: str) -> Workspace:
    workspace = db.get(Workspace, workspace_id)
    if workspace is None:
        raise HTTPException(404, "Пространство не найдено")
    return workspace


def summaries(db: DB, workspace_id: str | None = None) -> list[WorkspaceOut]:
    query = (
        select(Workspace, func.count(Node.id), func.count(Node.id).filter(Node.status == "known"))
        .outerjoin(Node)
        .group_by(Workspace.id)
        .order_by(Workspace.created_at, Workspace.name, Workspace.id)
    )
    if workspace_id is not None:
        query = query.where(Workspace.id == workspace_id)
    result = []
    for workspace, total, known in db.execute(query):
        summary = WorkspaceOut.model_validate(workspace)
        summary.total_nodes = total
        summary.known_percent = round(100 * known / total, 2) if total else 0
        result.append(summary)
    return result


@router.get("")
def list_workspaces(db: DB) -> list[WorkspaceOut]:
    return summaries(db)


@router.post("", status_code=201)
def create_workspace(data: WorkspaceCreate, db: DB) -> WorkspaceOut:
    workspace = Workspace(**data.model_dump())
    db.add(workspace)
    db.commit()
    return WorkspaceOut.model_validate(workspace)


@router.get("/{workspace_id}")
def read_workspace(workspace_id: str, db: DB) -> WorkspaceOut:
    result = summaries(db, workspace_id)
    if not result:
        raise HTTPException(404, "Пространство не найдено")
    return result[0]


@router.patch("/{workspace_id}")
def update_workspace(workspace_id: str, data: WorkspacePatch, db: DB) -> WorkspaceOut:
    workspace = require_workspace(db, workspace_id)
    for field, value in data.model_dump(exclude_unset=True).items():
        setattr(workspace, field, value)
    db.commit()
    return read_workspace(workspace_id, db)


@router.delete("/{workspace_id}", status_code=204)
def delete_workspace(workspace_id: str, db: DB) -> None:
    db.delete(require_workspace(db, workspace_id))
    db.commit()

import json
from uuid import uuid4

from fastapi import APIRouter, Form, HTTPException, Query, UploadFile
from sqlalchemy import delete

from ..db import DB
from ..models import Edge, Node
from ..schemas import ImportSummary
from ..services.xlsx_parser import RoadMapError, parse_xlsx
from .workspaces import require_workspace

router = APIRouter(tags=["imports"])


@router.post("/workspaces/{workspace_id}/import/xlsx")
def import_xlsx(
    workspace_id: str, file: UploadFile, db: DB,
    replace_existing: bool = Query(False),
    replace_field: bool | None = Form(None, alias="replace_existing"),
) -> ImportSummary:
    require_workspace(db, workspace_id)
    if not (file.filename or "").lower().endswith(".xlsx"):
        raise HTTPException(422, "Выберите файл .xlsx.")
    try:
        roadmap = parse_xlsx(file.file)
    except RoadMapError as exc:
        raise HTTPException(422, str(exc)) from exc

    # Parse before deleting. Both deletes and the new graph share a single commit.
    if replace_field is not None:
        replace_existing = replace_field
    if replace_existing:
        db.execute(delete(Edge).where(Edge.workspace_id == workspace_id))
        db.execute(delete(Node).where(Node.workspace_id == workspace_id))

    # Cell addresses are unique within this sheet. Allocate fresh IDs per import.
    ids = {n.excel_cell: str(uuid4()) for n in roadmap.nodes}
    edges = []
    for item in roadmap.nodes:
        parent_id = ids[item.parent_cell] if item.parent_cell else None
        node = Node(
            id=ids[item.excel_cell], workspace_id=workspace_id, parent_id=parent_id,
            title=item.title, node_type=item.node_type, status=item.status,
            order_index=item.order_index,
            metadata_json=json.dumps({"excel_cell": item.excel_cell, "is_custom": item.is_custom}),
        )
        db.add(node)
        if parent_id:
            edges.append(Edge(
                workspace_id=workspace_id, source_id=parent_id, target_id=node.id,
                relation_type="hierarchy",
            ))
    db.flush()
    db.add_all(edges)
    db.commit()
    return roadmap.summary

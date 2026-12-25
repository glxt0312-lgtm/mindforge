from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import Settings
from .db import Base, create_db_engine
from .routers import graph, imports, workspaces


@asynccontextmanager
async def lifespan(app: FastAPI):
    engine = create_db_engine(Settings().database_url)
    app.state.engine = engine
    try:
        Base.metadata.create_all(engine)
        yield
    finally:
        engine.dispose()


app = FastAPI(title="MindForge", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Content-Type"],
)
app.include_router(workspaces.router, prefix="/api")
app.include_router(graph.router, prefix="/api")
app.include_router(imports.router, prefix="/api")

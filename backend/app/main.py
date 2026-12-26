from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import Settings
from .db import Base, create_db_engine
from .routers import examiner, graph, imports, telemetry, workspaces
from .services.llm_client import LLMClient


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = Settings()
    engine = create_db_engine(settings.database_url)
    app.state.engine = engine
    app.state.llm = LLMClient(settings, engine)
    try:
        Base.metadata.create_all(engine)
        yield
    finally:
        app.state.llm.sdk.close()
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
app.include_router(examiner.router, prefix="/api")
app.include_router(telemetry.router, prefix="/api")

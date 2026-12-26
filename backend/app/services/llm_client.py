import json
import re
from collections.abc import Callable
from datetime import datetime, timezone
from time import perf_counter
from typing import TypeVar

from openai import APIStatusError, APITimeoutError, OpenAI
from pydantic import ValidationError
from sqlalchemy import Engine, select
from sqlalchemy.orm import Session

from ..config import Settings
from ..models import AgentRun, Workspace

T = TypeVar("T")


class LLMError(Exception):
    """An error that can safely be displayed in the examiner panel."""


def extract_json(text: str) -> str:
    """Accept fenced JSON or a JSON object surrounded by provider commentary."""
    text = text.strip()
    if text.startswith("["):
        return text
    if not text.startswith("{"):
        fence = re.search(r"```(?:json)?\s*(.*?)\s*```", text, re.I | re.S)
        if fence:
            return fence[1]
    start = text.find("{")
    if start < 0:
        return text
    try:
        _, end = json.JSONDecoder().raw_decode(text, start)
    except json.JSONDecodeError:
        return text  # Let Pydantic report the original parse error.
    return text[start:end]


def format_unsupported(exc: APIStatusError) -> bool:
    message = str(exc).lower()
    return exc.status_code == 400 or (
        "response_format" in message and
        any(word in message for word in ("unsupported", "not supported", "unknown", "unrecognized"))
    )


class LLMClient:
    def __init__(self, settings: Settings, engine: Engine):
        self.settings = settings
        self.engine = engine
        # SDK retries would be invisible in agent_runs.
        self.sdk = OpenAI(
            base_url=settings.llm_base_url,
            api_key=settings.llm_api_key.get_secret_value(),
            timeout=settings.llm_timeout,
            max_retries=0,
        )

    def complete_json(
        self, workspace_id: str, agent_name: str, messages: list[dict[str, str]],
        validate: Callable[[str], T],
    ) -> T:
        formatted = True
        corrected = False
        while True:
            try:
                return self._attempt(workspace_id, agent_name, messages, formatted, validate)
            except ValidationError as exc:
                if corrected:
                    raise LLMError("Модель дважды вернула некорректный JSON. Повторите запрос.") from exc
                corrected = True
                errors = exc.json(include_input=False, include_url=False, include_context=False)
                messages = [*messages, {
                    "role": "user",
                    "content": f"Исправь ошибки валидации Pydantic и верни только JSON. {errors}",
                }]
            except APIStatusError as exc:
                if formatted and format_unsupported(exc):
                    formatted = False
                    continue
                raise LLMError(f"Провайдер LLM вернул HTTP {exc.status_code}. Проверьте настройки.") from exc
            except APITimeoutError as exc:
                raise LLMError("Истекло время ожидания ответа модели.") from exc
            except Exception as exc:
                raise LLMError("Не удалось получить ответ LLM. Проверьте адрес и запуск модели.") from exc

    def _attempt(
        self, workspace_id: str, agent_name: str, messages: list[dict[str, str]],
        formatted: bool, validate: Callable[[str], T],
    ) -> T:
        run = AgentRun(
            agent_name=agent_name, model=self.settings.llm_model, success=False,
            created_at=datetime.now(timezone.utc).replace(tzinfo=None),
        )
        started = perf_counter()
        try:
            result = self.sdk.chat.completions.create(
                model=run.model, temperature=self.settings.llm_temperature, messages=messages,
                **({"response_format": {"type": "json_object"}} if formatted else {}),
            )
            if usage := result.usage:
                run.prompt_tokens = usage.prompt_tokens or 0
                run.completion_tokens = usage.completion_tokens or 0
                run.total_tokens = usage.total_tokens or run.prompt_tokens + run.completion_tokens
            content = result.choices[0].message.content if result.choices else None
            value = validate(extract_json(content or ""))
            run.success = True
            return value
        except ValidationError as exc:
            run.error_text = exc.json(include_input=False, include_url=False, include_context=False)[:1000]
            raise
        except Exception as exc:
            error = f"{type(exc).__name__}: {exc}"
            key = self.settings.llm_api_key.get_secret_value()
            run.error_text = (error.replace(key, "***") if key else error)[:1000]
            raise
        finally:
            run.latency_ms = round((perf_counter() - started) * 1000)
            # A rejected turn must still have a durable run, even if the workspace
            # was removed while the request was in flight.
            with Session(self.engine) as log:
                run.workspace_id = log.scalar(select(Workspace.id).where(Workspace.id == workspace_id))
                log.add(run)
                log.commit()

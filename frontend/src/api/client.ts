import type {
  EdgeFields, ExamMode, ExamSession, Graph, GraphEdge, GraphNode, ImportSummary, NodeFields,
  TelemetrySummary, Workspace, WorkspaceFields,
} from '../types'

async function request<T>(path: string, method = 'GET', body?: object): Promise<T> {
  const response = await fetch('/api' + path, {
    method,
    headers: body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {},
    body: body instanceof FormData ? body : JSON.stringify(body),
  })
  if (!response.ok) {
    const error = await response.json().catch(() => null)
    if (typeof error?.detail === 'string') throw new Error(error.detail)
    if (response.status === 422) throw new Error('Проверьте заполнение полей')
    throw new Error('Сервер не ответил на запрос. Проверьте запуск бэкенда.')
  }
  return response.status === 204 ? undefined as T : response.json()
}

type Position = { position_x: number; position_y: number }

export const api = {
  workspaces: () => request<Workspace[]>('/workspaces'),
  createWorkspace: (data: WorkspaceFields) => request<Workspace>('/workspaces', 'POST', data),
  updateWorkspace: (id: string, data: WorkspaceFields) => request<Workspace>('/workspaces/' + id, 'PATCH', data),
  deleteWorkspace: (id: string) => request<void>('/workspaces/' + id, 'DELETE'),

  graph: (ws: string) => request<Graph>(`/workspaces/${ws}/graph`),
  importXlsx: (ws: string, file: File, replace: boolean) => {
    const body = new FormData()
    body.append('file', file)
    body.append('replace_existing', String(replace))
    return request<ImportSummary>(`/workspaces/${ws}/import/xlsx`, 'POST', body)
  },
  markdownUrl: (ws: string, node?: string) =>
    `/api/workspaces/${ws}/export/markdown` + (node ? `?node_id=${encodeURIComponent(node)}` : ''),

  startExam: (workspace_id: string, node_ids: string[], mode: ExamMode) =>
    request<ExamSession>('/examiner/sessions', 'POST', { workspace_id, node_ids, mode }),
  reply: (id: string, answer: string) =>
    request<ExamSession>(`/examiner/sessions/${id}/reply`, 'POST', { answer }),
  apply: (id: string, update_status = true) =>
    request<ExamSession>(`/examiner/sessions/${id}/apply`, 'POST', { update_status }),
  sessions: (node: string) => request<ExamSession[]>(`/nodes/${node}/sessions`),
  telemetry: () => request<TelemetrySummary>('/telemetry/summary'),
  createNode: (ws: string, data: NodeFields & { parent_id: string | null }) =>
    request<GraphNode>(`/workspaces/${ws}/nodes`, 'POST', data),
  updateNode: (id: string, data: NodeFields | Position) => request<GraphNode>('/nodes/' + id, 'PATCH', data),
  deleteNode: (id: string) => request<void>('/nodes/' + id, 'DELETE'),

  createEdge: (ws: string, data: EdgeFields) => request<GraphEdge>(`/workspaces/${ws}/edges`, 'POST', data),
  updateEdge: (id: string, data: EdgeFields) => request<GraphEdge>('/edges/' + id, 'PATCH', data),
  deleteEdge: (id: string) => request<void>('/edges/' + id, 'DELETE'),
}

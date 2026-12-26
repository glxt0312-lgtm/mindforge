export const workspaceTypes = {
  custom: 'Свободный граф',
  roadmap: 'Карта навыков',
  research: 'Исследование',
}
export const nodeTypes = {
  skill: 'Навык',
  domain: 'Домен',
  topic: 'Направление',
  paper: 'Статья',
  concept: 'Понятие',
  note: 'Заметка',
}
export const statuses = {
  unreviewed: 'Не просмотрено',
  not_needed: 'Не нужно',
  maybe_needed: 'Может нужно',
  want_to_learn: 'Хочу знать',
  learning: 'Изучаю / знаю плохо',
  known: 'Знаю',
}
export type Status = keyof typeof statuses
export const statusColors: Record<Status, string> = {
  unreviewed: '#E5E7EB', not_needed: '#9CA3AF', maybe_needed: '#60A5FA',
  want_to_learn: '#F97316', learning: '#EAB308', known: '#22C55E',
}
export const statusKeys = Object.keys(statuses) as Status[]
export interface Filters {
  search: string
  statuses: Status[]
}

export interface ImportSummary {
  domains: number
  topics: number
  skills: number
  status_counts: Record<Status, number>
}
export const relations = {
  hierarchy: 'Иерархия',
  prerequisite: 'Предварительное условие',
  semantic: 'Смысловая связь',
  contradiction: 'Противоречие',
}

export interface WorkspaceFields {
  name: string
  type: keyof typeof workspaceTypes
  description: string
}

export interface Workspace extends WorkspaceFields {
  id: string
  total_nodes: number
  known_percent: number
  settings_json: string
  created_at: string
}

export interface NodeFields {
  title: string
  node_type: keyof typeof nodeTypes
  content_md: string
  status: keyof typeof statuses
}

export interface GraphNode extends NodeFields {
  id: string
  workspace_id: string
  position_x: number | null
  position_y: number | null
  parent_id: string | null
  order_index: number
  verified_status: Verification | null
  mode_verifications?: Partial<Record<ExamMode, { status: Verification; score: number }>>
  verified_at: string | null
  metadata_json: string
  stats?: Record<keyof typeof statuses, number> | null
  created_at: string
  updated_at: string
}

export interface EdgeFields {
  source_id: string
  target_id: string
  relation_type: keyof typeof relations
  label: string
}

export interface GraphEdge extends EdgeFields {
  id: string
  workspace_id: string
}

export interface Graph {
  nodes: GraphNode[]
  edges: GraphEdge[]
}

export const examModes = {
  blitz: 'Блиц',
  feynman: 'Фейнман',
  cross_node: 'Сравнение двух узлов',
}
export const verificationLabels = {
  verified: 'Подтверждено',
  partial: 'Частично',
  gap: 'Есть пробелы',
}
export type ExamMode = keyof typeof examModes
export type Verification = keyof typeof verificationLabels
export interface ExamSession {
  id: string
  workspace_id: string
  node_ids: string[]
  mode: ExamMode
  status: 'active' | 'completed'
  messages: { role: 'assistant' | 'user'; content: string; meta: Record<string, unknown> }[]
  score: number | null
  verified_status: GraphNode['verified_status']
  suggested_status: Status | null
  gaps_md: string
  created_at: string
  finished_at: string | null
  applied: boolean
}

interface Usage {
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
}
export interface RunStats extends Usage {
  total_calls: number
  failed_calls: number
  avg_latency_ms: number
}
export interface AgentRun extends Usage {
  id: string
  workspace_id: string | null
  agent_name: string
  model: string
  latency_ms: number
  success: boolean
  error_text: string | null
  created_at: string
}
export interface TelemetrySummary extends RunStats {
  by_model: Record<string, RunStats>
  by_agent: Record<string, RunStats>
  recent_runs: AgentRun[]
}

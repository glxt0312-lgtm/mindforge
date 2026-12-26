import {
  Activity, Blocks, Check, CircleHelp, Database, Download, FileSpreadsheet, FlaskConical, Map, Pencil, Plus,
  Search, Workflow, X, type LucideProps,
} from 'lucide-react'
import { api } from '../api/client'
import { statuses, statusKeys, statusColors, type Filters, type Workspace } from '../types'

const workspaceIcons = { custom: Blocks, research: FlaskConical, roadmap: Map }

export function WorkspaceIcon({ workspace, ...props }: LucideProps & { workspace?: Workspace }) {
  const Icon = workspace ? workspaceIcons[workspace.type] : Workflow
  return <Icon {...props} />
}

interface Props {
  items: Workspace[]
  active?: Workspace
  open: boolean
  connected: boolean
  onClose: () => void
  onSelect: (id: string) => void
  onEdit: (workspace?: Workspace) => void
  onImport: () => void
  onTelemetry: () => void
  filters: Filters
  onFilters: (filters: Filters) => void
  onHelp: () => void
}

export default function WorkspaceSidebar(props: Props) {
  const { filters, onFilters } = props
  return (
    <>
      {props.open && <button aria-label="Закрыть меню" onClick={props.onClose} className="fixed inset-0 z-20 bg-slate-900/20 md:hidden" />}
      <aside className={`sidebar ${props.open ? 'open' : ''}`}>
        <div className="flex h-[76px] shrink-0 items-center gap-2.5 px-5">
          <img width="34" height="34" src="/mark.svg" alt="" />
          <span className="text-[21px] font-extrabold tracking-[-0.05em]">MindForge</span>
          <button className="icon-btn ml-auto md:hidden" onClick={props.onClose} aria-label="Закрыть"><X /></button>
        </div>
        <div className="mx-5 mb-2 mt-3 flex items-center justify-between">
          <h2 className="eyebrow">Пространства</h2>
          <span className="text-xs font-semibold text-slate-500">{props.items.length}</span>
        </div>
        <nav className="max-h-[26vh] shrink-0 overflow-auto px-3" aria-label="Пространства">
          {props.items.map(item => {
            const active = props.active?.id === item.id
            return (
              <div key={item.id} className={`workspace group ${active ? 'active' : ''}`}>
                <button className="flex min-w-0 flex-1 items-center gap-2.5 py-3 pl-2 text-left"
                  onClick={() => props.onSelect(item.id)} aria-current={active} title={item.description || item.name}>
                  <span className={`glyph ${item.type}`}><WorkspaceIcon workspace={item} size={17} /></span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold">{item.name}</span>
                    <span className="mt-0.5 block text-[11px] font-medium text-slate-500">
                      Узлов {item.total_nodes} · Знаю {Math.round(item.known_percent)}%
                    </span>
                  </span>
                </button>
                <button className="icon-btn mr-1 shrink-0" title="Изменить пространство"
                  aria-label={`Изменить ${item.name}`} onClick={() => props.onEdit(item)}>
                  <Pencil size={14} />
                </button>
              </div>
            )
          })}
        </nav>
        <button className="btn secondary mx-4 mt-2 shrink-0" disabled={!props.connected} onClick={() => props.onEdit()}>
          <Plus size={17} /> Новое пространство
        </button>
        <button className="btn secondary mx-4 mt-2 shrink-0 px-2" disabled={!props.connected || !props.active}
          title={props.active ? 'Загрузить карту в выбранное пространство' : 'Сначала создайте пространство'}
          onClick={props.onImport}>
          <FileSpreadsheet size={16} className="text-emerald-600" /> Импорт RoadMap (.xlsx)
        </button>
        {props.active && (
          <a className="btn secondary mx-4 mt-2 shrink-0 px-2" download href={api.markdownUrl(props.active.id)}>
            <Download size={16} className="text-indigo-600" /> Экспорт карты в .md
          </a>
        )}
        {props.active && (
          <section className="mx-4 mt-5 border-t border-slate-200 pt-4">
            <div className="relative">
              <Search size={16} className="absolute left-3 top-3 text-slate-400" />
              <input type="search" placeholder="Поиск по названию" aria-label="Поиск по названию"
                className="mt-0 pl-9 text-[13px]" value={filters.search}
                onChange={e => onFilters({ ...filters, search: e.target.value })} />
            </div>
            <div className="mb-2 mt-5 flex items-center justify-between">
              <h2 className="eyebrow">Статус</h2>
              {(filters.statuses.length > 0 || filters.search) && <button className="text-xs font-bold text-indigo-600"
                onClick={() => onFilters({ search: '', statuses: [] })}>Сбросить</button>}
            </div>
            {statusKeys.map(status => {
              const checked = filters.statuses.includes(status)
              return (
                <button key={status} aria-pressed={checked}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13px] font-semibold hover:bg-slate-50 ${checked ? 'bg-violet-50 text-indigo-700' : 'text-slate-600'}`}
                  onClick={() => onFilters({ ...filters, statuses: checked
                    ? filters.statuses.filter(s => s !== status) : [...filters.statuses, status] })}>
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: statusColors[status] }} />
                  {statuses[status]}
                  {checked && <Check className="ml-auto" size={14} />}
                </button>
              )
            })}
          </section>
        )}
        <div className="mt-auto px-4 pb-5 pt-4">
          <button className="flex w-full items-center gap-2.5 rounded-lg px-2 py-3 text-[13px] font-semibold text-slate-600 hover:bg-slate-100"
            onClick={props.onTelemetry}><Activity size={17} /> Телеметрия / Токены</button>
          <button className="flex w-full items-center gap-2.5 rounded-lg px-2 py-3 text-[13px] font-semibold text-slate-600 hover:bg-slate-100"
            onClick={props.onHelp}><CircleHelp size={17} /> Как работать с графом</button>
          <div className="mt-3 flex items-center gap-2.5 border-t border-slate-200 px-2 pt-5 text-xs font-medium text-slate-500">
            <Database size={16} /> Локальная база
            <span className={`ml-auto h-2 w-2 rounded-full ${props.connected ? 'bg-emerald-500' : 'bg-slate-300'}`}
              title={props.connected ? 'Подключено' : 'Нет соединения'} />
          </div>
        </div>
      </aside>
    </>
  )
}

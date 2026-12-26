import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeft, Check, ChevronRight, GraduationCap, Link2, LoaderCircle, Maximize2, Minimize2, Send,
} from 'lucide-react'
import { api } from '../api/client'
import {
  examModes, statuses, verificationLabels, type ExamMode, type ExamSession, type GraphNode,
} from '../types'
import MarkdownPreview from './MarkdownPreview'

interface Props {
  node: GraphNode
  nodes: GraphNode[]
  second?: string
  setSecond: (id?: string) => void
  dirty: boolean
  onExamChange: () => void
}

const descriptions: Record<ExamMode, string> = {
  blitz: 'Три вопроса об идее, ограничениях и применении.',
  feynman: 'Объясните тему своими словами. До двух раундов уточнений.',
  cross_node: 'Два вопроса о различиях и связи между темами.',
}

function score(exam: ExamSession) {
  return exam.score === null ? 'Продолжить' : `${Math.round(exam.score * 100)}%`
}

function Verdict({ exam, apply, disabled }: {
  exam: ExamSession
  apply: (updateStatus: boolean) => void
  disabled: boolean
}) {
  const [updateStatus, setUpdateStatus] = useState(true)
  return (
    <section className="rounded-2xl border border-violet-200 bg-violet-50/60 p-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="font-extrabold">{exam.verified_status && verificationLabels[exam.verified_status]}</h3>
          <p className="mt-1 text-xs text-slate-600">Рекомендация — {exam.suggested_status && statuses[exam.suggested_status]}</p>
        </div>
        <strong className="text-2xl font-extrabold text-indigo-700">{score(exam)}</strong>
      </div>
      <h4 className="eyebrow mb-1 mt-4">Пробелы</h4>
      {exam.gaps_md.trim() ? <MarkdownPreview text={exam.gaps_md} /> : <p>Пробелов не выявлено.</p>}
      {exam.applied ? (
        <p className="mt-4 flex items-center gap-2 text-[13px] font-bold text-emerald-700" role="status">
          <Check size={16} /> Разбор сохранён
        </p>
      ) : (
        <>
          <label className="mt-4 flex items-start gap-2 leading-5">
            <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-600"
              checked={updateStatus} disabled={disabled} onChange={e => setUpdateStatus(e.target.checked)} />
            Обновить статус узла на рекомендованный
          </label>
          {exam.mode === 'cross_node' && <p className="mt-2 text-xs text-slate-600">
            {updateStatus ? 'Статус и разбор получат оба узла.' : 'Разбор сохранится в обоих узлах. Их статусы останутся прежними.'}
          </p>}
          <button className="btn primary mt-4 w-full whitespace-normal px-2" disabled={disabled}
            onClick={() => apply(updateStatus)}>
            {updateStatus ? 'Применить статус и сохранить разбор' : 'Сохранить разбор и верификацию'}
          </button>
        </>
      )}
    </section>
  )
}

export default function ExaminerPanel({ node, nodes, second, setSecond, dirty, onExamChange }: Props) {
  const [mode, setMode] = useState<ExamMode>(second ? 'cross_node' : 'blitz')
  const [history, setHistory] = useState<ExamSession[]>([])
  const [exam, setExam] = useState<ExamSession>()
  const [answer, setAnswer] = useState('')
  const [pendingAnswer, setPendingAnswer] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [busy, setBusy] = useState<'history' | 'start' | 'reply' | 'apply' | null>('history')
  const [error, setError] = useState('')
  const panel = useRef<HTMLDialogElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const partner = nodes.find(item => item.id === second)
  const cross = mode === 'cross_node'
  const toggleLabel = expanded ? 'Свернуть' : 'Развернуть'

  // The same dialog stays mounted so drafts and the verdict checkbox survive resizing.
  useLayoutEffect(() => {
    const dialog = panel.current!
    if (expanded) dialog.showModal()
    else dialog.show()
    return () => dialog.close()
  }, [expanded])

  useEffect(() => {
    let live = true
    api.sessions(node.id).then(items => {
      if (live) setHistory(items)
    }).catch(() => {
      if (live) setError('Не удалось загрузить историю проверок.')
    }).finally(() => {
      if (live) setBusy(null)
    })
    return () => { live = false }
  }, [node.id])

  useEffect(() => {
    if (!second) return
    setMode('cross_node')
    setExam(current => current?.node_ids.includes(second) ? current : undefined)
  }, [second])

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
    if (exam?.status === 'active' && !busy) input.current?.focus()
  }, [exam, busy])

  function view(item?: ExamSession) {
    setAnswer('')
    setError('')
    setExam(item)
    if (item) {
      setMode(item.mode)
      setSecond(item.node_ids.find(id => id !== node.id))
    }
  }

  async function submit(action: 'start' | 'reply' | 'apply', updateStatus = true) {
    if (busy) return
    setBusy(action)
    setError('')
    try {
      let result: ExamSession
      if (action === 'start') {
        const ids = cross && partner ? [node.id, partner.id] : [node.id]
        result = await api.startExam(node.workspace_id, ids, mode)
      } else if (exam && action === 'reply') {
        setPendingAnswer(answer.trim())
        setAnswer('')
        result = await api.reply(exam.id, answer.trim())
      } else if (exam) {
        result = await api.apply(exam.id, updateStatus)
      } else return
      if (result.status === 'completed') onExamChange()
      setHistory(previous => [result, ...previous.filter(item => item.id !== result.id)])
      setExam(result)
    } catch (err) {
      if (action === 'reply') setAnswer(answer)
      setError(err instanceof Error ? err.message : 'Не удалось выполнить запрос.')
    } finally {
      setPendingAnswer('')
      setBusy(null)
    }
  }

  return (
    <dialog className="exam-shell" ref={panel} aria-label="Экзаменатор"
      onCancel={event => { event.preventDefault(); setExpanded(false) }}>
    <div className="exam-panel mx-auto flex min-h-0 w-full max-w-3xl flex-col bg-white text-sm">
      <div className="relative shrink-0 border-b py-4 pl-5 pr-14">
        <button type="button" className="icon-btn absolute right-3 top-3" aria-label={toggleLabel}
          title={expanded ? 'Свернуть (Esc)' : 'Развернуть'} onClick={() => setExpanded(!expanded)}>
          {expanded ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
        </button>
        {exam && (
          <button className="mb-2 flex items-center gap-1 text-xs font-bold text-indigo-600"
            disabled={!!busy} onClick={() => view()}>
            <ArrowLeft size={14} /> Режимы и история
          </button>
        )}
        <h2 className="line-clamp-2 break-words text-base font-extrabold" title={node.title}>{node.title}</h2>
        {exam && <p className="mt-1 text-xs text-slate-500">
          {examModes[exam.mode]}{exam.mode === 'cross_node' && ` · ${partner?.title ?? 'Узел удалён'}`}
        </p>}
      </div>
      {!exam ? (
        <div className="min-h-0 flex-1 overflow-auto p-5">
          <fieldset disabled={!!busy} className="grid min-w-0 gap-4">
            <label>Режим проверки
              <select value={mode} onChange={event => {
                const value = event.target.value as ExamMode
                setMode(value)
                if (value !== 'cross_node') setSecond(undefined)
              }}>
                {Object.entries(examModes).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
              </select>
            </label>
            <p className="text-[13px] leading-5 text-slate-600">{descriptions[mode]}</p>
            {cross && (
              <label>Второй узел
                <select value={second ?? ''} onChange={e => setSecond(e.target.value || undefined)}>
                  <option value="">Выберите узел</option>
                  {nodes.filter(item => item.id !== node.id).map(item =>
                    <option key={item.id} value={item.id}>{item.title}</option>)}
                </select>
              </label>
            )}
            <button className="btn primary whitespace-normal" disabled={dirty || (cross && !partner)}
              onClick={() => void submit('start')}>
              {cross ? <><Link2 size={17} /> Проверить связь (Cross-Node)</>
                : <><GraduationCap size={18} /> Начать проверку</>}
            </button>
            <p className="text-xs leading-5 text-slate-500">Для сравнения можно выбрать второй узел на карте с зажатой Shift.</p>
          </fieldset>
          <h3 className="eyebrow mb-2 mt-6 border-t pt-5">История проверок</h3>
          {!history.length && !busy && <p className="text-[13px] text-slate-500">Проверок пока нет.</p>}
          {history.map(item => (
            <button key={item.id} onClick={() => view(item)} disabled={!!busy}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-3 text-left text-[13px] hover:bg-slate-50">
              <span className="min-w-0 flex-1">
                <strong className="block truncate">{examModes[item.mode]}</strong>
                <span className="text-xs text-slate-500">
                  {new Date(item.created_at + 'Z').toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })}
                  {item.applied && ' · Сохранено'}
                </span>
              </span>
              <span className="font-bold text-indigo-600">{score(item)}</span><ChevronRight size={15} />
            </button>
          ))}
        </div>
      ) : (
        <div className="min-h-0 flex-1 space-y-4 overflow-auto p-5" role="log" ref={log}>
          {exam.messages.map((message, index) => message.role === 'assistant' ? (
            <div key={index}>
              <p className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-indigo-600">
                <GraduationCap size={16} /> Экзаменатор
              </p>
              <MarkdownPreview text={message.content} />
            </div>
          ) : <p className="exam-answer" key={index}>{message.content}</p>)}
          {pendingAnswer && <p className="exam-answer">{pendingAnswer}</p>}
          {exam.status === 'completed' && <Verdict exam={exam} disabled={!!busy || dirty}
            apply={updateStatus => void submit('apply', updateStatus)} />}
        </div>
      )}
      {busy && <p role="status" className="flex items-center gap-2 px-5 py-3 text-[13px] font-bold text-indigo-600">
        <LoaderCircle className="animate-spin" size={16} />
        {busy === 'history' ? 'Загрузка истории…' : busy === 'apply' ? 'Сохранение…' : 'Экзаменатор отвечает…'}
      </p>}
      {dirty && <p className="px-5 py-3 text-[13px] text-amber-800">Сначала сохраните изменения во вкладке «Карточка».</p>}
      {error && <p role="alert" className="px-5 py-3 text-[13px] text-red-700">{error}</p>}
      {exam?.status === 'active' && (
        <form className="shrink-0 border-t p-4" onSubmit={event => {
          event.preventDefault()
          if (answer.trim()) void submit('reply')
        }}>
          <textarea ref={input} rows={3} className="mt-0" aria-label="Ваш ответ" placeholder="Ваш ответ…"
            disabled={!!busy} value={answer} onChange={event => setAnswer(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) event.currentTarget.form?.requestSubmit()
            }} />
          <div className="mt-3 flex items-center justify-between">
            <span className="text-xs text-slate-500">Ctrl + Enter</span>
            <button className="btn primary" disabled={!!busy || !answer.trim()}><Send size={15} /> Отправить</button>
          </div>
        </form>
      )}
    </div>
    </dialog>
  )
}

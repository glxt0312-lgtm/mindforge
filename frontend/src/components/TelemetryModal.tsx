import { useEffect, useRef, useState } from 'react'
import { Activity, LoaderCircle, RefreshCw, X } from 'lucide-react'
import { api } from '../api/client'
import type { RunStats, TelemetrySummary } from '../types'

const number = (value: number) => Math.round(value).toLocaleString('ru-RU')
const agents: Record<string, string> = {
  examiner_question: 'Первый вопрос',
  examiner_eval: 'Оценка ответа',
}

function Breakdown({ data }: { data: TelemetrySummary }) {
  const [group, setGroup] = useState<'by_model' | 'by_agent'>('by_model')
  return (
    <section>
      <div className="mb-3 flex items-center gap-2">
        <button className="inspector-tab" aria-pressed={group === 'by_model'} onClick={() => setGroup('by_model')}>
          По моделям
        </button>
        <button className="inspector-tab" aria-pressed={group === 'by_agent'} onClick={() => setGroup('by_agent')}>
          По агентам
        </button>
      </div>
      <div className="overflow-auto rounded-xl border">
        <table>
          <thead><tr>
            <th>{group === 'by_model' ? 'Модель' : 'Агент'}</th><th>Вызовы</th><th>Ошибки</th>
            <th>Вход</th><th>Выход</th><th>Токены</th><th>Среднее, мс</th>
          </tr></thead>
          <tbody>{Object.entries(data[group]).map(([name, item]: [string, RunStats]) => (
            <tr key={name}>
              <td>{name}</td><td>{number(item.total_calls)}</td><td>{number(item.failed_calls)}</td>
              <td>{number(item.prompt_tokens)}</td><td>{number(item.completion_tokens)}</td>
              <td>{number(item.total_tokens)}</td><td>{number(item.avg_latency_ms)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  )
}

function Summary({ data }: { data: TelemetrySummary }) {
  const cards = [
    ['Всего токенов', number(data.total_tokens)],
    ['Вход / выход', `${number(data.prompt_tokens)} / ${number(data.completion_tokens)}`],
    ['Вызовы / ошибки', `${number(data.total_calls)} / ${number(data.failed_calls)}`],
    ['Среднее время', `${number(data.avg_latency_ms)} мс`],
  ]
  return (
    <div className="mt-6 space-y-6">
      <dl className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {cards.map(([label, value]) => (
          <div key={label} className="rounded-xl bg-slate-50 p-3 first:bg-violet-50 first:text-indigo-700">
            <dt className="text-xs font-semibold">{label}</dt>
            <dd className="mt-2 text-lg font-extrabold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {data.total_calls ? <>
        <Breakdown data={data} />
        <section>
          <h3 className="mb-3 font-extrabold">Последние вызовы · {data.recent_runs.length}</h3>
          <div className="max-h-[36dvh] overflow-auto rounded-xl border">
            <table>
              <thead><tr>
                <th>Время</th><th>Модель</th><th>Агент</th><th>Вход</th>
                <th>Выход</th><th>Всего</th><th>мс</th><th>Результат</th>
              </tr></thead>
              <tbody>{data.recent_runs.map(run => (
                <tr key={run.id}>
                  <td>{new Date(run.created_at + 'Z').toLocaleString('ru-RU', {
                    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
                  })}</td>
                  <td>{run.model}</td><td title={run.agent_name}>{agents[run.agent_name] ?? run.agent_name}</td>
                  <td>{number(run.prompt_tokens)}</td><td>{number(run.completion_tokens)}</td>
                  <td>{number(run.total_tokens)}</td><td>{number(run.latency_ms)}</td>
                  <td>{run.success ? <span className="font-bold text-emerald-700">Успешно</span> : (
                    <details className="max-w-60 text-red-700">
                      <summary className="cursor-pointer font-bold">Ошибка</summary>
                      <p className="mt-2 min-w-40 whitespace-normal">{run.error_text}</p>
                    </details>
                  )}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      </> : <p className="py-4 text-center text-sm text-slate-500">Здесь появится статистика после первого вызова модели.</p>}
    </div>
  )
}

export default function TelemetryModal({ close }: { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [data, setData] = useState<TelemetrySummary>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  useEffect(() => {
    let live = true
    setBusy(true)
    setError('')
    api.telemetry().then(summary => {
      if (live) setData(summary)
    }).catch(() => {
      if (live) setError('Не удалось загрузить статистику.')
    }).finally(() => {
      if (live) setBusy(false)
    })
    return () => { live = false }
  }, [revision])

  return (
    <dialog className="telemetry" ref={ref} aria-labelledby="telemetry-title" onCancel={close}>
      <div className="flex items-center gap-2">
        <Activity className="shrink-0 text-indigo-600" size={20} />
        <h2 id="telemetry-title" className="mr-auto text-lg font-extrabold">Телеметрия / Токены</h2>
        <button className="icon-btn" disabled={busy} onClick={() => setRevision(revision + 1)} aria-label="Обновить">
          {busy ? <LoaderCircle className="animate-spin" size={17} /> : <RefreshCw size={17} />}
        </button>
        <button className="icon-btn" onClick={close} aria-label="Закрыть"><X size={19} /></button>
      </div>
      <p className="mt-1 text-[13px] text-slate-500">Все пространства · Учитываются ошибки и повторные запросы</p>
      {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
      {data && <Summary data={data} />}
    </dialog>
  )
}

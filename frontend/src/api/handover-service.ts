import { listRows, saveRows, syncRows } from '@/data/local-store'
import type { ActionResult, EntryRow, PageResult } from '@/data/types'
import { UNITS } from '@/domain/handover'

// 水准成果交接：按接收单位分页认领实收，经办权限仅限归属本班的水准成果。
export const HANDOVER_KEY = 'handover'
export const QACHECK_KEY = 'qacheck'
export const PAGE_SIZE = 50
export const HANDOVER_UNITS = UNITS

export type ReviewTodo = { id: number; 测段编号: string; 质检单号: string; 质检状态: string }
export type UnitStats = { pending: number; received: number; review: number; completed: number }

// 已签收/已移交/已转交的单据都注明过实际接收单位，构成本班的实收回执。
const RECEIPT_STATUSES = ['已签收', '已移交', '已转交']
const ACTIVE_STATUSES = ['待签收', '已签收']

function handoverRows(): EntryRow[] {
  return listRows(HANDOVER_KEY)
}

function today(): string {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function paginate(matched: EntryRow[], page: number, size: number): PageResult {
  const total = matched.length
  const pages = Math.max(1, Math.ceil(total / size))
  const current = Math.min(Math.max(1, page), pages)
  const start = (current - 1) * size
  return { items: matched.slice(start, start + size), total, page: current, size }
}

export function qaStatusFor(row: EntryRow): string {
  const qa = listRows(QACHECK_KEY).find((item) => item['登记编号'] === row['质检单号'])
  return qa ? String(qa.status) : '未登记'
}

// 待领页：只列归属本班、尚未签收的水准成果，接收单位精确匹配（不把复核组算进北区测绘班）。
export function listUnitPending(unit: string, sectionQuery = '', page = 1, size = PAGE_SIZE): PageResult {
  const query = sectionQuery.trim()
  const matched = handoverRows().filter(
    (row) =>
      row['接收单位'] === unit &&
      row.status === '待签收' &&
      (query === '' || String(row['测段编号']).includes(query)),
  )
  return paginate(matched, page, size)
}

// 实收回执：注明本班为实际接收单位的测段回执，转交出去的也留底可查。
export function listUnitReceipts(unit: string, sectionQuery = '', page = 1, size = PAGE_SIZE): PageResult {
  const query = sectionQuery.trim()
  const matched = handoverRows().filter(
    (row) =>
      row['实际接收单位'] === unit &&
      RECEIPT_STATUSES.includes(String(row.status)) &&
      (query === '' || String(row['测段编号']).includes(query)),
  )
  return paginate(matched, page, size)
}

// 测段复核待办：本班在办测段里质检复核尚未确认的，质检员撤回原检查后会回到这里。
export function reviewTodos(unit: string): ReviewTodo[] {
  return handoverRows()
    .filter((row) => row['接收单位'] === unit && ACTIVE_STATUSES.includes(String(row.status)))
    .map((row) => ({
      id: Number(row.id),
      测段编号: String(row['测段编号']),
      质检单号: String(row['质检单号']),
      质检状态: qaStatusFor(row),
    }))
    .filter((item) => item.质检状态 !== '已确认')
}

export function unitStats(unit: string): UnitStats {
  const rows = handoverRows()
  return {
    pending: rows.filter((row) => row['接收单位'] === unit && row.status === '待签收').length,
    received: rows.filter(
      (row) => row['实际接收单位'] === unit && RECEIPT_STATUSES.includes(String(row.status)),
    ).length,
    review: reviewTodos(unit).length,
    completed: rows.filter((row) => row['接收单位'] === unit && row.status === '已移交').length,
  }
}

// 核查去向：按测段原号跨单位查全部交接单，谁当班能办实收、原接收人是谁都能看清。
export function traceSection(sectionQuery: string): EntryRow[] {
  const query = sectionQuery.trim()
  if (!query) {
    return []
  }
  return handoverRows().filter((row) => String(row['测段编号']).includes(query))
}

type LockManagerLike = { request: <T>(name: string, callback: () => T) => Promise<T> }

function lockManager(): LockManagerLike | undefined {
  if (typeof navigator === 'undefined') {
    return undefined
  }
  return (navigator as Navigator & { locks?: LockManagerLike }).locks
}

// 多标签页互斥：同一时刻只允许一个标签页改动交接台账，并发的重复实收只生效一次。
export async function withHandoverLock<T>(fn: () => T): Promise<T> {
  const locks = lockManager()
  if (!locks) {
    return fn()
  }
  return locks.request('survey-station:handover', async () => {
    // 等上一个持锁标签页的落盘传播到本页，再读取台账做校验
    await new Promise((resolve) => setTimeout(resolve, 20))
    return fn()
  })
}

// 签收实收：认领实际收到的测段并登记回执。同一测段同一班组只生效一次。
export function claimSection(id: number, unit: string, operator: string): ActionResult {
  syncRows()
  const rows = handoverRows()
  const row = rows.find((item) => Number(item.id) === id)
  if (!row) {
    return { ok: false, message: `没有找到编号为 ${id} 的水准成果交付` }
  }
  if (row['接收单位'] !== unit) {
    return { ok: false, message: `测段${row['测段编号']}现归属${row['接收单位']}，${unit}无权经办` }
  }
  if (row.status !== '待签收') {
    return { ok: false, message: `测段${row['测段编号']}当前状态「${row.status}」，实收只生效一次` }
  }
  const duplicated = rows.some(
    (item) =>
      item['测段编号'] === row['测段编号'] &&
      item['实际接收单位'] === unit &&
      (item.status === '已签收' || item.status === '已移交'),
  )
  if (duplicated) {
    return { ok: false, message: `${unit}已有测段${row['测段编号']}的实收回执，不重复登记` }
  }
  const qaStatus = qaStatusFor(row)
  if (qaStatus !== '已确认') {
    return { ok: false, message: `测段${row['测段编号']}的质检复核尚未确认（当前${qaStatus}），不得领用起算资料` }
  }
  const next = rows.map((item) =>
    Number(item.id) === id
      ? { ...item, status: '已签收', pending: true, 实际接收单位: unit, 经办人: operator, 签收日期: today() }
      : item,
  )
  saveRows(HANDOVER_KEY, next)
  return { ok: true, message: `${unit}已实收测段${row['测段编号']}，回执已注明实际接收单位` }
}

// 结束交付：经办员核查接收单位后办完移交，质检复核须处于已确认。
export function completeSection(id: number, unit: string, operator: string): ActionResult {
  syncRows()
  const rows = handoverRows()
  const row = rows.find((item) => Number(item.id) === id)
  if (!row) {
    return { ok: false, message: `没有找到编号为 ${id} 的水准成果交付` }
  }
  if (row['实际接收单位'] !== unit) {
    return { ok: false, message: `测段${row['测段编号']}的实收回执不属于${unit}，无权结束交付` }
  }
  if (row.status !== '已签收') {
    return { ok: false, message: `测段${row['测段编号']}当前状态「${row.status}」，不能结束交付` }
  }
  const qaStatus = qaStatusFor(row)
  if (qaStatus !== '已确认') {
    return { ok: false, message: `测段${row['测段编号']}的质检复核尚未确认（当前${qaStatus}），不能结束交付` }
  }
  const next = rows.map((item) =>
    Number(item.id) === id ? { ...item, status: '已移交', pending: false, 经办人: operator } : item,
  )
  saveRows(HANDOVER_KEY, next)
  return { ok: true, message: `测段${row['测段编号']}移交已办完` }
}

// 申请转交：把测段交给其他班组。原单留底（含本班实收回执），新归属班生成待签收单。
export function transferSection(id: number, unit: string, targetUnit: string, operator: string): ActionResult {
  syncRows()
  const rows = handoverRows()
  const row = rows.find((item) => Number(item.id) === id)
  if (!row) {
    return { ok: false, message: `没有找到编号为 ${id} 的水准成果交付` }
  }
  if (row['接收单位'] !== unit) {
    return { ok: false, message: `测段${row['测段编号']}现归属${row['接收单位']}，${unit}无权转出` }
  }
  if (row.status !== '待签收' && row.status !== '已签收') {
    return { ok: false, message: `测段${row['测段编号']}当前状态「${row.status}」，不能转交` }
  }
  const target = targetUnit.trim()
  if (!target) {
    return { ok: false, message: '请选择接收班组' }
  }
  if (target === unit) {
    return { ok: false, message: '不能转交给本班' }
  }
  const existing = rows.some(
    (item) => item['测段编号'] === row['测段编号'] && item['接收单位'] === target && item.status === '待签收',
  )
  if (existing) {
    return { ok: false, message: `${target}已有测段${row['测段编号']}的待签收单` }
  }
  const originNote = row['实际接收单位'] ? `；原实收单位：${row['实际接收单位']}` : ''
  const maxId = Math.max(0, ...rows.map((item) => Number(item.id) || 0))
  const forwarded: EntryRow = {
    id: maxId + 1,
    status: '待签收',
    pending: true,
    abnormal: false,
    测段编号: row['测段编号'],
    交付内容: row['交付内容'],
    交付范围: row['交付范围'],
    接收单位: target,
    实际接收单位: '',
    质检单号: row['质检单号'],
    交付日期: today(),
    签收日期: '',
    经办人: '',
    附注: `由${unit}转交${originNote}`,
  }
  const next = rows.map((item) =>
    Number(item.id) === id
      ? { ...item, status: '已转交', pending: false, 附注: `${item['附注']}；${operator}转交${target}` }
      : item,
  )
  saveRows(HANDOVER_KEY, [...next, forwarded])
  return { ok: true, message: `测段${row['测段编号']}已转交${target}，原单留底可查` }
}

// 供工作台调用的互斥版本：两个标签页同时操作时串行执行，后到者能看到先到者的落盘结果。
export function claimSectionLocked(id: number, unit: string, operator: string): Promise<ActionResult> {
  return withHandoverLock(() => claimSection(id, unit, operator))
}

export function completeSectionLocked(id: number, unit: string, operator: string): Promise<ActionResult> {
  return withHandoverLock(() => completeSection(id, unit, operator))
}

export function transferSectionLocked(
  id: number,
  unit: string,
  targetUnit: string,
  operator: string,
): Promise<ActionResult> {
  return withHandoverLock(() => transferSection(id, unit, targetUnit, operator))
}

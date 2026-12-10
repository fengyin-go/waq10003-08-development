import { beforeEach, describe, expect, it } from 'vitest'

import { filterRows, runAction } from '@/api/local-service'
import {
  claimSection,
  claimSectionLocked,
  completeSection,
  listUnitPending,
  listUnitReceipts,
  reviewTodos,
  traceSection,
  transferSection,
  unitStats,
} from '@/api/handover-service'
import { listRows, resetRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

// 成果交接台业务链路测试：北岭四级水准测段 DP-N17 / 复核组留底 DP-N18。
const NORTH = '北区测绘班'
const REVIEW = '北区测绘班复核组'
const EAST = '东区现场班'

function handoverRow(sectionNo: string, unit?: string): EntryRow {
  const row = listRows('handover').find(
    (item) => item['测段编号'] === sectionNo && (!unit || item['接收单位'] === unit),
  )
  if (!row) throw new Error(`缺少测段${sectionNo}的交接单`)
  return row
}

function idOf(sectionNo: string, unit?: string): number {
  return Number(handoverRow(sectionNo, unit).id)
}

function qaId(code: string): number {
  const row = listRows('qacheck').find((item) => item['登记编号'] === code)
  if (!row) throw new Error(`缺少质检单${code}`)
  return Number(row.id)
}

beforeEach(() => {
  ;['handover', 'qacheck', 'datapack'].forEach((key) => resetRows(key))
})

describe('总台账模糊查找与交接台精确范围', () => {
  it('总台账按接收单位模糊查询北区测绘班时同时列出 DP-N17 和复核组的 DP-N18', () => {
    const matched = filterRows(listRows('datapack'), { 接收单位: '北区测绘班' })
    const codes = matched.map((row) => row['登记编号'])
    expect(codes).toContain('DP-N17')
    expect(codes).toContain('DP-N18')
  })

  it('交接台按接收单位精确区分交付范围，两班各看各的单据', () => {
    const north = listUnitPending(NORTH, 'DP-N')
    expect(north.items.map((row) => row['测段编号'])).toEqual(['DP-N17'])
    const review = listUnitPending(REVIEW)
    expect(review.total).toBe(1)
    expect(review.items[0]['测段编号']).toBe('DP-N18')
    const east = listUnitPending(EAST)
    expect(east.total).toBe(1)
    expect(east.items[0]['测段编号']).toBe('DP-E01')
  })

  it('接收班的经办权限仅限归属本班的水准成果', () => {
    const result = claimSection(idOf('DP-N18', REVIEW), NORTH, '经办员甲')
    expect(result.ok).toBe(false)
    expect(result.message).toContain('无权经办')
  })

  it('北区 5000 条待签收分页可取，首屏之外的待办可按编号找到', () => {
    const first = listUnitPending(NORTH, '', 1, 50)
    expect(first.total).toBe(5000)
    expect(first.items.length).toBe(50)
    expect(first.items[0]['测段编号']).toBe('DP-N17')
    expect(unitStats(NORTH).pending).toBe(5000)
    const deep = listUnitPending(NORTH, 'DP-B4999')
    expect(deep.total).toBe(1)
    expect(deep.items[0]['测段编号']).toBe('DP-B4999')
  })
})

describe('实收与质检复核联动', () => {
  it('同一测段的质检复核确认以前，不得领用起算资料', () => {
    runAction('qacheck', qaId('QACH-N17'), '撤回记录')
    const result = claimSection(idOf('DP-N17'), NORTH, '经办员甲')
    expect(result.ok).toBe(false)
    expect(result.message).toContain('质检复核尚未确认')
    const todos = reviewTodos(NORTH)
    expect(todos.some((item) => item.测段编号 === 'DP-N17' && item.质检状态 === '已撤回')).toBe(true)
  })

  it('两个标签页同时登记同一测段实收只生效一次，原号有且仅有一份回执', async () => {
    const id = idOf('DP-N17')
    // 工作台的互斥入口：并发提交也串行落盘
    const [first, second] = await Promise.all([
      claimSectionLocked(id, NORTH, '经办员甲'),
      claimSectionLocked(id, NORTH, '经办员乙'),
    ])
    expect([first.ok, second.ok].sort()).toEqual([false, true])
    const receipts = traceSection('DP-N17').filter(
      (row) =>
        row['测段编号'] === 'DP-N17' &&
        row['实际接收单位'] === NORTH &&
        (row.status === '已签收' || row.status === '已移交'),
    )
    expect(receipts.length).toBe(1)
    expect(listUnitReceipts(NORTH).total).toBe(1)
  })

  it('已有实收时撤回质检会反映到测段复核待办，重新核定后可办完移交', () => {
    const id = idOf('DP-N17')
    expect(claimSection(id, NORTH, '经办员甲').ok).toBe(true)
    // 北岭标高要补查：质检员在已有实收、现场尚未移交完时撤回原检查
    runAction('qacheck', qaId('QACH-N17'), '撤回记录')
    expect(reviewTodos(NORTH).some((item) => item.测段编号 === 'DP-N17' && item.质检状态 === '已撤回')).toBe(true)
    // 撤回期间不能结束交付
    expect(completeSection(id, NORTH, '经办员甲').ok).toBe(false)
    // 交付员可凭原水准测段回执继续核查去向
    expect(traceSection('DP-N17').some((row) => row['实际接收单位'] === NORTH)).toBe(true)
    // 质检员重新核定后，可办完这次移交
    runAction('qacheck', qaId('QACH-N17'), '提交确认')
    runAction('qacheck', qaId('QACH-N17'), '确认记录')
    const done = completeSection(id, NORTH, '经办员甲')
    expect(done.ok).toBe(true)
    expect(handoverRow('DP-N17', NORTH).status).toBe('已移交')
  })
})

describe('转交与跨单位经办', () => {
  it('实收后转交：原班留回执、不能再次领取，新班可领，双方都能查明去向', () => {
    const id = idOf('DP-N17')
    expect(claimSection(id, NORTH, '经办员甲').ok).toBe(true)
    const moved = transferSection(id, NORTH, EAST, '交班员丙')
    expect(moved.ok).toBe(true)
    // 北区原页还能查自己的实收回执
    const receipts = listUnitReceipts(NORTH)
    expect(
      receipts.items.some((row) => row['测段编号'] === 'DP-N17' && row['实际接收单位'] === NORTH),
    ).toBe(true)
    // 北区待领页不再出现该测段
    expect(listUnitPending(NORTH, 'DP-N17').total).toBe(0)
    // 东区打开时可领还没收走的测段
    const eastPending = listUnitPending(EAST, 'DP-N17')
    expect(eastPending.total).toBe(1)
    const eastRow = eastPending.items[0]
    // 跨单位经办被拦下：北区不能再次领取已转给东区的测段
    const cross = claimSection(Number(eastRow.id), NORTH, '经办员甲')
    expect(cross.ok).toBe(false)
    expect(cross.message).toContain('无权经办')
    // 东区签收后，两班都能查明哪份水准成果已被领用、谁当班能办实收
    expect(claimSection(Number(eastRow.id), EAST, '东区经办').ok).toBe(true)
    const trace = traceSection('DP-N17').filter((row) => row['测段编号'] === 'DP-N17')
    expect(trace.filter((row) => row['实际接收单位']).length).toBe(2)
    expect(trace.some((row) => row['接收单位'] === EAST && row.status === '已签收')).toBe(true)
  })

  it('收件与转交冲突：未实收的测段被转交后，原班在途的勘验收件会被拦下', () => {
    const id = idOf('DP-N17')
    expect(transferSection(id, NORTH, EAST, '交班员丙').ok).toBe(true)
    const lateClaim = claimSection(id, NORTH, '经办员甲')
    expect(lateClaim.ok).toBe(false)
    expect(lateClaim.message).toContain('已转交')
    expect(listUnitPending(EAST, 'DP-N17').total).toBe(1)
  })

  it('重复转交同一测段给同一班组会被拦下', () => {
    const id = idOf('DP-N17')
    expect(transferSection(id, NORTH, EAST, '交班员丙').ok).toBe(true)
    const again = transferSection(id, NORTH, EAST, '交班员丙')
    expect(again.ok).toBe(false)
  })
})

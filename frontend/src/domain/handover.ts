import type { EntryRow } from '@/data/types'

export const MODULE = 'handover'
export const ENTITY = '水准成果交付'
export const NAME = '成果交接'
export const OPERATION_TERM = "签收实收"
export const FIELDS = ["测段编号", "交付内容", "交付范围", "接收单位", "实际接收单位", "质检单号", "交付日期", "签收日期", "经办人", "附注"]
export const REQUIRED_FIELDS = ["测段编号", "交付内容", "接收单位"]
export const STATUS_ORDER = ["待签收", "已签收", "已移交", "已转交"]
export const ACTION_RULES: Record<string, string> = {"签收实收": "已签收", "结束交付": "已移交", "申请转交": "已转交"}
// 交接台按接收单位分页认领，跨单位经办一律拦下。
export const UNITS = ["北区测绘班", "北区测绘班复核组", "东区现场班"]

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}

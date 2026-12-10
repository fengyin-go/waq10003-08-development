<template>
  <section class="page" data-module="handover">
    <header class="page-head">
      <div>
        <h2>成果交接台</h2>
        <p class="page-desc">按接收单位交接水准成果：认领实收、核查回执、申请转交，经办权限仅限归属本班的水准成果。</p>
      </div>
      <label class="operator-field">
        <span>当班经办员</span>
        <input v-model="operator" data-testid="operator" placeholder="经办员姓名" />
      </label>
    </header>

    <nav class="unit-tabs" data-testid="unit-tabs" aria-label="接收单位切换">
      <button
        v-for="item in units"
        :key="item"
        type="button"
        class="unit-tab"
        :class="{ active: item === unit }"
        :data-testid="`unit-tab-${item}`"
        @click="switchUnit(item)"
      >
        {{ item }}
      </button>
    </nav>

    <div class="stat-row">
      <article class="stat-card">
        <span class="stat-label">待签收交付</span>
        <strong class="stat-value" data-testid="stat-pending">{{ stats.pending }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">实收回执</span>
        <strong class="stat-value" data-testid="stat-receipt">{{ stats.received }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">测段复核待办</span>
        <strong class="stat-value" data-testid="stat-review">{{ stats.review }}</strong>
      </article>
      <article class="stat-card">
        <span class="stat-label">已移交测段</span>
        <strong class="stat-value" data-testid="stat-done">{{ stats.completed }}</strong>
      </article>
    </div>

    <p v-if="reviews.length" class="review-banner" data-testid="review-todos">
      <strong>测段复核待办：</strong>
      <span v-for="item in reviews.slice(0, 8)" :key="item.id" class="legend-item">
        {{ item.测段编号 }}（质检{{ item.质检状态 }}）
      </span>
      <span v-if="reviews.length > 8" class="legend-item">另有 {{ reviews.length - 8 }} 条</span>
    </p>

    <nav class="unit-tabs sub-tabs" aria-label="交接业务分类">
      <button type="button" class="unit-tab" :class="{ active: tab === 'todo' }" data-testid="tab-todo" @click="switchTab('todo')">待签收</button>
      <button type="button" class="unit-tab" :class="{ active: tab === 'receipt' }" data-testid="tab-receipt" @click="switchTab('receipt')">实收回执</button>
      <button type="button" class="unit-tab" :class="{ active: tab === 'trace' }" data-testid="tab-trace" @click="switchTab('trace')">核查去向</button>
    </nav>

    <template v-if="tab === 'todo'">
      <form class="filter-bar" @submit.prevent="applySearch">
        <label class="filter-item">
          <span>测段编号</span>
          <input v-model="searchInput" data-testid="todo-search" placeholder="按测段编号检索，如 DP-N17" />
        </label>
        <button class="btn" data-testid="todo-search-submit" type="submit">查询</button>
        <button class="btn ghost" data-testid="todo-search-reset" type="button" @click="resetSearch">重置条件</button>
      </form>

      <div class="table-scroll"><table class="data-table" data-testid="todo-table">
        <thead>
          <tr>
            <th>测段编号</th>
            <th>交付内容</th>
            <th>交付范围</th>
            <th>质检单号</th>
            <th>质检状态</th>
            <th>交付日期</th>
            <th>可执行动作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in todoRows" :key="String(row.id)" :data-testid="`todo-row-${row.id}`">
            <td>{{ row['测段编号'] }}</td>
            <td>{{ row['交付内容'] }}</td>
            <td>{{ row['交付范围'] }}</td>
            <td>{{ row['质检单号'] }}</td>
            <td>{{ qaStatusOf(row) }}</td>
            <td>{{ row['交付日期'] }}</td>
            <td class="row-actions">
              <button class="link" type="button" :data-testid="`claim-${row.id}`" @click="claim(row)">签收实收</button>
              <button class="link" type="button" :data-testid="`transfer-${row.id}`" @click="openTransfer(row)">申请转交</button>
            </td>
          </tr>
          <tr v-if="!todoRows.length">
            <td colspan="7" class="empty-state">本班暂无待签收的水准成果</td>
          </tr>
        </tbody>
      </table></div>

      <footer class="page-foot">
        <span data-testid="todo-summary">共 {{ todoTotal }} 条待签收交付，第 {{ todoPage }} / {{ todoPages }} 页</span>
        <span class="pager">
          <button class="btn ghost" type="button" :disabled="todoPage <= 1" data-testid="todo-prev" @click="gotoPage(todoPage - 1)">上一页</button>
          <button class="btn ghost" type="button" :disabled="todoPage >= todoPages" data-testid="todo-next" @click="gotoPage(todoPage + 1)">下一页</button>
        </span>
      </footer>
    </template>

    <template v-if="tab === 'receipt'">
      <div class="table-scroll"><table class="data-table" data-testid="receipt-table">
        <thead>
          <tr>
            <th>测段编号</th>
            <th>交付内容</th>
            <th>交付范围</th>
            <th>实际接收单位</th>
            <th>签收日期</th>
            <th>当前状态</th>
            <th>质检状态</th>
            <th>可执行动作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in receiptRows" :key="String(row.id)" :data-testid="`receipt-row-${row.id}`">
            <td>{{ row['测段编号'] }}</td>
            <td>{{ row['交付内容'] }}</td>
            <td>{{ row['交付范围'] }}</td>
            <td>{{ row['实际接收单位'] }}</td>
            <td>{{ row['签收日期'] || '—' }}</td>
            <td>{{ row.status }}</td>
            <td>{{ qaStatusOf(row) }}</td>
            <td class="row-actions">
              <template v-if="row.status === '已签收'">
                <button class="link" type="button" :data-testid="`complete-${row.id}`" @click="complete(row)">结束交付</button>
                <button class="link" type="button" :data-testid="`transfer-${row.id}`" @click="openTransfer(row)">申请转交</button>
              </template>
              <span v-else>—</span>
            </td>
          </tr>
          <tr v-if="!receiptRows.length">
            <td colspan="8" class="empty-state">本班还没有实收回执</td>
          </tr>
        </tbody>
      </table></div>
      <footer class="page-foot">
        <span data-testid="receipt-summary">共 {{ receiptTotal }} 份注明本班实收的回执</span>
      </footer>
    </template>

    <template v-if="tab === 'trace'">
      <form class="filter-bar" @submit.prevent="runTrace">
        <label class="filter-item">
          <span>测段原号</span>
          <input v-model="traceInput" data-testid="trace-input" placeholder="输入测段原号核查去向，如 DP-N17" />
        </label>
        <button class="btn" data-testid="trace-submit" type="submit">核查去向</button>
      </form>
      <p v-if="traceSummary" class="trace-summary" data-testid="trace-summary">{{ traceSummary }}</p>
      <div class="table-scroll"><table class="data-table" data-testid="trace-table">
        <thead>
          <tr>
            <th>测段编号</th>
            <th>接收单位</th>
            <th>当前状态</th>
            <th>实际接收单位</th>
            <th>签收日期</th>
            <th>经办人</th>
            <th>附注</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in traceRows" :key="String(row.id)" :data-testid="`trace-row-${row.id}`">
            <td>{{ row['测段编号'] }}</td>
            <td>{{ row['接收单位'] }}</td>
            <td>{{ row.status }}</td>
            <td>{{ row['实际接收单位'] || '—' }}</td>
            <td>{{ row['签收日期'] || '—' }}</td>
            <td>{{ row['经办人'] || '—' }}</td>
            <td>{{ row['附注'] || '—' }}</td>
          </tr>
          <tr v-if="!traceRows.length">
            <td colspan="7" class="empty-state">输入测段原号后核查去向</td>
          </tr>
        </tbody>
      </table></div>
    </template>

    <div v-if="transferRow" class="modal-backdrop" data-testid="transfer-modal">
      <form class="modal" @submit.prevent="submitTransfer">
        <h3>申请转交测段 {{ transferRow['测段编号'] }}</h3>
        <p class="page-desc">当前归属 {{ unit }}，转交后本班不能再次领取该测段，本班已有的实收回执留底可查。</p>
        <label class="create-field">
          <span>接收班组</span>
          <select v-model="transferTarget" data-testid="transfer-target">
            <option v-for="item in transferTargets" :key="item" :value="item">{{ item }}</option>
          </select>
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="transferRow = null">取消</button>
          <button class="btn primary" data-testid="transfer-submit" type="submit">确认转交</button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>{{ unit }} · 成果交接台</span>
      <span v-if="message" class="ok-text" data-testid="handover-message">{{ message }}</span>
      <span v-if="errorMessage" class="error-text" data-testid="handover-error">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

import {
  HANDOVER_UNITS,
  PAGE_SIZE,
  claimSectionLocked,
  completeSectionLocked,
  listUnitPending,
  listUnitReceipts,
  qaStatusFor,
  reviewTodos,
  traceSection,
  transferSectionLocked,
  unitStats,
  type ReviewTodo,
  type UnitStats,
} from '@/api/handover-service'
import { storageKey } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

const units = HANDOVER_UNITS
const unit = ref(units[0])
const tab = ref<'todo' | 'receipt' | 'trace'>('todo')
const operator = ref('当班经办员')

const stats = ref<UnitStats>({ pending: 0, received: 0, review: 0, completed: 0 })
const reviews = ref<ReviewTodo[]>([])

const searchInput = ref('')
const appliedSearch = ref('')
const todoRows = ref<EntryRow[]>([])
const todoTotal = ref(0)
const todoPage = ref(1)
const todoPages = computed(() => Math.max(1, Math.ceil(todoTotal.value / PAGE_SIZE)))

const receiptRows = ref<EntryRow[]>([])
const receiptTotal = ref(0)

const traceInput = ref('')
const traceRows = ref<EntryRow[]>([])
const traceSummary = ref('')

const transferRow = ref<EntryRow | null>(null)
const transferTarget = ref('')

const message = ref('')
const errorMessage = ref('')

const transferTargets = computed(() => units.filter((item) => item !== unit.value))

function qaStatusOf(row: EntryRow): string {
  return qaStatusFor(row)
}

function clearMessages() {
  message.value = ''
  errorMessage.value = ''
}

function reload() {
  stats.value = unitStats(unit.value)
  reviews.value = reviewTodos(unit.value)
  if (tab.value === 'todo') {
    const payload = listUnitPending(unit.value, appliedSearch.value, todoPage.value, PAGE_SIZE)
    todoRows.value = payload.items
    todoTotal.value = payload.total
    todoPage.value = payload.page
  } else if (tab.value === 'receipt') {
    const payload = listUnitReceipts(unit.value)
    receiptRows.value = payload.items
    receiptTotal.value = payload.total
  }
}

function switchUnit(next: string) {
  if (next === unit.value) return
  unit.value = next
  todoPage.value = 1
  searchInput.value = ''
  appliedSearch.value = ''
  clearMessages()
  reload()
}

function switchTab(next: 'todo' | 'receipt' | 'trace') {
  tab.value = next
  clearMessages()
  reload()
}

function applySearch() {
  appliedSearch.value = searchInput.value
  todoPage.value = 1
  reload()
}

function resetSearch() {
  searchInput.value = ''
  appliedSearch.value = ''
  todoPage.value = 1
  reload()
}

function gotoPage(page: number) {
  todoPage.value = page
  reload()
}

function operatorName(): string {
  return operator.value.trim() || '当班经办员'
}

async function claim(row: EntryRow) {
  clearMessages()
  const result = await claimSectionLocked(Number(row.id), unit.value, operatorName())
  if (result.ok) message.value = result.message
  else errorMessage.value = result.message
  reload()
}

async function complete(row: EntryRow) {
  clearMessages()
  const result = await completeSectionLocked(Number(row.id), unit.value, operatorName())
  if (result.ok) message.value = result.message
  else errorMessage.value = result.message
  reload()
}

function openTransfer(row: EntryRow) {
  clearMessages()
  transferRow.value = row
  transferTarget.value = transferTargets.value[0] ?? ''
}

async function submitTransfer() {
  const row = transferRow.value
  if (!row) return
  const result = await transferSectionLocked(Number(row.id), unit.value, transferTarget.value, operatorName())
  if (result.ok) {
    message.value = result.message
    transferRow.value = null
  } else {
    errorMessage.value = result.message
  }
  reload()
}

function runTrace() {
  clearMessages()
  const query = traceInput.value.trim()
  const matched = query ? traceSection(query) : []
  traceRows.value = matched.slice(0, 200)
  if (!query) {
    traceSummary.value = ''
    return
  }
  const exact = matched.filter((row) => row['测段编号'] === query)
  const claimable = exact.find((row) => row.status === '待签收')
  const received = exact.filter((row) => row['实际接收单位'])
  const parts = [
    `当前可办实收：${claimable ? String(claimable['接收单位']) : '无（没有待签收的交接单）'}`,
    `已被领用：${received.length ? received.map((row) => `${row['实际接收单位']}（${row.status}）`).join('、') : '无'}`,
  ]
  if (matched.length > traceRows.value.length) {
    parts.push(`命中 ${matched.length} 条，仅显示前 ${traceRows.value.length} 条`)
  }
  traceSummary.value = parts.join('；')
}

function onStorage(event: StorageEvent) {
  if (event.key === storageKey()) {
    reload()
  }
}

onMounted(() => {
  reload()
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage)
  }
})

onUnmounted(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('storage', onStorage)
  }
})
</script>

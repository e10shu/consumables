const DATA_URL = 'data/consumables.json';
const LOCAL_ITEMS_KEY = 'labConsumables.localItems.v1';
const SELECTED_KEY = 'labConsumables.selected.v1';

let baseItems = [];
let localItems = loadLocalItems();
let selected = loadSelected();
let currentItems = [];

const $ = (id) => document.getElementById(id);
const fmtYen = (n) => Number.isFinite(n) ? `¥${Math.round(n).toLocaleString('ja-JP')}` : '';
const normalize = (s) => String(s ?? '').toLowerCase().normalize('NFKC');

init();

async function init() {
  try {
    const res = await fetch(DATA_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    const data = await res.json();
    baseItems = Array.isArray(data.items) ? data.items : [];
  } catch (err) {
    console.error(err);
    alert('data/consumables.json を読み込めませんでした。GitHub Pagesなどのサーバー上で開くか、READMEのローカル確認方法を試してください。');
  }
  bindEvents();
  refreshFilters();
  render();
}

function bindEvents() {
  ['searchInput','categoryFilter','vendorFilter','sortSelect'].forEach(id => $(id).addEventListener('input', render));
  $('resetBtn').addEventListener('click', () => {
    $('searchInput').value = '';
    $('categoryFilter').value = '';
    $('vendorFilter').value = '';
    $('sortSelect').value = 'category';
    render();
  });
  $('copySelectedBtn').addEventListener('click', copySelectedText);
  $('downloadOrderBtn').addEventListener('click', downloadOrderCsv);
  $('clearSelectedBtn').addEventListener('click', () => {
    selected = {};
    saveSelected();
    render();
  });
  $('downloadDataBtn').addEventListener('click', downloadAllData);
  $('clearLocalBtn').addEventListener('click', () => {
    if (!confirm('ブラウザに一時追加した消耗品を削除しますか？')) return;
    localStorage.removeItem(LOCAL_ITEMS_KEY);
    localItems = [];
    refreshFilters();
    render();
  });
  $('addForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const item = Object.fromEntries(form.entries());
    item.defaultQuantity = Number(item.defaultQuantity || 1);
    item.priceYen = parsePriceNumber(item.priceText);
    item.id = `local-${Date.now()}`;
    item.source = 'ブラウザ追加';
    item.orderText = makeOrderText(item);
    localItems.push(item);
    saveLocalItems();
    event.currentTarget.reset();
    event.currentTarget.defaultQuantity.value = 1;
    refreshFilters();
    render();
  });
}

function allItems() {
  return [...baseItems, ...localItems];
}

function refreshFilters() {
  const items = allItems();
  fillSelect($('categoryFilter'), unique(items.map(x => x.category).filter(Boolean)), 'すべて');
  fillSelect($('vendorFilter'), unique(items.map(x => x.vendor).filter(Boolean)), 'すべて');
}

function fillSelect(select, values, firstLabel) {
  const prev = select.value;
  select.innerHTML = `<option value="">${firstLabel}</option>` + values.map(v => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('');
  if (values.includes(prev)) select.value = prev;
}

function unique(values) {
  return [...new Set(values)].sort((a,b) => a.localeCompare(b, 'ja'));
}

function render() {
  const q = normalize($('searchInput').value);
  const cat = $('categoryFilter').value;
  const vendor = $('vendorFilter').value;
  const sort = $('sortSelect').value;
  currentItems = allItems().filter(item => {
    const haystack = normalize([item.category, item.name, item.code, item.vendor, item.manufacturer, item.package, item.notes, item.sourceUrl].join(' '));
    return (!q || haystack.includes(q)) && (!cat || item.category === cat) && (!vendor || item.vendor === vendor);
  });
  sortItems(currentItems, sort);
  renderRows(currentItems);
  renderSelectedPanel();
  updateStats();
}

function sortItems(items, sort) {
  const byText = (a,b,key) => String(a[key] ?? '').localeCompare(String(b[key] ?? ''), 'ja');
  items.sort((a,b) => {
    if (sort === 'name') return byText(a,b,'name');
    if (sort === 'vendor') return byText(a,b,'vendor') || byText(a,b,'category');
    if (sort === 'priceDesc') return (b.priceYen ?? -1) - (a.priceYen ?? -1);
    if (sort === 'priceAsc') return (a.priceYen ?? Number.MAX_SAFE_INTEGER) - (b.priceYen ?? Number.MAX_SAFE_INTEGER);
    return byText(a,b,'category') || byText(a,b,'name');
  });
}

function renderRows(items) {
  const body = $('itemsBody');
  const tpl = $('rowTemplate');
  body.innerHTML = '';
  $('emptyState').classList.toggle('hidden', items.length > 0);
  const frag = document.createDocumentFragment();
  for (const item of items) {
    const row = tpl.content.firstElementChild.cloneNode(true);
    row.dataset.id = item.id;
    row.querySelector('.category').textContent = item.category || '未分類';
    row.querySelector('.item-name').textContent = item.name || '';
    const codeCell = row.querySelector('.code');
    if (item.sourceUrl) {
      codeCell.innerHTML = `<a href="${escapeAttr(item.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.code || 'リンク')}</a>`;
    } else {
      codeCell.textContent = item.code || '—';
    }
    row.querySelector('.vendor').textContent = item.vendor || '—';
    row.querySelector('.package').textContent = item.package || '—';
    row.querySelector('.price').textContent = item.priceText || fmtYen(item.priceYen) || '—';
    row.querySelector('.notes').textContent = item.notes || '';
    const checkbox = row.querySelector('.select-item');
    const qty = row.querySelector('.qty');
    const saved = selected[item.id];
    checkbox.checked = Boolean(saved);
    qty.value = saved?.quantity || item.defaultQuantity || 1;
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) selected[item.id] = { quantity: Number(qty.value || 1) };
      else delete selected[item.id];
      saveSelected();
      renderSelectedPanel();
      updateStats();
    });
    qty.addEventListener('input', () => {
      if (checkbox.checked) {
        selected[item.id] = { quantity: Number(qty.value || 1) };
        saveSelected();
        renderSelectedPanel();
        updateStats();
      }
    });
    frag.appendChild(row);
  }
  body.appendChild(frag);
}

function getSelectedItems() {
  const map = new Map(allItems().map(i => [i.id, i]));
  return Object.entries(selected)
    .map(([id, state]) => ({ item: map.get(id), quantity: Number(state.quantity || 1) }))
    .filter(x => x.item);
}

function renderSelectedPanel() {
  const list = getSelectedItems();
  $('selectedPanel').classList.toggle('hidden', list.length === 0);
  $('selectedList').innerHTML = list.map(({item, quantity}) => {
    const subtotal = Number.isFinite(item.priceYen) ? fmtYen(item.priceYen * quantity) : '価格不明';
    return `<div class="selected-card"><div><strong>${escapeHtml(item.name)}</strong><br><small>${escapeHtml(item.code || '品番なし')} / ${escapeHtml(item.vendor || '会社未入力')} / ${escapeHtml(item.priceText || fmtYen(item.priceYen) || '価格未入力')}</small></div><small>×${quantity} / ${subtotal}</small></div>`;
  }).join('');
}

function updateStats() {
  const selectedItems = getSelectedItems();
  const total = selectedItems.reduce((sum, {item, quantity}) => sum + (Number.isFinite(item.priceYen) ? item.priceYen * quantity : 0), 0);
  $('totalCount').textContent = allItems().length;
  $('visibleCount').textContent = currentItems.length;
  $('selectedCount').textContent = selectedItems.length;
  $('selectedTotal').textContent = fmtYen(total);
}

function selectedLines() {
  return getSelectedItems().map(({item, quantity}) => {
    const price = item.priceText || fmtYen(item.priceYen) || '価格未入力';
    const url = item.sourceUrl ? `、${item.sourceUrl}` : '';
    return `${item.name}、${item.code || '品番なし'}、${item.vendor || '会社未入力'}、${price}×${quantity}${url}`;
  });
}

async function copySelectedText() {
  const lines = selectedLines();
  if (!lines.length) return alert('発注候補が選ばれていません。');
  const text = lines.join('\n');
  try {
    await navigator.clipboard.writeText(text);
    alert('発注リストをコピーしました。');
  } catch {
    prompt('コピーしてください', text);
  }
}

function downloadOrderCsv() {
  const rows = getSelectedItems();
  if (!rows.length) return alert('発注候補が選ばれていません。');
  const header = ['カテゴリ','品名','品番','会社','包装','価格','数量','小計','備考','URL'];
  const body = rows.map(({item, quantity}) => [
    item.category, item.name, item.code, item.vendor, item.package,
    item.priceText || fmtYen(item.priceYen), quantity,
    Number.isFinite(item.priceYen) ? item.priceYen * quantity : '', item.notes, item.sourceUrl || ''
  ]);
  downloadText(toCsv([header, ...body]), `order-list-${today()}.csv`, 'text/csv;charset=utf-8');
}

function downloadAllData() {
  const payload = {
    metadata: {
      title: '研究室消耗品リスト',
      exportedAt: new Date().toISOString(),
      note: 'このファイルを data/consumables.json として置き換えると、サイトの初期データに反映されます。'
    },
    items: allItems().map(item => ({...item, orderText: makeOrderText(item)}))
  };
  downloadText(JSON.stringify(payload, null, 2), 'consumables.json', 'application/json;charset=utf-8');
}

function parsePriceNumber(text) {
  const match = String(text ?? '').replace(/,/g, '').match(/\d+/);
  return match ? Number(match[0]) : null;
}

function makeOrderText(item) {
  const parts = [item.name, item.code, item.vendor, item.priceText || fmtYen(item.priceYen)].filter(Boolean);
  const qty = Number(item.defaultQuantity || 1);
  return `${parts.join('、')}${qty > 1 ? `×${qty}` : ''}`;
}

function loadLocalItems() {
  try { return JSON.parse(localStorage.getItem(LOCAL_ITEMS_KEY) || '[]'); }
  catch { return []; }
}
function saveLocalItems() { localStorage.setItem(LOCAL_ITEMS_KEY, JSON.stringify(localItems)); }
function loadSelected() {
  try { return JSON.parse(localStorage.getItem(SELECTED_KEY) || '{}'); }
  catch { return {}; }
}
function saveSelected() { localStorage.setItem(SELECTED_KEY, JSON.stringify(selected)); }

function toCsv(rows) {
  return '\ufeff' + rows.map(row => row.map(cell => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
}
function downloadText(text, filename, type) {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(a.href);
}
function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
}
function escapeAttr(str) {
  return escapeHtml(str);
}
function today() { return new Date().toISOString().slice(0,10); }

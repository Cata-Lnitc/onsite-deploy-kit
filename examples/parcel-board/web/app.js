'use strict';
const find = s => document.querySelector(s);
const statuses = ['待寄出', '运输中', '已签收'];
const filters = document.querySelectorAll('#totals button');
const search = find('#query');
const dialog = find('dialog');
const nameField = find('#name');
const notice = find('#notice');
let records = [];
let selected = -1;
let busy = false;

function element(tag, text, style) {
  const cell = document.createElement(tag);
  if (style) cell.className = style;
  if (text !== undefined) cell.textContent = text;
  return cell;
}

function render() {
  for (const filter of filters) {
    const value = Number(filter.dataset.filter);
    filter.setAttribute('aria-pressed', String(value === selected));
    filter.querySelector('b').textContent = records.filter(item => value < 0 || item.state === value).length;
  }
  const text = search.value.trim().toLowerCase();
  const matches = records.filter(item => (selected < 0 || item.state === selected) &&
    ('PK-' + item.id + ' ' + item.name).toLowerCase().includes(text));
  find('#count').textContent = '· ' + matches.length;
  find('#empty').hidden = !!matches.length;
  find('#rows').replaceChildren(...matches.map(item => {
    const row = element('article');
    const identity = element('div', undefined, 'identity');
    identity.append(element('h3', item.name), element('small', 'PK-' + item.id));
    const progress = element('span', statuses[item.state], 'pill state-' + item.state);
    const day = new Date(item.created.replace(' ', 'T') + 'Z');
    const date = element('time', day.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' }) + ' 登记');
    date.dateTime = day.toISOString();
    row.append(identity, date, progress);
    if (item.state < 2) {
      const next = element('button', item.state === 0 ? '标记寄出' : '确认签收', 'advance');
      next.setAttribute('aria-label', item.name + ' ' + next.textContent);
      next.addEventListener('click', () => update('/' + item.id + '/advance', { state: item.state }));
      row.append(next);
    } else row.append(element('span', '✓ 完成', 'done'));
    return row;
  }));
}

async function refresh() {
  const response = await fetch('/api/parcels');
  if (!response.ok) throw new Error('unavailable');
  records = await response.json();
  find('#connection').textContent = '本机已连接';
  find('#connection').className = 'online';
  render();
}

async function update(route, body) {
  if (busy) return;
  busy = true;
  notice.textContent = '';
  try {
    const response = await fetch('/api/parcels' + route, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Onsite-App': '1' }, body: JSON.stringify(body)
    });
    if (!response.ok) {
      if (response.status === 409) { await refresh(); notice.textContent = '状态已变化，列表已刷新。'; return; }
      throw new Error('write failed');
    }
    if (!route) {
      selected = -1;
      search.value = '';
      dialog.close();
      nameField.value = '';
    }
    await refresh();
    notice.textContent = route ? '流转状态已更新。' : '样件已登记。';
  } catch {
    if (dialog.open) dialog.close();
    notice.textContent = '连接异常，请刷新核对后再操作。';
    find('#connection').textContent = '等待重连';
    find('#connection').className = '';
  } finally { busy = false; }
}

filters.forEach(button => button.addEventListener('click', () => {
  selected = Number(button.dataset.filter);
  render();
}));
search.addEventListener('input', render);
find('#add').addEventListener('click', () => { dialog.showModal(); nameField.focus(); });
find('#cancel').addEventListener('click', () => dialog.close());
find('form').addEventListener('submit', event => {
  event.preventDefault();
  if (!nameField.value.trim()) { nameField.focus(); return; }
  update('', { name: nameField.value.trim() });
});
refresh().catch(() => {
  find('#connection').textContent = '连接失败';
  notice.textContent = '请确认本机服务已启动。';
});

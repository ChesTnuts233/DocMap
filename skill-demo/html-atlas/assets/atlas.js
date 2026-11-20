'use strict';
// 只控制本地导航，不读取文件系统或访问网络。
const search = document.querySelector('#search');
const collapsed = new Set();
function refresh() {
  const query = search.value.trim().toLocaleLowerCase();
  const entries = [...document.querySelectorAll('li[data-topic]')].reverse();
  let visible = 0;
  for (const entry of entries) {
    const card = entry.querySelector(':scope > .node-card');
    const ownMatch = card.textContent.toLocaleLowerCase().includes(query);
    const descendants = [...entry.querySelectorAll(':scope > ul > li')];
    const matches = ownMatch || descendants.some(child => !child.hidden);
    entry.hidden = Boolean(query) && !matches;
    if (!entry.hidden) visible++;
    const children = entry.querySelector(':scope > ul');
    const button = card.querySelector('button');
    if (children) {
      children.hidden = !query && collapsed.has(entry.dataset.topic);
      button.textContent = children.hidden ? '展开' : '收起';
      button.setAttribute('aria-expanded', String(!children.hidden));
    }
  }
  document.querySelector('#search-status').textContent = query ? '找到 ' + visible + ' 个节点（含上级路径）' : '点击节点打开 HTML 页面';
}
if (search) {
  search.addEventListener('input', refresh);
  document.querySelectorAll('[data-toggle]').forEach(button => button.addEventListener('click', () => {
    const id = button.dataset.toggle; collapsed.has(id) ? collapsed.delete(id) : collapsed.add(id); refresh();
  }));
  document.querySelector('#expand-all').addEventListener('click', () => { collapsed.clear(); refresh(); });
  document.querySelector('#collapse-all').addEventListener('click', () => { document.querySelectorAll('[data-toggle]').forEach(b => collapsed.add(b.dataset.toggle)); refresh(); });
  refresh();
}

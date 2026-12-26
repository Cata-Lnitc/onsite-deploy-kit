const { createApp, ref, h, onMounted } = Vue;

createApp({
  setup() {
    const tickets = ref([]);
    const release = ref('');
    const title = ref('');
    const busy = ref(false);
    const error = ref('');
    const loaded = ref(false);

    async function sync(path, value) {
      if (busy.value) return;
      busy.value = true;
      error.value = '';
      try {
        if (path) {
          const saved = await fetch(path, { method: 'POST', headers: { 'X-Field-Desk': '1' }, body: value });
          if (!saved.ok) throw new Error('保存失败，请刷新确认后再试。');
          if (path === '/api/tickets') title.value = '';
        }
        const ready = await fetch('/health/ready');
        if (!ready.ok) throw new Error('应用尚未就绪，请稍后刷新。');
        release.value = (await ready.json()).version;
        const result = await fetch('/api/tickets');
        if (!result.ok) throw new Error('无法读取工单，请确认数据库状态。');
        tickets.value = await result.json();
        loaded.value = true;
      } catch (e) {
        error.value = e instanceof TypeError ? '连接中断，请刷新工单列表。' : e.message;
      } finally {
        busy.value = false;
      }
    }

    onMounted(() => sync());
    return () => {
      const open = tickets.value.filter(item => !item.completed).length;
      return [
        h('header', [h('strong', 'Field Desk'), h('span', '本机模拟项目' + (release.value ? '  ·  v' + release.value : ''))]),
        h('section', { class: 'summary' }, [
          h('div', [h('h1', '现场工单'), h('p', loaded.value ? `${open} 项待办 · ${tickets.value.length - open} 项已完成` : '正在读取…')]),
          h('button', { class: 'refresh', disabled: busy.value, onClick: () => sync() }, '刷新列表')
        ]),
        h('form', { onSubmit: e => { e.preventDefault(); if (title.value.trim()) sync('/api/tickets', title.value.trim()); } }, [
          h('input', { 'aria-label': '工单标题', placeholder: '输入一条新的工单', maxlength: 90, value: title.value,
            disabled: busy.value, onInput: e => { title.value = e.target.value; } }),
          h('button', { type: 'submit', disabled: busy.value || !title.value.trim() }, '新增工单')
        ]),
        error.value && h('p', { role: 'alert' }, error.value),
        h('ul', tickets.value.map(ticket => h('li', { key: ticket.id }, [
          h('label', { class: ticket.completed ? 'done' : '' }, [
            h('input', { type: 'checkbox', checked: ticket.completed, disabled: busy.value,
              onChange: event => {
                event.target.checked = ticket.completed;
                sync('/api/tickets/' + ticket.id, String(!ticket.completed));
              } }),
            h('span', ticket.title),
            ticket.priority && h('small', { class: 'priority' }, '常规')
          ]),
          h('small', '#' + String(ticket.id).padStart(3, '0'))
        ]))),
        loaded.value && !tickets.value.length && h('p', '还没有工单，请在上方新增。'),
        h('footer', '独立演示库 · 仅使用虚构数据')
      ];
    };
  }
}).mount('#app');

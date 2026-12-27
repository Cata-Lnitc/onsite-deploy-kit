const {createApp,h,ref,onMounted} = Vue;
createApp({setup() {
  const summary = ref({}), error = ref(false);
  async function refresh(add) {
    try {
      const r = await fetch('/api/tickets',add ? {method:'POST',headers:{'X-Workshop-Action':'add'}} : {});
      if (!r.ok) throw Error();
      summary.value = await r.json();
      error.value = false;
    } catch { error.value = true; }
  }
  onMounted(() => refresh(false));
  return () => [
    h('b','WORKSHOP   /   01   ·   v' + (summary.value.version ?? '…')),
    h('h1','模拟工单 · Sample tickets'),
    h('strong',{'aria-live':'polite'},error.value ? '—' : String(summary.value.count ?? '…')),
    h('p',error.value ? '连接失败 · Connection failed' : '仅含模拟数据 · Synthetic data only'),
    h('button',{onClick:() => refresh(true)},'新增工单 · Add ticket')
  ];
}}).mount('#root');

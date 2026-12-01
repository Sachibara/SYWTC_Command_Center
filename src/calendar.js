export function createLaunchCalendar(doc, onSelect, onCreate, clock = () => new Date()) {
  const el = id => doc.getElementById(id);
  const now = typeof clock === 'function' ? clock : () => clock;
  const monthOf = date => date.getFullYear() * 12 + date.getMonth();
  const dayOf = date => [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('/');
  let shownMonth = monthOf(now());
  let followToday = true;
  let lastDay;
  let timer;
  const win = doc.defaultView;
  let rows = [], editable = false, available = false;

  function draw() {
    const today = now();
    lastDay = dayOf(today);
    if (followToday) shownMonth = monthOf(today);
    const month = new Date(Math.floor(shownMonth / 12), shownMonth % 12, 1);
    const grid = el('calendarGrid');
    grid.replaceChildren();
    el('calendarMonth').textContent = month.toLocaleDateString(undefined, {month:'long',year:'numeric'});
    const cell = (text, cls = '') => {
      const node = doc.createElement('div');
      node.className = cls;
      node.textContent = text;
      grid.append(node);
      return node;
    };
    for (const day of ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']) cell(day,'weekday');
    for (let i=0; i<month.getDay(); i++) cell('');
    const prefix = month.getFullYear() + '-' + String(month.getMonth()+1).padStart(2,'0') + '-';
    const last = new Date(month.getFullYear(),month.getMonth()+1,0).getDate();
    const visible = rows.filter(r => r.start <= prefix+last && r.end >= prefix+'01');
    el('calendarStatus').textContent = !available ? 'Launch data unavailable.' : visible.length ?
      visible.length + (visible.length === 1 ? ' launch' : ' launches') + ' this month.' : 'No launches scheduled this month.';
    for (let n=1;n<=last;n++) {
      const date = prefix + String(n).padStart(2,'0');
      const box = cell('');
      const isToday = shownMonth === monthOf(today) && n === today.getDate();
      if (isToday) {
        box.setAttribute('aria-current', 'date');
        box.title = 'Today';
      }
      if (editable) {
        const day = doc.createElement('button');
        day.className = 'calendar-day'; day.textContent = String(n);
        day.setAttribute('aria-label',(isToday ? 'Today. ' : '') + 'Create launch on '+date);
        day.onclick = () => onCreate(date); box.append(day);
      } else box.textContent = String(n);
      for (const row of visible.filter(r => r.start <= date && date <= r.end)) {
        const button = doc.createElement('button');
        button.className = 'calendar-launch';
        button.textContent = row.name;
        button.setAttribute('aria-label',row.name+' · '+row.phase+' · '+date);
        button.onclick = () => onSelect(row.id);
        box.append(button);
      }
    }
  }
  for (const [id,delta] of [['calendarPrev',-1],['calendarNext',1]]) {
    el(id).onclick = () => { shownMonth += delta; followToday = shownMonth === monthOf(now()); draw(); };
  }
  el('calendarToday').onclick = () => {
    followToday = true; draw();
  };
  function syncDay() {
    win.clearTimeout(timer);
    if (doc.visibilityState === 'hidden') return;
    const current = now();
    if (lastDay !== dayOf(current)) draw();
    const midnight = new Date(current.getFullYear(), current.getMonth(), current.getDate() + 1);
    timer = win.setTimeout(syncDay, Math.min(60000, Math.max(1, midnight - current)));
  }
  doc.addEventListener('visibilitychange', syncDay);
  win.addEventListener('focus', syncDay);
  win.addEventListener('pageshow', syncDay);
  syncDay();
  return (records,canManage,focusDate) => {
    if (focusDate) {
      const [year,m] = focusDate.split('-').map(Number);
      shownMonth = year * 12 + m - 1;
      followToday = shownMonth === monthOf(now());
    }
    available = Array.isArray(records); rows = records || []; editable = available && canManage; draw();
  };
}

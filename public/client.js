(() => {
  const socket = io();

  // --- DOM ---
  const $youName = document.getElementById('you-name');
  const $youAvatar = document.getElementById('you-avatar');
  const $roomName = document.getElementById('room-name');
  const $messagesWrap = document.getElementById('messages-wrap');
  const $messages = document.getElementById('messages');
  const $typing = document.getElementById('typing');
  const $form = document.getElementById('form');
  const $input = document.getElementById('input');

  const $roomInput = document.getElementById('room-input');
  const $roomJoin = document.getElementById('room-join');
  const $userList = document.getElementById('user-list');

  const $nameDialog = document.getElementById('name-dialog');
  const $nameForm = document.getElementById('name-form');
  const $nameInput = document.getElementById('name-input');

  const $dmDialog = document.getElementById('dm-dialog');
  const $dmForm = document.getElementById('dm-form');
  const $dmText = document.getElementById('dm-text');
  const $dmTargetName = document.getElementById('dm-target-name');

  const $themeToggle = document.getElementById('theme-toggle');
  const $sidebar = document.getElementById('sidebar');
  const $sidebarToggle = document.getElementById('sidebar-toggle');
  const $scrollBottom = document.getElementById('scroll-bottom');

  // --- Estado ---
  let my = { id: null, name: localStorage.getItem('chat:name') || '' };
  let currentRoom = localStorage.getItem('chat:room') || 'general';
  let roomUsers = []; // [{id,name}]
  let dmTarget = null; // {id,name}

  // --- Tema (persistente) ---
  const theme = localStorage.getItem('chat:theme') || 'dark';
  document.documentElement.setAttribute('data-theme', theme);
  $themeToggle.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('chat:theme', next);
  });

  // --- Utilidades UI ---
  function fmtTime(ts) {
    const d = new Date(ts);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  function initials(name) {
    return (name || '?').trim().split(/\s+/).slice(0,2).map(s => s[0] || '').join('').toUpperCase();
  }
  function colorFor(name) {
    let h = 0;
    for (let i=0;i<name.length;i++) h = (h*31 + name.charCodeAt(i)) >>> 0;
    const hue = h % 360;
    return `hsl(${hue} 65% 45%)`;
  }
  function linkify(text) {
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    return text.replace(urlRegex, (url) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`);
  }
  function atBottom() {
    const { scrollTop, scrollHeight, clientHeight } = $messagesWrap;
    return scrollTop + clientHeight >= scrollHeight - 10;
  }
  function ensureScrollBottom(force=false) {
    if (force || atBottom()) {
      $messagesWrap.scrollTop = $messagesWrap.scrollHeight;
      $scrollBottom.hidden = true;
    } else {
      $scrollBottom.hidden = false;
    }
  }

  function setSelfAvatar() {
    $youAvatar.textContent = initials(my.name);
    $youAvatar.style.background = colorFor(my.name);
  }

  function renderMessage({ from, text, ts, type }) {
    const isMe = from === my.name;
    const msg = document.createElement('div');
    msg.className = 'msg' + (isMe ? ' me' : '') + (type === 'dm' ? ' dm' : '');

    // avatar
    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.textContent = initials(from);
    avatar.style.background = colorFor(from);
    msg.appendChild(avatar);

    // bubble
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    const tag = type === 'dm' ? 'DM' : `#${currentRoom}`;
    bubble.innerHTML = `
      <div class="meta">
        <strong>${from}</strong>
        <span class="time">${fmtTime(ts)}</span>
        <span class="tag">${tag}</span>
      </div>
      <div class="text">${linkify(escapeHtml(text))}</div>`;
    msg.appendChild(bubble);

    $messages.appendChild(msg);
    ensureScrollBottom(false);
  }

  function renderSystem(text) {
    renderMessage({ from: 'Sistema', text, ts: Date.now(), type: 'system' });
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
      .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  }

  function setTyping(text) { $typing.textContent = text || ''; }
  function setRoomName(r) { currentRoom = r; $roomName.textContent = `#${r}`; localStorage.setItem('chat:room', r); }
  function refreshUserList() {
    $userList.innerHTML = '';
    roomUsers.forEach(u => {
      const li = document.createElement('li');
      const badge = document.createElement('span');
      badge.className = 'user-badge';
      badge.textContent = initials(u.name);
      badge.style.background = colorFor(u.name);

      const label = document.createElement('span');
      label.textContent = (u.id === my.id) ? `${u.name} (tú)` : u.name;

      li.appendChild(badge);
      li.appendChild(label);

      if (u.id !== my.id) {
        li.title = 'Click para enviar DM';
        li.addEventListener('click', () => {
          dmTarget = u;
          $dmTargetName.textContent = u.name;
          $dmText.value = '';
          $dmDialog.showModal();
        });
      }
      $userList.appendChild(li);
    });
  }

  // --- Flujo inicial ---
  function join(name) {
    my.name = name.trim() || 'Invitado';
    localStorage.setItem('chat:name', my.name);
    $youName.textContent = my.name;
    setSelfAvatar();
    socket.emit('join', my.name);
  }

  function joinRoom(room) {
    const r = (room || 'general').trim() || 'general';
    setRoomName(r);
    $messages.innerHTML = '';
    socket.emit('room:join', r);
  }

  // pedir nombre si no existe
  if (!my.name) {
    $nameInput.value = '';
    $nameDialog.showModal();
  } else {
    $youName.textContent = my.name;
    setSelfAvatar();
    socket.emit('join', my.name);
    joinRoom(currentRoom);
  }

  // --- Eventos UI ---
  $nameForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!$nameInput.value.trim()) return;
    $nameDialog.close();
    join($nameInput.value);
    joinRoom(currentRoom);
  });

  $roomJoin.addEventListener('click', () => {
    const r = $roomInput.value.trim() || 'general';
    joinRoom(r);
  });

  $form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $input.value.trim();
    if (!text) return;
    socket.emit('chat:message', text);
    $input.value = '';
    socket.emit('chat:typing', false);
  });

  let typingTimer = null;
  $input.addEventListener('input', () => {
    socket.emit('chat:typing', true);
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => socket.emit('chat:typing', false), 900);
  });

  $sidebarToggle.addEventListener('click', () => {
    $sidebar.classList.toggle('open');
  });

  $messagesWrap.addEventListener('scroll', () => {
    // mostrar botón “Nuevos mensajes” si no estás abajo
    $scrollBottom.hidden = atBottom();
  });
  $scrollBottom.addEventListener('click', () => ensureScrollBottom(true));

  // --- Eventos socket ---
  socket.on('presence:self', ({ id, name }) => { my.id = id; my.name = name; setSelfAvatar(); });

  socket.on('chat:history', (items) => {
    items.forEach(m => renderMessage(m));
    ensureScrollBottom(true);
  });

  socket.on('chat:message', (payload) => {
    renderMessage(payload);
  });

  socket.on('chat:system', (text) => renderSystem(text));

  socket.on('room:presence', (list) => {
    roomUsers = list;
    refreshUserList();
  });

  socket.on('chat:typing', ({ from, isTyping }) => setTyping(isTyping ? `${from} está escribiendo…` : ''));

  socket.on('private:message', (payload) => {
    // mostrar en feed principal con marca DM
    renderMessage(payload);
  });
})();

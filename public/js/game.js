class DoodleGuessGame {
  constructor() {
    this.ws = null;
    this.clientId = null;
    this.room = null;
    this.drawingCanvas = null;
    this.playerName = '';
    this.isDrawer = false;
    this.isHost = false;
    this.isAudience = false;
    
    this.init();
  }

  init() {
    this.drawingCanvas = new DrawingCanvas('game-canvas');
    this.bindEvents();
    this.connectWebSocket();
    this.loadPlayerName();
  }

  loadPlayerName() {
    const savedName = localStorage.getItem('playerName');
    if (savedName) {
      this.playerName = savedName;
      document.getElementById('player-name').value = savedName;
    }
  }

  savePlayerName(name) {
    this.playerName = name;
    localStorage.setItem('playerName', name);
  }

  connectWebSocket() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}`;
    
    this.ws = new WebSocket(wsUrl);

    this.ws.onopen = () => {
      console.log('WebSocket connected');
    };

    this.ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        this.handleMessage(data);
      } catch (e) {
        console.error('Error parsing message:', e);
      }
    };

    this.ws.onclose = () => {
      console.log('WebSocket disconnected');
      setTimeout(() => this.connectWebSocket(), 3000);
    };

    this.ws.onerror = (error) => {
      console.error('WebSocket error:', error);
    };
  }

  sendMessage(type, data = {}) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type, ...data }));
    }
  }

  handleMessage(data) {
    switch (data.type) {
      case 'connected':
        this.clientId = data.clientId;
        this.updateRoomsList(data.rooms);
        break;

      case 'rooms_list':
        this.updateRoomsList(data.rooms);
        break;

      case 'room_joined':
        this.room = data.room;
        this.role = data.role;
        this.showGameScreen();
        this.updateRoomUI();
        break;

      case 'room_state':
        this.room = data.room;
        this.updateRoomUI();
        break;

      case 'room_left':
        this.showLobbyScreen();
        this.updateRoomsList(data.rooms);
        break;

      case 'player_joined':
        this.room.players = data.players;
        if (data.audience) {
          this.room.audience = data.audience;
        }
        this.updatePlayersList();
        this.addSystemMessage(`${data.playerName} 加入了房间`);
        break;

      case 'player_left':
        this.room.players = data.players;
        if (data.audience) {
          this.room.audience = data.audience;
        }
        this.updatePlayersList();
        this.addSystemMessage(`${data.playerName} 离开了房间`);
        break;

      case 'settings_updated':
        this.room.settings = data.settings;
        this.updateSettingsUI();
        break;

      case 'round_start':
        this.room.currentRound = data.round;
        this.room.totalRounds = data.totalRounds;
        this.room.currentDrawer = data.drawer;
        this.room.gameStatus = data.gameStatus;
        this.isDrawer = data.drawer === this.clientId;
        this.drawingCanvas.setIsDrawer(this.isDrawer);
        this.drawingCanvas.clear();
        this.updateRoundUI();
        this.showChoosingOverlay(data.choices);
        this.addSystemMessage(`第 ${data.round} 轮开始！${data.drawerName} 是画家`);
        break;

      case 'word_choices':
        this.showWordChoices(data.choices);
        break;

      case 'word_chosen':
        this.room.gameStatus = data.gameStatus;
        this.room.wordLength = data.wordLength;
        this.room.hint = data.hint;
        this.hideChoosingOverlay();
        this.updateWordDisplay();
        this.updateGameStatus();
        break;

      case 'drawer_word':
        this.room.currentWord = data.word;
        this.showCurrentWord(data.word);
        break;

      case 'draw':
        if (data.data.type === 'draw_segment') {
          this.drawingCanvas.drawSegment(data.data);
        } else if (data.data.type === 'stroke_complete') {
          this.drawingCanvas.drawStroke(data.data.stroke);
        }
        break;

      case 'undo':
        this.drawingCanvas.undo();
        break;

      case 'clear_canvas':
        this.drawingCanvas.clear();
        break;

      case 'timer_update':
        this.room.timeLeft = data.timeLeft;
        this.updateTimer();
        break;

      case 'chat_message':
        this.addChatMessage(data);
        break;

      case 'correct_guess':
        this.addCorrectGuessMessage(data);
        this.updatePlayerScore(data.playerId, data.score, data.streak);
        break;

      case 'round_end':
        this.room.gameStatus = 'round_end';
        this.room.currentWord = data.word;
        this.showRoundEnd(data.word, data.allGuessed, data.scores);
        break;

      case 'game_end':
        this.room.gameStatus = 'ended';
        this.showGameEnd(data.winner, data.rankings);
        break;

      case 'error':
        alert(data.message);
        break;
    }
  }

  bindEvents() {
    document.getElementById('create-room-btn').addEventListener('click', () => {
      this.showCreateRoomModal();
    });

    document.getElementById('refresh-rooms-btn').addEventListener('click', () => {
      this.sendMessage('get_rooms');
    });

    document.getElementById('join-room-btn').addEventListener('click', () => {
      this.joinRoomById();
    });

    document.getElementById('room-id-input').addEventListener('keypress', (e) => {
      if (e.key === 'Enter') {
        this.joinRoomById();
      }
    });

    document.getElementById('player-name').addEventListener('change', (e) => {
      this.savePlayerName(e.target.value.trim());
      this.sendMessage('set_name', { name: e.target.value.trim() });
    });

    document.getElementById('cancel-create-room').addEventListener('click', () => {
      this.hideCreateRoomModal();
    });

    document.getElementById('confirm-create-room').addEventListener('click', () => {
      this.createRoom();
    });

    document.getElementById('leave-room-btn').addEventListener('click', () => {
      if (confirm('确定要离开房间吗？')) {
        this.sendMessage('leave_room');
      }
    });

    document.getElementById('start-game-btn').addEventListener('click', () => {
      this.sendMessage('start_game');
    });

    document.getElementById('undo-btn').addEventListener('click', () => {
      if (this.isDrawer) {
        this.sendMessage('undo');
        this.drawingCanvas.undo();
      }
    });

    document.getElementById('clear-btn').addEventListener('click', () => {
      if (this.isDrawer && confirm('确定要清空画布吗？')) {
        this.sendMessage('clear_canvas');
        this.drawingCanvas.clear();
      }
    });

    document.getElementById('send-chat-btn').addEventListener('click', () => {
      this.sendChatMessage();
    });

    document.getElementById('chat-input').addEventListener('keypress', (e) => {
      if (e.key === 'Enter') {
        this.sendChatMessage();
      }
    });

    document.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const tool = e.currentTarget.dataset.tool;
        this.setTool(tool);
      });
    });

    document.getElementById('brush-size').addEventListener('input', (e) => {
      const size = e.target.value;
      document.getElementById('brush-size-value').textContent = size;
      this.drawingCanvas.setBrushSize(size);
    });

    document.querySelectorAll('.color-option').forEach(option => {
      option.addEventListener('click', (e) => {
        const color = e.target.dataset.color;
        this.setColor(color);
      });
    });

    document.getElementById('custom-color').addEventListener('input', (e) => {
      this.setColor(e.target.value);
    });

    document.getElementById('settings-difficulty').addEventListener('change', () => {
      this.updateSettings();
    });

    document.getElementById('settings-rounds').addEventListener('change', () => {
      this.updateSettings();
    });

    document.getElementById('settings-audience').addEventListener('change', () => {
      this.updateSettings();
    });

    document.getElementById('back-to-lobby-btn').addEventListener('click', () => {
      document.getElementById('game-end-modal').style.display = 'none';
      this.sendMessage('leave_room');
    });

    this.drawingCanvas.setOnDrawCallback((data) => {
      this.sendMessage('draw', { data });
    });
  }

  setTool(tool) {
    document.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
      btn.classList.remove('active');
    });
    document.querySelector(`[data-tool="${tool}"]`).classList.add('active');
    this.drawingCanvas.setTool(tool);
  }

  setColor(color) {
    document.querySelectorAll('.color-option').forEach(option => {
      option.classList.remove('active');
      if (option.dataset.color === color) {
        option.classList.add('active');
      }
    });
    document.getElementById('custom-color').value = color;
    this.drawingCanvas.setColor(color);
  }

  showLobbyScreen() {
    document.getElementById('lobby-screen').classList.add('active');
    document.getElementById('game-screen').classList.remove('active');
  }

  showGameScreen() {
    document.getElementById('lobby-screen').classList.remove('active');
    document.getElementById('game-screen').classList.add('active');
  }

  showCreateRoomModal() {
    const name = document.getElementById('player-name').value.trim();
    if (!name) {
      alert('请先输入你的昵称');
      return;
    }
    this.savePlayerName(name);
    this.sendMessage('set_name', { name });
    document.getElementById('create-room-modal').style.display = 'flex';
  }

  hideCreateRoomModal() {
    document.getElementById('create-room-modal').style.display = 'none';
  }

  createRoom() {
    const settings = {
      difficulty: document.getElementById('room-difficulty').value,
      rounds: parseInt(document.getElementById('room-rounds').value),
      allowAudience: document.getElementById('room-audience').checked
    };
    
    this.sendMessage('create_room', { settings });
    this.hideCreateRoomModal();
  }

  joinRoomById() {
    const roomId = document.getElementById('room-id-input').value.trim().toUpperCase();
    const name = document.getElementById('player-name').value.trim();
    
    if (!name) {
      alert('请先输入你的昵称');
      return;
    }
    
    if (!roomId || roomId.length !== 6) {
      alert('请输入正确的6位房间号');
      return;
    }
    
    this.savePlayerName(name);
    this.sendMessage('set_name', { name });
    this.sendMessage('join_room', { roomId });
  }

  joinRoom(roomId) {
    const name = document.getElementById('player-name').value.trim();
    if (!name) {
      alert('请先输入你的昵称');
      return;
    }
    
    this.savePlayerName(name);
    this.sendMessage('set_name', { name });
    this.sendMessage('join_room', { roomId });
  }

  updateRoomsList(rooms) {
    const container = document.getElementById('rooms-list');
    
    if (!rooms || rooms.length === 0) {
      container.innerHTML = '<div class="empty-state">暂无房间，创建一个吧！</div>';
      return;
    }

    let html = '';
    for (const room of rooms) {
      const statusText = {
        'waiting': '等待中',
        'choosing': '选词中',
        'drawing': '游戏中',
        'round_end': '回合结束',
        'ended': '已结束'
      }[room.status] || room.status;

      const difficultyText = {
        'easy': '简单',
        'medium': '中等',
        'hard': '困难'
      }[room.difficulty] || room.difficulty;

      html += `
        <div class="room-item">
          <div class="room-item-info">
            <div class="room-item-id">${room.id}</div>
            <div class="room-item-meta">
              <span>👥 ${room.players}/${room.maxPlayers}</span>
              <span>📊 ${difficultyText}</span>
              <span>⏱️ ${room.rounds}轮</span>
              <span>🎮 ${statusText}</span>
              ${room.allowAudience ? '<span>👁️ 可旁观</span>' : ''}
            </div>
          </div>
          <button class="btn btn-primary btn-small" onclick="game.joinRoom('${room.id}')">加入</button>
        </div>
      `;
    }
    
    container.innerHTML = html;
  }

  updateRoomUI() {
    if (!this.room) return;

    document.getElementById('current-room-id').textContent = this.room.id;
    document.getElementById('current-round').textContent = this.room.currentRound || 0;
    document.getElementById('total-rounds').textContent = this.room.totalRounds || this.room.settings?.rounds || 0;

    this.isHost = this.room.isHost;
    this.isDrawer = this.room.isDrawer;
    this.isAudience = this.room.isAudience;

    this.drawingCanvas.setIsDrawer(this.isDrawer);

    this.updatePlayersList();
    this.updateTimer();
    this.updateGameStatus();
    this.updateWordDisplay();
    this.updateStartButton();
    this.updateSettingsPanel();

    if (this.room.drawings && this.room.drawings.length > 0) {
      this.drawingCanvas.loadDrawings(this.room.drawings);
    }

    if (this.room.allowAudience || this.room.settings?.allowAudience) {
      document.getElementById('audience-section').style.display = 'block';
      this.updateAudienceList();
    } else {
      document.getElementById('audience-section').style.display = 'none';
    }

    if (this.isAudience) {
      document.getElementById('chat-input').placeholder = '观众模式：无法猜词';
      document.getElementById('chat-input').disabled = true;
      document.getElementById('send-chat-btn').disabled = true;
    } else {
      document.getElementById('chat-input').placeholder = '输入你猜的答案...';
      document.getElementById('chat-input').disabled = false;
      document.getElementById('send-chat-btn').disabled = false;
    }
  }

  updatePlayersList() {
    const container = document.getElementById('players-list');
    if (!this.room?.players) return;

    let html = '';
    for (const player of this.room.players) {
      const drawerClass = player.isDrawer ? 'drawer' : '';
      const hostClass = player.isHost ? 'host' : '';
      const correctClass = this.room.correctGuessers?.includes(player.id) ? 'correct' : '';
      
      html += `
        <div class="player-item ${drawerClass} ${hostClass} ${correctClass}">
          <span class="player-name">${player.name}</span>
          <div style="text-align: right;">
            <div class="player-score">${player.score || 0}</div>
            ${player.streak > 1 ? `<div class="player-streak">🔥 ${player.streak}连</div>` : ''}
          </div>
        </div>
      `;
    }
    
    container.innerHTML = html;
  }

  updateAudienceList() {
    const container = document.getElementById('audience-list');
    const countEl = document.getElementById('audience-count');
    
    if (!this.room?.audience) {
      container.innerHTML = '';
      countEl.textContent = '0';
      return;
    }

    countEl.textContent = this.room.audience.length;
    
    let html = '';
    for (const a of this.room.audience) {
      html += `<span class="audience-item">${a.name}</span>`;
    }
    
    container.innerHTML = html;
  }

  updateTimer() {
    const timerEl = document.getElementById('timer-display');
    if (!this.room?.timeLeft && this.room.timeLeft !== 0) {
      timerEl.textContent = '90';
      return;
    }

    timerEl.textContent = this.room.timeLeft;

    const timerContainer = document.querySelector('.timer');
    timerContainer.classList.remove('warning', 'danger');
    
    if (this.room.timeLeft <= 10) {
      timerContainer.classList.add('danger');
    } else if (this.room.timeLeft <= 30) {
      timerContainer.classList.add('warning');
    }
  }

  updateGameStatus() {
    const statusEl = document.getElementById('game-status-text');
    if (!this.room?.gameStatus) {
      statusEl.textContent = '等待开始';
      return;
    }

    const statusTexts = {
      'waiting': '等待开始',
      'choosing': '画家选词中...',
      'drawing': '游戏进行中',
      'round_end': '回合结束',
      'ended': '游戏结束'
    };

    statusEl.textContent = statusTexts[this.room.gameStatus] || this.room.gameStatus;
  }

  updateWordDisplay() {
    const hintEl = document.getElementById('word-hint');
    const wordEl = document.getElementById('current-word-display');

    if (this.room.gameStatus === 'waiting') {
      hintEl.textContent = '等待游戏开始...';
      hintEl.style.display = 'inline';
      wordEl.style.display = 'none';
    } else if (this.isDrawer && this.room.currentWord) {
      hintEl.style.display = 'none';
      wordEl.style.display = 'inline';
      wordEl.textContent = this.room.currentWord;
    } else if (this.room.hint) {
      hintEl.textContent = this.room.hint;
      hintEl.style.display = 'inline';
      wordEl.style.display = 'none';
    } else if (this.room.wordLength) {
      hintEl.textContent = '_'.repeat(this.room.wordLength);
      hintEl.style.display = 'inline';
      wordEl.style.display = 'none';
    }
  }

  showCurrentWord(word) {
    const wordEl = document.getElementById('current-word-display');
    wordEl.textContent = word;
    wordEl.style.display = 'inline';
    document.getElementById('word-hint').style.display = 'none';
  }

  updateStartButton() {
    const btn = document.getElementById('start-game-btn');
    if (this.isHost && this.room.gameStatus === 'waiting' && this.room.players?.length >= 2) {
      btn.style.display = 'block';
    } else {
      btn.style.display = 'none';
    }
  }

  updateSettingsPanel() {
    const panel = document.getElementById('settings-panel');
    if (this.isHost && this.room.gameStatus === 'waiting') {
      panel.style.display = 'block';
      
      document.getElementById('settings-difficulty').value = this.room.settings?.difficulty || 'medium';
      document.getElementById('settings-rounds').value = this.room.settings?.rounds || 3;
      document.getElementById('settings-audience').checked = this.room.settings?.allowAudience !== false;
    } else {
      panel.style.display = 'none';
    }
  }

  updateSettings() {
    const settings = {
      difficulty: document.getElementById('settings-difficulty').value,
      rounds: parseInt(document.getElementById('settings-rounds').value),
      allowAudience: document.getElementById('settings-audience').checked
    };
    
    this.sendMessage('update_settings', { settings });
  }

  updateSettingsUI() {
    if (this.room.settings) {
      document.getElementById('settings-difficulty').value = this.room.settings.difficulty;
      document.getElementById('settings-rounds').value = this.room.settings.rounds;
      document.getElementById('settings-audience').checked = this.room.settings.allowAudience;
    }
  }

  updateRoundUI() {
    document.getElementById('current-round').textContent = this.room.currentRound;
    document.getElementById('total-rounds').textContent = this.room.totalRounds;
    this.updatePlayersList();
    this.updateGameStatus();
  }

  showChoosingOverlay(choices) {
    if (this.isDrawer) {
      document.getElementById('choosing-overlay').style.display = 'flex';
      this.showWordChoices(choices);
    }
  }

  hideChoosingOverlay() {
    document.getElementById('choosing-overlay').style.display = 'none';
  }

  showWordChoices(choices) {
    const container = document.getElementById('word-choices');
    let html = '';
    
    for (const word of choices) {
      html += `<button class="word-choice-btn" onclick="game.chooseWord('${word}')">${word}</button>`;
    }
    
    container.innerHTML = html;
  }

  chooseWord(word) {
    this.sendMessage('choose_word', { word });
    this.hideChoosingOverlay();
  }

  showRoundEnd(word, allGuessed, scores) {
    const overlay = document.getElementById('round-end-overlay');
    document.getElementById('round-end-word').textContent = word;
    document.getElementById('round-end-message').textContent = allGuessed 
      ? '所有人都猜对了！' 
      : '时间到，没有人猜出答案。';
    overlay.style.display = 'flex';

    this.room.players = scores;
    this.updatePlayersList();
    this.updateGameStatus();
    this.showCurrentWord(word);

    setTimeout(() => {
      overlay.style.display = 'none';
    }, 5000);
  }

  showGameEnd(winner, rankings) {
    document.getElementById('game-end-modal').style.display = 'flex';
    document.getElementById('winner-name').textContent = winner.name;
    document.getElementById('winner-score').textContent = winner.score;

    let rankingsHtml = '';
    for (let i = 0; i < rankings.length; i++) {
      const rank = i + 1;
      rankingsHtml += `
        <div class="ranking-item rank-${rank}">
          <span class="ranking-rank">#${rank}</span>
          <span class="ranking-name">${rankings[i].name}</span>
          <span class="ranking-score">${rankings[i].score}分</span>
        </div>
      `;
    }
    
    document.getElementById('rankings').innerHTML = rankingsHtml;
  }

  sendChatMessage() {
    const input = document.getElementById('chat-input');
    const message = input.value.trim();
    
    if (!message) return;

    if (this.isAudience) {
      return;
    }

    if (!this.isDrawer && this.room?.gameStatus === 'drawing') {
      if (this.containsTextDrawing(message)) {
        this.addSystemMessage('请勿在聊天中写字提示！');
        input.value = '';
        return;
      }
      this.sendMessage('guess', { guess: message });
    } else {
      this.sendMessage('chat', { message });
    }

    input.value = '';
  }

  containsTextDrawing(message) {
    if (message.length <= 1) return false;
    
    const cheatingPatterns = [
      '画的是', '画了个', '画的什么', '这画的', '答案是', '是不是',
      '应该是', '就是', '肯定是', '一定是', '没错是', '是这个',
      '是那个', '写的', '写了', '看这个', '看那', '这个字',
      '那个字', '第一笔', '第二笔', '左边是', '右边是',
      '上面是', '下面是', '里面是', '外面是', '提示一下',
      '告诉你们', '注意看', '看清楚', '这是什么', '那是什么'
    ];
    
    for (const pattern of cheatingPatterns) {
      if (message.includes(pattern)) {
        return true;
      }
    }
    
    return false;
  }

  addChatMessage(data) {
    const container = document.getElementById('chat-messages');
    const div = document.createElement('div');
    div.className = `chat-message ${data.isSystem ? 'system' : ''} ${data.isAudience ? 'audience' : ''}`;
    
    if (data.isSystem) {
      div.textContent = data.message;
    } else {
      const nameSpan = document.createElement('span');
      nameSpan.className = 'player-name';
      nameSpan.textContent = data.playerName + ':';
      div.appendChild(nameSpan);
      div.appendChild(document.createTextNode(data.message));
    }
    
    container.appendChild(div);
    container.scrollTop = container.scrollHeight;
  }

  addSystemMessage(message) {
    this.addChatMessage({
      isSystem: true,
      message: message
    });
  }

  addCorrectGuessMessage(data) {
    const container = document.getElementById('chat-messages');
    const div = document.createElement('div');
    div.className = 'chat-message correct';
    div.textContent = `🎉 ${data.playerName} 猜对了！+${data.score}分 ${data.streak > 1 ? `(${data.streak}连对)` : ''}`;
    container.appendChild(div);
    container.scrollTop = container.scrollHeight;
  }

  updatePlayerScore(playerId, score, streak) {
    if (!this.room?.players) return;
    
    const player = this.room.players.find(p => p.id === playerId);
    if (player) {
      player.score = (player.score || 0) + score;
      player.streak = streak;
      this.updatePlayersList();
    }
  }
}

let game;
document.addEventListener('DOMContentLoaded', () => {
  game = new DoodleGuessGame();
});

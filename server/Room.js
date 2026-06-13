const { getRandomWords } = require('./wordBank');

const ROUND_TIME = 90;
const MAX_PLAYERS = 8;

class Room {
  constructor(id, hostId, settings) {
    this.id = id;
    this.hostId = hostId;
    this.settings = {
      difficulty: settings.difficulty || 'medium',
      rounds: settings.rounds || 3,
      allowAudience: settings.allowAudience !== false
    };
    this.players = new Map();
    this.audience = new Map();
    this.drawings = [];
    this.currentDrawer = null;
    this.currentWord = null;
    this.currentChoices = [];
    this.timeLeft = ROUND_TIME;
    this.currentRound = 0;
    this.gameStatus = 'waiting';
    this.timer = null;
    this.drawerIndex = 0;
    this.correctGuessers = new Set();
    this.roundScores = new Map();
  }

  addPlayer(playerId, playerName, ws) {
    if (this.players.size >= MAX_PLAYERS && !this.isAudienceAllowed()) {
      return { success: false, message: '房间已满' };
    }
    if (this.players.size >= MAX_PLAYERS) {
      return this.addAudience(playerId, playerName, ws);
    }
    this.players.set(playerId, {
      id: playerId,
      name: playerName,
      score: 0,
      streak: 0,
      ws: ws,
      isHost: playerId === this.hostId
    });
    return { success: true, role: 'player' };
  }

  addAudience(audienceId, audienceName, ws) {
    if (!this.isAudienceAllowed()) {
      return { success: false, message: '房间不允许观众' };
    }
    this.audience.set(audienceId, {
      id: audienceId,
      name: audienceName,
      ws: ws
    });
    return { success: true, role: 'audience' };
  }

  removePlayer(playerId) {
    this.players.delete(playerId);
    this.audience.delete(playerId);
    if (this.hostId === playerId && this.players.size > 0) {
      this.hostId = this.players.keys().next().value;
      this.players.get(this.hostId).isHost = true;
    }
  }

  isAudienceAllowed() {
    return this.settings.allowAudience;
  }

  getPlayersList() {
    const players = [];
    this.players.forEach((player, id) => {
      players.push({
        id: player.id,
        name: player.name,
        score: player.score,
        streak: player.streak,
        isHost: player.isHost,
        isDrawer: id === this.currentDrawer
      });
    });
    return players;
  }

  getAudienceList() {
    const audience = [];
    this.audience.forEach((a, id) => {
      audience.push({ id: a.id, name: a.name });
    });
    return audience;
  }

  startGame() {
    if (this.players.size < 2) {
      return { success: false, message: '至少需要2名玩家才能开始游戏' };
    }
    this.gameStatus = 'playing';
    this.currentRound = 1;
    this.drawerIndex = 0;
    this.resetScores();
    this.startRound();
    return { success: true };
  }

  resetScores() {
    this.players.forEach(player => {
      player.score = 0;
      player.streak = 0;
    });
  }

  startRound() {
    const playerIds = Array.from(this.players.keys());
    if (playerIds.length === 0) return;

    this.drawerIndex = this.drawerIndex % playerIds.length;
    this.currentDrawer = playerIds[this.drawerIndex];
    this.correctGuessers.clear();
    this.roundScores.clear();
    this.drawings = [];
    this.timeLeft = ROUND_TIME;
    this.gameStatus = 'choosing';
    this.currentChoices = getRandomWords(this.settings.difficulty, 3);
    this.currentWord = null;

    const drawer = this.players.get(this.currentDrawer);
    if (drawer) {
      drawer.streak = 0;
    }

    this.broadcast({
      type: 'round_start',
      round: this.currentRound,
      totalRounds: this.settings.rounds,
      drawer: this.currentDrawer,
      drawerName: this.players.get(this.currentDrawer)?.name,
      choices: this.currentChoices,
      gameStatus: this.gameStatus
    });

    this.sendToDrawer({
      type: 'word_choices',
      choices: this.currentChoices
    });
  }

  chooseWord(word) {
    if (this.gameStatus !== 'choosing') return false;
    if (!this.currentChoices.includes(word)) return false;

    this.currentWord = word;
    this.gameStatus = 'drawing';
    this.startTimer();

    this.broadcast({
      type: 'word_chosen',
      gameStatus: this.gameStatus,
      wordLength: word.length,
      hint: this.getHint()
    });

    this.sendToDrawer({
      type: 'drawer_word',
      word: word
    });

    return true;
  }

  getHint() {
    if (!this.currentWord) return '';
    const word = this.currentWord;
    const hintChars = Math.max(1, Math.floor(word.length / 3));
    let hint = '';
    const revealPositions = new Set();
    while (revealPositions.size < hintChars) {
      revealPositions.add(Math.floor(Math.random() * word.length));
    }
    for (let i = 0; i < word.length; i++) {
      hint += revealPositions.has(i) ? word[i] : '_';
    }
    return hint;
  }

  startTimer() {
    this.clearTimer();
    this.timer = setInterval(() => {
      this.timeLeft--;
      this.broadcast({
        type: 'timer_update',
        timeLeft: this.timeLeft
      });

      if (this.timeLeft <= 0) {
        this.endRound(false);
      }
    }, 1000);
  }

  clearTimer() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  addDrawing(drawingData) {
    if (this.gameStatus !== 'drawing') return false;
    this.drawings.push(drawingData);
    this.broadcastToGuessers({
      type: 'draw',
      data: drawingData
    });
    return true;
  }

  undoDrawing() {
    if (this.gameStatus !== 'drawing') return null;
    if (this.drawings.length === 0) return null;
    const undone = this.drawings.pop();
    this.broadcastToGuessers({
      type: 'undo'
    });
    return undone;
  }

  clearCanvas() {
    if (this.gameStatus !== 'drawing') return false;
    this.drawings = [];
    this.broadcastToGuessers({
      type: 'clear_canvas'
    });
    return true;
  }

  guessWord(playerId, guess) {
    if (this.gameStatus !== 'drawing') return null;
    if (playerId === this.currentDrawer) return null;
    if (this.correctGuessers.has(playerId)) return null;

    const player = this.players.get(playerId);
    if (!player) return null;

    const normalizedGuess = guess.trim().toLowerCase();
    const normalizedWord = this.currentWord.toLowerCase();

    if (this.isCheatingMessage(normalizedGuess, normalizedWord)) {
      this.sendToPlayer(playerId, {
        type: 'chat_message',
        playerId: 'system',
        playerName: '系统',
        message: '请勿发送作弊消息！',
        isSystem: true
      });
      return { correct: false, blocked: true };
    }

    if (normalizedGuess === normalizedWord) {
      this.correctGuessers.add(playerId);
      
      const baseScore = 100;
      const timeBonus = Math.floor(this.timeLeft * 1.5);
      player.streak += 1;
      const streakBonus = (player.streak - 1) * 20;
      const totalScore = baseScore + timeBonus + streakBonus;
      player.score += totalScore;

      const drawer = this.players.get(this.currentDrawer);
      if (drawer) {
        const drawerScore = 50 + streakBonus;
        drawer.score += drawerScore;
      }

      this.broadcast({
        type: 'correct_guess',
        playerId: playerId,
        playerName: player.name,
        score: totalScore,
        streak: player.streak
      });

      if (this.correctGuessers.size >= this.players.size - 1) {
        this.endRound(true);
      }

      return { correct: true, score: totalScore, streak: player.streak };
    }

    this.broadcast({
      type: 'chat_message',
      playerId: playerId,
      playerName: player.name,
      message: guess,
      isSystem: false
    });

    return { correct: false };
  }

  isCheatingMessage(message, word) {
    if (message.length <= 1) return false;

    const cheatingPatterns = [
      /画的是/, /画了个/, /画的什么/, /这画的/, /答案是/, /是不是/,
      /应该是/, /就是/, /肯定是/, /一定是/, /没错是/, /是这个/,
      /是那个/, /写的/, /写了/, /看这个/, /看那/, /这个字/,
      /那个字/, /第一笔/, /第二笔/, /左边是/, /右边是/,
      /上面是/, /下面是/, /里面是/, /外面是/
    ];

    for (const pattern of cheatingPatterns) {
      if (pattern.test(message)) {
        return true;
      }
    }

    if (word.length >= 2) {
      for (let i = 0; i <= message.length - 2; i++) {
        const sub = message.substring(i, i + 2);
        if (word.includes(sub) && message !== word) {
          let hintCount = 0;
          for (let j = 0; j < word.length - 1; j++) {
            if (message.includes(word.substring(j, j + 2))) {
              hintCount++;
            }
          }
          if (hintCount >= Math.floor(word.length / 2)) {
            return true;
          }
        }
      }
    }

    return false;
  }

  endRound(allGuessed) {
    this.clearTimer();
    this.gameStatus = 'round_end';

    this.broadcast({
      type: 'round_end',
      word: this.currentWord,
      allGuessed: allGuessed,
      scores: this.getPlayersList()
    });

    setTimeout(() => {
      this.nextTurn();
    }, 5000);
  }

  nextTurn() {
    this.drawerIndex++;
    const playerIds = Array.from(this.players.keys());

    if (this.drawerIndex >= playerIds.length) {
      this.drawerIndex = 0;
      this.currentRound++;
      
      if (this.currentRound > this.settings.rounds) {
        this.endGame();
        return;
      }
    }

    this.startRound();
  }

  endGame() {
    this.gameStatus = 'ended';
    this.clearTimer();
    
    const sortedPlayers = this.getPlayersList().sort((a, b) => b.score - a.score);
    
    this.broadcast({
      type: 'game_end',
      winner: sortedPlayers[0],
      rankings: sortedPlayers
    });
  }

  sendChatMessage(playerId, message) {
    const player = this.players.get(playerId) || this.audience.get(playerId);
    if (!player) return false;

    this.broadcast({
      type: 'chat_message',
      playerId: playerId,
      playerName: player.name,
      message: message,
      isAudience: this.audience.has(playerId),
      isSystem: false
    });

    return true;
  }

  broadcast(message) {
    const data = JSON.stringify(message);
    this.players.forEach(player => {
      if (player.ws.readyState === 1) {
        player.ws.send(data);
      }
    });
    this.audience.forEach(a => {
      if (a.ws.readyState === 1) {
        a.ws.send(data);
      }
    });
  }

  broadcastToGuessers(message) {
    const data = JSON.stringify(message);
    this.players.forEach((player, id) => {
      if (id !== this.currentDrawer && player.ws.readyState === 1) {
        player.ws.send(data);
      }
    });
    this.audience.forEach(a => {
      if (a.ws.readyState === 1) {
        a.ws.send(data);
      }
    });
  }

  sendToDrawer(message) {
    if (!this.currentDrawer) return;
    const drawer = this.players.get(this.currentDrawer);
    if (drawer && drawer.ws.readyState === 1) {
      drawer.ws.send(JSON.stringify(message));
    }
  }

  sendToPlayer(playerId, message) {
    const player = this.players.get(playerId) || this.audience.get(playerId);
    if (player && player.ws.readyState === 1) {
      player.ws.send(JSON.stringify(message));
    }
  }

  isPlayer(playerId) {
    return this.players.has(playerId);
  }

  isAudience(playerId) {
    return this.audience.has(playerId);
  }

  getState(playerId) {
    const isDrawer = playerId === this.currentDrawer;
    return {
      roomId: this.id,
      gameStatus: this.gameStatus,
      currentRound: this.currentRound,
      totalRounds: this.settings.rounds,
      timeLeft: this.timeLeft,
      currentDrawer: this.currentDrawer,
      drawerName: this.players.get(this.currentDrawer)?.name,
      currentWord: isDrawer ? this.currentWord : null,
      wordLength: this.currentWord?.length || 0,
      hint: this.currentWord ? this.getHint() : '',
      players: this.getPlayersList(),
      audience: this.getAudienceList(),
      settings: this.settings,
      isPlayer: this.isPlayer(playerId),
      isAudience: this.isAudience(playerId),
      isHost: this.players.get(playerId)?.isHost || false,
      isDrawer: isDrawer,
      drawings: this.drawings
    };
  }
}

module.exports = Room;

const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const Room = require('./Room');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const rooms = new Map();
const clients = new Map();

app.use(express.static(path.join(__dirname, '../public')));

function generateRoomId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let id = '';
  for (let i = 0; i < 6; i++) {
    id += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return id;
}

function createRoom(hostId, settings) {
  let roomId;
  do {
    roomId = generateRoomId();
  } while (rooms.has(roomId));

  const room = new Room(roomId, hostId, settings);
  rooms.set(roomId, room);
  return room;
}

function getRoomsList() {
  const roomList = [];
  rooms.forEach((room, id) => {
    roomList.push({
      id: room.id,
      players: room.getPlayersList().length,
      maxPlayers: 8,
      audience: room.getAudienceList().length,
      status: room.gameStatus,
      difficulty: room.settings.difficulty,
      rounds: room.settings.rounds,
      allowAudience: room.settings.allowAudience
    });
  });
  return roomList;
}

function broadcastRoomsList() {
  const roomList = getRoomsList();
  const data = JSON.stringify({ type: 'rooms_list', rooms: roomList });
  
  clients.forEach((client, id) => {
    if (client.ws.readyState === 1 && !client.roomId) {
      client.ws.send(data);
    }
  });
}

wss.on('connection', (ws) => {
  const clientId = Math.random().toString(36).substring(2, 10);
  clients.set(clientId, {
    id: clientId,
    ws: ws,
    roomId: null,
    name: null
  });

  ws.send(JSON.stringify({
    type: 'connected',
    clientId: clientId,
    rooms: getRoomsList()
  }));

  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);
      handleMessage(clientId, data);
    } catch (error) {
      console.error('Error parsing message:', error);
    }
  });

  ws.on('close', () => {
    const client = clients.get(clientId);
    if (client && client.roomId) {
      const room = rooms.get(client.roomId);
      if (room) {
        room.removePlayer(clientId);
        
        if (room.getPlayersList().length === 0 && room.getAudienceList().length === 0) {
          rooms.delete(client.roomId);
        } else {
          room.broadcast({
            type: 'player_left',
            playerId: clientId,
            playerName: client.name,
            players: room.getPlayersList()
          });
        }
      }
    }
    clients.delete(clientId);
    broadcastRoomsList();
  });
});

function handleMessage(clientId, data) {
  const client = clients.get(clientId);
  if (!client) return;

  switch (data.type) {
    case 'set_name':
      client.name = data.name;
      break;

    case 'get_rooms':
      ws.send(JSON.stringify({
        type: 'rooms_list',
        rooms: getRoomsList()
      }));
      break;

    case 'create_room':
      handleCreateRoom(clientId, data);
      break;

    case 'join_room':
      handleJoinRoom(clientId, data);
      break;

    case 'leave_room':
      handleLeaveRoom(clientId);
      break;

    case 'start_game':
      handleStartGame(clientId);
      break;

    case 'choose_word':
      handleChooseWord(clientId, data.word);
      break;

    case 'draw':
      handleDraw(clientId, data.data);
      break;

    case 'undo':
      handleUndo(clientId);
      break;

    case 'clear_canvas':
      handleClearCanvas(clientId);
      break;

    case 'guess':
      handleGuess(clientId, data.guess);
      break;

    case 'chat':
      handleChat(clientId, data.message);
      break;

    case 'update_settings':
      handleUpdateSettings(clientId, data.settings);
      break;

    case 'request_state':
      handleRequestState(clientId);
      break;
  }
}

function handleCreateRoom(clientId, data) {
  const client = clients.get(clientId);
  if (!client || client.roomId) return;

  const room = createRoom(clientId, data.settings || {});
  const result = room.addPlayer(clientId, client.name || '玩家', client.ws);

  if (result.success) {
    client.roomId = room.id;
    client.role = result.role;
    
    client.ws.send(JSON.stringify({
      type: 'room_joined',
      room: room.getState(clientId),
      role: result.role
    }));

    broadcastRoomsList();
  }
}

function handleJoinRoom(clientId, data) {
  const client = clients.get(clientId);
  if (!client || client.roomId) return;

  const room = rooms.get(data.roomId);
  if (!room) {
    client.ws.send(JSON.stringify({
      type: 'error',
      message: '房间不存在'
    }));
    return;
  }

  const result = room.addPlayer(clientId, client.name || '玩家', client.ws);

  if (result.success) {
    client.roomId = room.id;
    client.role = result.role;

    client.ws.send(JSON.stringify({
      type: 'room_joined',
      room: room.getState(clientId),
      role: result.role
    }));

    room.broadcast({
      type: 'player_joined',
      playerId: clientId,
      playerName: client.name,
      players: room.getPlayersList(),
      audience: room.getAudienceList(),
      role: result.role
    });

    broadcastRoomsList();
  } else {
    client.ws.send(JSON.stringify({
      type: 'error',
      message: result.message
    }));
  }
}

function handleLeaveRoom(clientId) {
  const client = clients.get(clientId);
  if (!client || !client.roomId) return;

  const room = rooms.get(client.roomId);
  if (room) {
    room.removePlayer(clientId);
    
    if (room.getPlayersList().length === 0 && room.getAudienceList().length === 0) {
      rooms.delete(client.roomId);
    } else {
      room.broadcast({
        type: 'player_left',
        playerId: clientId,
        playerName: client.name,
        players: room.getPlayersList(),
        audience: room.getAudienceList()
      });
    }
  }

  client.roomId = null;
  client.role = null;

  client.ws.send(JSON.stringify({
    type: 'room_left',
    rooms: getRoomsList()
  }));

  broadcastRoomsList();
}

function handleStartGame(clientId) {
  const client = clients.get(clientId);
  if (!client || !client.roomId) return;

  const room = rooms.get(client.roomId);
  if (!room) return;

  const player = room.players.get(clientId);
  if (!player || !player.isHost) {
    client.ws.send(JSON.stringify({
      type: 'error',
      message: '只有房主可以开始游戏'
    }));
    return;
  }

  const result = room.startGame();
  if (!result.success) {
    client.ws.send(JSON.stringify({
      type: 'error',
      message: result.message
    }));
  }
}

function handleChooseWord(clientId, word) {
  const client = clients.get(clientId);
  if (!client || !client.roomId) return;

  const room = rooms.get(client.roomId);
  if (!room || clientId !== room.currentDrawer) return;

  room.chooseWord(word);
}

function handleDraw(clientId, drawingData) {
  const client = clients.get(clientId);
  if (!client || !client.roomId) return;

  const room = rooms.get(client.roomId);
  if (!room || clientId !== room.currentDrawer) return;

  room.addDrawing(drawingData);
}

function handleUndo(clientId) {
  const client = clients.get(clientId);
  if (!client || !client.roomId) return;

  const room = rooms.get(client.roomId);
  if (!room || clientId !== room.currentDrawer) return;

  room.undoDrawing();
}

function handleClearCanvas(clientId) {
  const client = clients.get(clientId);
  if (!client || !client.roomId) return;

  const room = rooms.get(client.roomId);
  if (!room || clientId !== room.currentDrawer) return;

  room.clearCanvas();
}

function handleGuess(clientId, guess) {
  const client = clients.get(clientId);
  if (!client || !client.roomId) return;

  const room = rooms.get(client.roomId);
  if (!room || !room.isPlayer(clientId)) return;

  room.guessWord(clientId, guess);
}

function handleChat(clientId, message) {
  const client = clients.get(clientId);
  if (!client || !client.roomId) return;

  const room = rooms.get(client.roomId);
  if (!room) return;

  if (room.isAudience(clientId) && room.gameStatus === 'drawing') {
    client.ws.send(JSON.stringify({
      type: 'chat_message',
      playerId: 'system',
      playerName: '系统',
      message: '观众不能在游戏中发送消息',
      isSystem: true
    }));
    return;
  }

  room.sendChatMessage(clientId, message);
}

function handleUpdateSettings(clientId, settings) {
  const client = clients.get(clientId);
  if (!client || !client.roomId) return;

  const room = rooms.get(client.roomId);
  if (!room) return;

  const player = room.players.get(clientId);
  if (!player || !player.isHost) return;

  if (room.gameStatus === 'waiting') {
    room.settings = { ...room.settings, ...settings };
    room.broadcast({
      type: 'settings_updated',
      settings: room.settings
    });
    broadcastRoomsList();
  }
}

function handleRequestState(clientId) {
  const client = clients.get(clientId);
  if (!client || !client.roomId) return;

  const room = rooms.get(client.roomId);
  if (!room) return;

  client.ws.send(JSON.stringify({
    type: 'room_state',
    room: room.getState(clientId)
  }));
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Doodle Guess Game server running on port ${PORT}`);
  console.log(`Open http://localhost:${PORT} in your browser`);
});

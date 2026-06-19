const { WebSocketServer, WebSocket } = require('ws');

let webSocketServer;

exports.init = server => {
    webSocketServer = new WebSocketServer({
        server,
        path: '/ws'
    });

    webSocketServer.on('connection', socket => {
        socket.send(JSON.stringify({
            id: `system-${Date.now()}`,
            type: 'system.ready',
            level: 'info',
            title: 'Realtime connected',
            message: 'Live marketplace updates are active.',
            createdAt: new Date().toISOString()
        }));
    });

    return webSocketServer;
};

exports.broadcast = payload => {
    if (!webSocketServer) {
        return;
    }

    const message = JSON.stringify({
        id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
        createdAt: new Date().toISOString(),
        ...payload
    });

    webSocketServer.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            client.send(message);
        }
    });
};
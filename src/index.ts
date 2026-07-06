import http from 'http';
import { createApp, broadcast } from './server';

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
const { app, wss } = createApp();

const server = http.createServer(app);

// Attach WebSocket to HTTP server
(server as any).on('upgrade', (request: http.IncomingMessage, socket: any, head: Buffer) => {
  wss.handleUpgrade(request, socket, head, (ws) => {
    wss.emit('connection', ws, request);
  });
});

// Store wss globally for broadcast
(global as any).__wss = wss;

wss.on('connection', (ws) => {
  console.log('WebSocket client connected');
  ws.on('close', () => console.log('WebSocket client disconnected'));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on http://0.0.0.0:${PORT}`);
});

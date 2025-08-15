/**
 * WebRTC视频通话信令服务器
 * 
 * 功能说明：
 * 1. 作为WebRTC连接的信令服务器，负责在客户端之间转发信令消息
 * 2. 处理的消息类型包括：
 *    - incoming-call: 来电通知（包含offer）
 *    - call-accepted: 接受通话（包含answer）
 *    - call-rejected: 拒绝通话
 *    - call-ended: 挂断通话
 *    - ice-candidate: ICE候选信息
 * 3. 维护客户端连接状态，实现消息的点对点转发
 * 
 * WebRTC信令流程：
 * 1. 双方客户端连接到信令服务器
 * 2. 呼叫方创建offer → 服务器转发 → 被呼叫方收到来电通知
 * 3. 被呼叫方创建answer → 服务器转发 → 呼叫方收到应答
 * 4. 双方交换ICE候选 → 服务器转发 → 建立P2P连接
 * 5. WebRTC连接建立后，音视频数据直接在客户端之间传输，不经过服务器
 */

const WebSocket = require('ws');

// 创建WebSocket服务器，监听8080端口
const wss = new WebSocket.Server({
  port: 8080,
  host: 'localhost'
});

// 使用Set存储所有连接的客户端
// Set的优势：自动去重，O(1)时间复杂度的添加/删除操作
let clients = new Set();

console.log('WebSocket信令服务器启动在端口 8080');

// 监听新的客户端连接
wss.on('connection', (ws, req) => {
  // 为每个客户端生成唯一ID，便于调试和日志追踪
  const clientId = `客户端-${Math.random().toString(36).substr(2, 9)}`;
  console.log(`${clientId} 连接 (${req.socket.remoteAddress})`);
  
  // 将新客户端添加到连接池
  clients.add(ws);
  // 在WebSocket对象上存储客户端ID，便于后续操作
  ws.clientId = clientId;

  // 处理客户端发送的消息
  ws.on('message', (data) => {
    try {
      // 解析JSON格式的信令消息
      const message = JSON.parse(data);
      console.log(`${clientId} 发送消息:`, message.type);

      // 转发消息给除发送者外的所有其他客户端
      // 这实现了信令服务器的核心功能：消息中继
      let sentCount = 0;
      clients.forEach(client => {
        // 检查：1. 不是发送者自己 2. 连接状态正常
        if (client !== ws && client.readyState === WebSocket.OPEN) {
          console.log(`转发消息 ${message.type} 从 ${clientId} 到 ${client.clientId}`);
          // 原样转发消息，保持数据完整性
          client.send(data);
          sentCount++;
        }
      });
      
      console.log(`消息 ${message.type} 已转发给 ${sentCount} 个客户端`);
    } catch (error) {
      console.error(`${clientId} 解析消息错误:`, error);
    }
  });

  // 处理客户端断开连接
  ws.on('close', () => {
    console.log(`${clientId} 断开连接`);
    // 从连接池中移除断开的客户端
    clients.delete(ws);
  });

  // 处理WebSocket连接错误
  ws.on('error', (error) => {
    console.error(`${clientId} WebSocket错误:`, error);
    // 发生错误时也要清理连接
    clients.delete(ws);
  });

  // 向新连接的客户端发送确认消息
  // 这可以让客户端知道已成功连接到信令服务器
  ws.send(JSON.stringify({
    type: 'connected',
    message: '已连接到信令服务器',
    clientId: clientId
  }));
  
  console.log(`当前连接客户端数量: ${clients.size}`);
});

// 处理服务器级别的错误
wss.on('error', (error) => {
  console.error('服务器错误:', error);
});

// 优雅关闭：处理Ctrl+C信号
process.on('SIGINT', () => {
  console.log('\n正在关闭服务器...');
  // 关闭WebSocket服务器，这会自动断开所有客户端连接
  wss.close(() => {
    console.log('服务器已关闭');
    process.exit(0);
  });
});
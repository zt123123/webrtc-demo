# WebRTC视频传输演示

这是一个使用WebRTC技术实现视频传输的最小化演示项目。

## 功能特性

- 基于WebRTC的点对点视频通信
- WebSocket信令服务器
- 本地摄像头采集
- 实时视频传输

## 运行步骤

1. 安装依赖
```bash
npm install
```

2. 启动信令服务器
```bash
npm start
```

3. 打开两个浏览器窗口访问 `index.html`

4. 在两个窗口中都点击"开始本地视频"

5. 在其中一个窗口点击"发起通话"

## 注意事项

- 需要HTTPS环境才能访问摄像头（开发环境可用localhost）
- 需要允许浏览器访问摄像头权限
- 信令服务器运行在localhost:8080

## 文件说明

- `index.html` - 前端客户端页面
- `server.js` - WebSocket信令服务器
- `package.json` - 项目配置文件
/**
 * WebSocket信令管理器模块
 * 负责WebSocket连接的创建、管理和信令消息处理
 */

/**
 * WebSocket信令管理器类
 */
export class WebSocketManager {
  constructor() {
    this.socket = null;
    this.isConnected = false;
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 5;
    this.reconnectInterval = 3000; // 3秒
    this.serverUrl = "ws://localhost:8080";
    
    // 事件回调
    this.onOpen = null;
    this.onClose = null;
    this.onError = null;
    this.onMessage = null;
  }

  /**
   * 设置事件回调
   */
  setCallbacks(callbacks) {
    this.onOpen = callbacks.onOpen;
    this.onClose = callbacks.onClose;
    this.onError = callbacks.onError;
    this.onMessage = callbacks.onMessage;
  }

  /**
   * 连接到WebSocket信令服务器
   */
  connect(url = null) {
    if (url) {
      this.serverUrl = url;
    }

    try {
      console.log("正在连接到信令服务器:", this.serverUrl);
      this.socket = new WebSocket(this.serverUrl);

      // 连接建立成功
      this.socket.onopen = () => {
        console.log("WebSocket连接已建立");
        this.isConnected = true;
        this.reconnectAttempts = 0;
        
        if (this.onOpen) {
          this.onOpen();
        }
      };

      // 接收到服务器消息
      this.socket.onmessage = async (event) => {
        try {
          let data = event.data;

          // WebSocket可能发送Blob格式的数据，需要转换为文本
          if (data instanceof Blob) {
            data = await data.text();
          }

          const message = JSON.parse(data);
          console.log("收到信令消息:", message);
          
          if (this.onMessage) {
            this.onMessage(message);
          }
        } catch (error) {
          console.error("处理信令消息错误:", error);
          console.error("原始数据:", event.data);
        }
      };

      // 连接断开
      this.socket.onclose = (event) => {
        console.log("WebSocket连接已断开", event);
        this.isConnected = false;
        
        if (this.onClose) {
          this.onClose(event);
        }

        // 尝试自动重连
        this.handleReconnect();
      };

      // 连接错误
      this.socket.onerror = (error) => {
        console.error("WebSocket连接错误:", error);
        this.isConnected = false;
        
        if (this.onError) {
          this.onError(error);
        }
      };

    } catch (error) {
      console.error("创建WebSocket连接失败:", error);
      if (this.onError) {
        this.onError(error);
      }
    }
  }

  /**
   * 处理重连逻辑
   */
  handleReconnect() {
    if (this.reconnectAttempts < this.maxReconnectAttempts) {
      this.reconnectAttempts++;
      console.log(`尝试重连 (${this.reconnectAttempts}/${this.maxReconnectAttempts})...`);
      
      setTimeout(() => {
        this.connect();
      }, this.reconnectInterval);
    } else {
      console.error("达到最大重连次数，停止重连");
    }
  }

  /**
   * 发送信令消息
   */
  send(message) {
    if (this.isConnected && this.socket && this.socket.readyState === WebSocket.OPEN) {
      try {
        const messageStr = typeof message === 'string' ? message : JSON.stringify(message);
        this.socket.send(messageStr);
        console.log("发送信令消息:", message);
        return true;
      } catch (error) {
        console.error("发送消息失败:", error);
        return false;
      }
    } else {
      console.warn("WebSocket未连接，无法发送消息:", message);
      return false;
    }
  }

  /**
   * 发送来电通知
   */
  sendIncomingCall(offer) {
    return this.send({
      type: "incoming-call",
      offer: offer,
    });
  }

  /**
   * 发送通话接受
   */
  sendCallAccepted(answer) {
    return this.send({
      type: "call-accepted",
      answer: answer,
    });
  }

  /**
   * 发送通话拒绝
   */
  sendCallRejected() {
    return this.send({
      type: "call-rejected",
    });
  }

  /**
   * 发送通话取消
   */
  sendCallCancelled() {
    return this.send({
      type: "call-cancelled",
    });
  }

  /**
   * 发送通话结束
   */
  sendCallEnded() {
    return this.send({
      type: "call-ended",
    });
  }

  /**
   * 发送ICE候选
   */
  sendIceCandidate(candidate) {
    return this.send({
      type: "ice-candidate",
      candidate: candidate,
    });
  }

  /**
   * 发送offer
   */
  sendOffer(offer) {
    return this.send({
      type: "offer",
      offer: offer,
    });
  }

  /**
   * 发送answer
   */
  sendAnswer(answer) {
    return this.send({
      type: "answer",
      answer: answer,
    });
  }

  /**
   * 检查连接状态
   */
  isReady() {
    return this.isConnected && this.socket && this.socket.readyState === WebSocket.OPEN;
  }

  /**
   * 获取连接状态
   */
  getReadyState() {
    return this.socket ? this.socket.readyState : WebSocket.CLOSED;
  }

  /**
   * 获取连接状态描述
   */
  getReadyStateText() {
    if (!this.socket) return "未创建";
    
    switch (this.socket.readyState) {
      case WebSocket.CONNECTING: return "连接中";
      case WebSocket.OPEN: return "已连接";
      case WebSocket.CLOSING: return "断开中";
      case WebSocket.CLOSED: return "已断开";
      default: return "未知状态";
    }
  }

  /**
   * 手动断开连接
   */
  disconnect() {
    if (this.socket) {
      console.log("手动断开WebSocket连接");
      this.socket.close();
      this.socket = null;
    }
    this.isConnected = false;
    this.reconnectAttempts = this.maxReconnectAttempts; // 阻止自动重连
  }

  /**
   * 清理资源
   */
  cleanup() {
    this.disconnect();
    this.onOpen = null;
    this.onClose = null;
    this.onError = null;
    this.onMessage = null;
    console.log("WebSocket管理器资源已清理");
  }
}
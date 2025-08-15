/**
 * 通话状态管理器模块
 * 负责通话状态管理、超时处理和状态转换
 */

/**
 * 通话状态管理器类
 */
export class CallStateManager {
  constructor() {
    // 通话状态
    this.callState = "idle"; // idle/calling/incoming/connected
    this.pendingOffer = null; // 暂存的offer，在用户点击接听后使用
    this.callTimeout = null; // 通话超时定时器
    this.CALL_TIMEOUT_DURATION = 10000; // 超时时间：10秒
    
    // 依赖的管理器引用
    this.domManager = null;
    this.webSocketManager = null;
    this.webrtcManager = null;
    
    // 状态变化回调
    this.onStateChange = null;
    this.onTimeoutCleanup = null;
  }

  /**
   * 初始化状态管理器
   */
  init(domManager, webSocketManager, webrtcManager) {
    this.domManager = domManager;
    this.webSocketManager = webSocketManager;
    this.webrtcManager = webrtcManager;
    console.log('通话状态管理器初始化完成');
  }

  /**
   * 设置状态变化回调
   */
  setStateChangeCallback(callback) {
    this.onStateChange = callback;
  }

  /**
   * 设置超时清理回调
   */
  setTimeoutCleanupCallback(callback) {
    this.onTimeoutCleanup = callback;
  }

  /**
   * 获取当前通话状态
   */
  getCurrentState() {
    return this.callState;
  }

  /**
   * 检查是否为指定状态
   */
  isState(state) {
    return this.callState === state;
  }

  /**
   * 检查是否为空闲状态
   */
  isIdle() {
    return this.callState === "idle";
  }

  /**
   * 检查是否为呼叫中状态
   */
  isCalling() {
    return this.callState === "calling";
  }

  /**
   * 检查是否为来电中状态
   */
  isIncoming() {
    return this.callState === "incoming";
  }

  /**
   * 检查是否为连接状态
   */
  isConnected() {
    return this.callState === "connected";
  }

  /**
   * 设置通话状态
   */
  setState(newState, data = null) {
    const oldState = this.callState;
    this.callState = newState;
    
    console.log(`状态变化: ${oldState} -> ${newState}`);
    
    // 根据状态更新UI
    this.updateUIForState(newState, data);
    
    // 调用状态变化回调
    if (this.onStateChange) {
      this.onStateChange(newState, oldState, data);
    }
  }

  /**
   * 根据状态更新UI
   */
  updateUIForState(state, data = null) {
    if (!this.domManager) return;

    switch (state) {
      case "idle":
        this.domManager.setIdleState();
        this.domManager.hideIncomingCall();
        break;
      case "calling":
        this.domManager.setCallingState();
        break;
      case "incoming":
        this.domManager.showIncomingCall();
        break;
      case "connected":
        this.domManager.setConnectedState();
        this.domManager.hideIncomingCall();
        break;
    }
  }

  /**
   * 设置为空闲状态
   */
  setIdle() {
    this.setState("idle");
    this.pendingOffer = null;
    this.clearCallTimeout();
  }

  /**
   * 设置为呼叫中状态
   */
  setCalling() {
    this.setState("calling");
    this.startCallTimeout();
  }

  /**
   * 设置为来电中状态
   */
  setIncoming(offer) {
    this.setState("incoming");
    this.pendingOffer = offer;
  }

  /**
   * 设置为连接状态
   */
  setConnected() {
    this.setState("connected");
    this.clearCallTimeout();
  }

  /**
   * 获取暂存的offer
   */
  getPendingOffer() {
    return this.pendingOffer;
  }

  /**
   * 清除暂存的offer
   */
  clearPendingOffer() {
    this.pendingOffer = null;
  }

  /**
   * 启动通话超时定时器
   */
  startCallTimeout() {
    this.clearCallTimeout(); // 先清除已有的定时器
    
    this.callTimeout = setTimeout(() => {
      if (this.callState === "calling") {
        console.log("通话超时，自动取消");
        this.handleCallTimeout();
      }
    }, this.CALL_TIMEOUT_DURATION);

    console.log(`已设置 ${this.CALL_TIMEOUT_DURATION / 1000} 秒超时定时器`);
  }

  /**
   * 清理通话超时定时器
   */
  clearCallTimeout() {
    if (this.callTimeout) {
      clearTimeout(this.callTimeout);
      this.callTimeout = null;
      console.log("已清理超时定时器");
    }
  }

  /**
   * 处理通话超时
   */
  handleCallTimeout() {
    console.log("处理通话超时");

    // 发送取消通话信令（可选，让对方知道呼叫已取消）
    if (this.webSocketManager) {
      this.webSocketManager.sendCallCancelled();
    }

    // 清理WebRTC连接
    if (this.webrtcManager) {
      this.webrtcManager.close();
    }

    // 清理本地媒体流 - 通过回调通知主应用
    // 因为localStream变量在app.js中管理
    if (this.onTimeoutCleanup) {
      this.onTimeoutCleanup();
    }
    
    // 重置状态
    this.setIdle();
    
    // 显示超时消息
    if (this.domManager) {
      this.domManager.showStatus("通话超时，已自动取消");
      this.domManager.clearLocalVideo();
    }
  }

  /**
   * 验证状态转换是否合法
   */
  canTransitionTo(newState) {
    const validTransitions = {
      "idle": ["calling", "incoming"],
      "calling": ["connected", "idle"],
      "incoming": ["connected", "idle"],
      "connected": ["idle"]
    };

    return validTransitions[this.callState]?.includes(newState) || false;
  }

  /**
   * 安全的状态转换
   */
  safeSetState(newState, data = null) {
    if (this.canTransitionTo(newState)) {
      this.setState(newState, data);
      return true;
    } else {
      console.warn(`无效的状态转换: ${this.callState} -> ${newState}`);
      return false;
    }
  }

  /**
   * 重置所有状态
   */
  reset() {
    this.clearCallTimeout();
    this.pendingOffer = null;
    this.callState = "idle";
    
    if (this.domManager) {
      this.domManager.setIdleState();
      this.domManager.hideIncomingCall();
    }
    
    console.log("通话状态管理器已重置");
  }

  /**
   * 获取状态信息（用于调试）
   */
  getStateInfo() {
    return {
      currentState: this.callState,
      hasPendingOffer: !!this.pendingOffer,
      hasTimeout: !!this.callTimeout,
      timeoutDuration: this.CALL_TIMEOUT_DURATION
    };
  }

  /**
   * 清理资源
   */
  cleanup() {
    this.clearCallTimeout();
    this.pendingOffer = null;
    this.callState = "idle";
    this.domManager = null;
    this.webSocketManager = null;
    this.webrtcManager = null;
    this.onStateChange = null;
    console.log("通话状态管理器资源已清理");
  }
}
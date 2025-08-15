/**
 * WebRTC视频通话客户端
 *
 * 整体架构说明：
 * 1. 信令层：通过WebSocket与信令服务器通信，交换offer/answer/ICE候选
 * 2. 媒体层：通过getUserMedia获取本地音视频流
 * 3. 连接层：通过RTCPeerConnection建立P2P连接
 *
 * 通话状态机：
 * - idle: 空闲状态，可以发起通话或接收来电
 * - calling: 呼叫中，等待对方响应
 * - incoming: 来电中，显示接听/拒绝界面
 * - connected: 通话中，音视频数据传输
 *
 * WebRTC连接建立流程：
 * 1. 呼叫方：获取媒体流 → 创建PeerConnection → 创建offer → 发送信令
 * 2. 被呼叫方：收到来电 → 获取媒体流 → 创建PeerConnection → 创建answer → 发送信令
 * 3. 双方：交换ICE候选 → NAT穿透 → 建立P2P连接 → 开始音视频传输
 */

// ==================== 全局变量 ====================
let localStream; // 本地媒体流（摄像头+麦克风）

// 美颜相关变量
let beautyProcessor = null; // 美颜处理器实例（TransformStream方式）
let beautyEnabled = false; // 美颜是否启用
let processedVideoTrack = null; // 处理后的视频轨道

// ==================== 工具函数 ====================
/**
 * 日志输出函数
 * 同时在控制台和页面状态栏显示消息，便于调试和用户了解当前状态
 * @param {string} message - 要显示的消息
 */
function log(message) {
  domManager.showStatus(message);
}

// ==================== 美颜处理函数 ====================
/**
 * 初始化美颜处理器
 */
function initBeautyProcessor() {
  try {
    beautyProcessor = new BeautyProcessor();
    console.log("美颜处理器初始化成功");
    return true;
  } catch (error) {
    console.error("美颜处理器初始化失败:", error);
    return false;
  }
}

/**
 * 切换美颜状态
 */
window.toggleBeauty = async function toggleBeauty() {
  beautyEnabled = !beautyEnabled;

  if (beautyEnabled) {
    // 启用美颜
    if (!beautyProcessor) {
      // 初始化美颜处理器
      if (!initBeautyProcessor()) {
        log("设备不支持TransformStream美颜功能");
        beautyEnabled = false;
        return;
      }
    }

    beautyProcessor.enable();
    domManager.setBeautyToggleState(true);
    domManager.setBeautySettingsState(true);

    // 如果已有本地视频流，创建处理后的轨道
    if (localStream) {
      const originalVideoTrack = localStream.getVideoTracks()[0];
      if (originalVideoTrack) {
        processedVideoTrack =
          beautyProcessor.createProcessedTrack(originalVideoTrack);

        // 创建包含美颜处理后视频轨道的新MediaStream用于本地显示
        const processedStream = new MediaStream();
        processedStream.addTrack(processedVideoTrack);
        // 添加音频轨道（如果有的话）
        const audioTracks = localStream.getAudioTracks();
        audioTracks.forEach((track) => processedStream.addTrack(track));

        // 更新本地video元素显示美颜后的效果
        domManager.setLocalVideoStream(processedStream);

        // 如果在通话中，切换到处理后的视频轨道
        if (webrtcManager.hasPeerConnection()) {
          try {
            await webrtcManager.replaceVideoTrack(processedVideoTrack);
            console.log("已切换到美颜视频流");
          } catch (error) {
            console.error("切换美颜视频流失败:", error);
          }
        }
      }
    }

    console.log("美颜已启用");
  } else {
    // 关闭美颜
    if (beautyProcessor) {
      beautyProcessor.disable();
    }

    domManager.setBeautyToggleState(false);
    domManager.setBeautySettingsState(false);

    // 恢复本地video元素显示原始视频流
    if (localStream) {
      domManager.setLocalVideoStream(localStream);
    }

    // 如果在通话中，切换回原始视频流
    if (webrtcManager.hasPeerConnection() && localStream) {
      const originalVideoTrack = localStream.getVideoTracks()[0];
      if (originalVideoTrack) {
        try {
          await webrtcManager.replaceVideoTrack(originalVideoTrack);
          console.log("已切换回原始视频流");
        } catch (error) {
          console.error("切换原始视频流失败:", error);
        }
      }
    }

    // 停止处理后的视频轨道
    if (processedVideoTrack) {
      processedVideoTrack.stop();
      processedVideoTrack = null;
    }

    console.log("美颜已关闭");
  }
}

/**
 * 更新美颜参数
 */
window.updateBeautyParameters = function updateBeautyParameters() {
  if (!beautyProcessor) return;

  const params = domManager.getBeautyParameters();
  beautyProcessor.updateParameters(params);
  console.log("美颜参数已更新:", params);
}

/**
 * 重置美颜参数
 */
window.resetBeautyParameters = function resetBeautyParameters() {
  domManager.resetBeautyParameters();
  // 应用参数
  updateBeautyParameters();
}

// ==================== 信令通信函数 ====================
/**
 * 连接到WebSocket信令服务器
 * 建立与信令服务器的连接，用于交换WebRTC信令消息
 */
function connectToSignalingServer() {
  // 设置WebSocket管理器回调
  webSocketManager.setCallbacks({
    onOpen: () => {
      log("已连接到信令服务器");
    },
    onClose: (event) => {
      log("与信令服务器断开连接");
    },
    onError: (error) => {
      console.error("WebSocket错误:", error);
      log("信令服务器连接错误");
    },
    onMessage: async (message) => {
      await handleSignalingMessage(message);
    }
  });
  
  // 初始化WebRTC管理器
  webrtcManager.init(webSocketManager, domManager.remoteVideo);
  
  // 设置WebRTC管理器回调
  webrtcManager.setCallbacks({
    onRemoteTrack: (event) => {
      log("接收到远程视频流");
    },
    onConnectionStateChange: (state) => {
      log("连接状态: " + state);
      if (state === "failed") {
        log("连接失败，请重试");
      } else if (state === "connected") {
        log("视频通话已连接");
      }
    },
    onIceCandidate: (candidate) => {
      // 通过WebSocket管理器发送ICE候选
      webSocketManager.sendIceCandidate(candidate);
    }
  });

  // 连接到WebSocket服务器
  webSocketManager.connect();
}

/**
 * 处理信令消息的路由函数
 * 根据消息类型分发到不同的处理函数
 * @param {Object} message - 信令消息对象
 */
async function handleSignalingMessage(message) {
  console.log("处理信令消息类型:", message.type);
  switch (message.type) {
    case "incoming-call":
      // 收到来电通知，显示接听/拒绝界面
      console.log("收到来电");
      handleIncomingCall(message.offer);
      break;
    case "call-accepted":
      // 对方接受了通话，处理answer信令
      console.log("对方接受了通话");
      await handleCallAccepted(message.answer);
      break;
    case "call-rejected":
      // 对方拒绝了通话，清理资源
      console.log("对方拒绝了通话");
      handleCallRejected();
      break;
    case "call-cancelled":
      // 对方取消了通话（超时或主动取消）
      console.log("对方取消了通话");
      handleCallCancelled();
      break;
    case "call-ended":
      // 对方挂断了通话，清理资源并更新UI
      console.log("对方挂断了通话");
      handleCallEnded();
      break;
    case "offer":
      // 兼容旧版本的直接offer消息
      console.log("收到offer");
      await handleOffer(message.offer);
      break;
    case "answer":
      // 兼容旧版本的直接answer消息
      console.log("收到answer");
      await handleAnswer(message.answer);
      break;
    case "ice-candidate":
      // ICE候选交换，用于NAT穿透
      console.log("收到ICE候选");
      await handleIceCandidate(message.candidate);
      break;
    case "connected":
      // 服务器连接确认消息
      console.log("服务器连接确认");
      break;
    default:
      console.log("未知消息类型:", message.type);
  }
}

// ==================== 主要通话功能 ====================
/**
 * 发起通话函数
 * 流程：获取媒体流 → 创建PeerConnection → 生成offer → 发送信令
 */
window.startCall = async function startCall() {
  try {
    // 状态检查：只有空闲状态才能发起通话
    if (!callStateManager.isIdle()) {
      log("当前正在通话中");
      return;
    }

    callStateManager.setCalling();
    log("正在获取摄像头权限...");

    // 获取本地媒体流（摄像头+麦克风）
    // 如果之前没有获取过，现在获取；如果已有则复用
    if (!localStream) {
      localStream = await navigator.mediaDevices.getUserMedia({
        video: true, // 启用视频
        audio: true, // 启用音频
      });
      domManager.setLocalVideoStream(localStream); // 先设置原始流

      // 如果美颜已启用，立即创建美颜处理流
      if (beautyEnabled && beautyProcessor) {
        const originalVideoTrack = localStream.getVideoTracks()[0];
        if (originalVideoTrack) {
          processedVideoTrack =
            beautyProcessor.createProcessedTrack(originalVideoTrack);

          // 创建美颜处理后的流用于本地显示
          const processedStream = new MediaStream();
          processedStream.addTrack(processedVideoTrack);
          const audioTracks = localStream.getAudioTracks();
          audioTracks.forEach((track) => processedStream.addTrack(track));

          // 更新本地video显示美颜效果
          domManager.setLocalVideoStream(processedStream);
        }
      }

      log("摄像头已启动");
    }

    // 创建WebRTC对等连接
    webrtcManager.createPeerConnection();

    // 将本地视频流添加到PeerConnection
    const videoTrack =
      beautyEnabled && processedVideoTrack
        ? processedVideoTrack
        : null;
    webrtcManager.addLocalStream(localStream, videoTrack);

    // 创建offer（SDP描述符）
    const offer = await webrtcManager.createOffer();

    // 通过信令服务器发送来电通知（包含offer）
    webSocketManager.sendIncomingCall(offer);

    log("正在呼叫对方...");

    console.log("通话状态设置为calling，超时定时器已启动");
  } catch (error) {
    // 发生错误时恢复状态
    callStateManager.setIdle();
    log("发起通话失败: " + error);
  }
}

async function handleOffer(offer) {
  try {
    console.log("处理收到的offer:", offer);
    webrtcManager.createPeerConnection();

    // 添加本地媒体流轨道
    if (localStream) {
      const videoTrack =
        beautyEnabled && processedVideoTrack
          ? processedVideoTrack
          : null;
      webrtcManager.addLocalStream(localStream, videoTrack);
    }

    console.log("设置远程描述");
    await webrtcManager.setRemoteDescription(offer);

    console.log("创建answer");
    const answer = await webrtcManager.createAnswer();

    console.log("发送answer");
    webSocketManager.sendAnswer(answer);

    domManager.setConnectedState();
    log("已接受通话");
  } catch (error) {
    console.error("处理offer错误:", error);
    log("处理offer失败: " + error);
  }
}

async function handleAnswer(answer) {
  try {
    console.log("处理收到的answer:", answer);
    await webrtcManager.setRemoteDescription(answer);
    log("通话已建立");
  } catch (error) {
    console.error("处理answer错误:", error);
    log("处理answer失败: " + error);
  }
}

async function handleIceCandidate(candidate) {
  try {
    await webrtcManager.addIceCandidate(candidate);
  } catch (error) {
    log("添加ICE候选失败: " + error);
  }
}

window.hangup = function hangup() {
  webrtcManager.close();

  if (localStream) {
    localStream.getTracks().forEach((track) => track.stop());
    localStream = null;
  }

  // 清理美颜处理器和处理后的轨道
  if (processedVideoTrack) {
    processedVideoTrack.stop();
    processedVideoTrack = null;
  }

  if (beautyProcessor) {
    beautyProcessor.destroy();
    beautyProcessor = null;
  }

  domManager.clearAllVideos();
  callStateManager.setIdle();

  log("通话已结束");
}

// ==================== 来电处理函数 ====================
/**
 * 处理收到的来电
 * @param {RTCSessionDescription} offer - 对方发送的offer
 */
function handleIncomingCall(offer) {
  // 只有在空闲状态才能接收来电
  if (!callStateManager.isIdle()) {
    console.log("当前状态不是空闲，忽略来电");
    return;
  }

  // 更新状态并保存offer
  callStateManager.setIncoming(offer);
  log("收到来电，请选择接听或拒绝");
}

/**
 * 接听电话函数
 * 流程：获取媒体流 → 创建PeerConnection → 设置远程描述 → 创建answer → 发送信令
 */
window.acceptCall = async function acceptCall() {
  try {
    callStateManager.setConnected();

    log("正在获取摄像头权限...");

    // 获取本地媒体流
    if (!localStream) {
      localStream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true,
      });
      domManager.setLocalVideoStream(localStream); // 先设置原始流

      // 如果美颜已启用，立即创建美颜处理流
      if (beautyEnabled && beautyProcessor) {
        const originalVideoTrack = localStream.getVideoTracks()[0];
        if (originalVideoTrack) {
          processedVideoTrack =
            beautyProcessor.createProcessedTrack(originalVideoTrack);

          // 创建美颜处理后的流用于本地显示
          const processedStream = new MediaStream();
          processedStream.addTrack(processedVideoTrack);
          const audioTracks = localStream.getAudioTracks();
          audioTracks.forEach((track) => processedStream.addTrack(track));

          // 更新本地video显示美颜效果
          domManager.setLocalVideoStream(processedStream);
        }
      }

      log("摄像头已启动");
    }

    // 创建PeerConnection并添加本地媒体流
    webrtcManager.createPeerConnection();

    // 添加本地媒体流
    const videoTrack =
      beautyEnabled && processedVideoTrack
        ? processedVideoTrack
        : null;
    webrtcManager.addLocalStream(localStream, videoTrack);

    // 设置远程描述（对方的offer）
    console.log("设置远程描述");
    const pendingOffer = callStateManager.getPendingOffer();
    await webrtcManager.setRemoteDescription(pendingOffer);

    // 创建answer回应offer
    console.log("创建answer");
    const answer = await webrtcManager.createAnswer();

    // 发送接受通话的信令（包含answer）
    console.log("发送accept消息");
    webSocketManager.sendCallAccepted(answer);

    log("已接听电话");
  } catch (error) {
    console.error("接听电话错误:", error);
    callStateManager.setIdle();
    log("接听电话失败: " + error);
  }
}

/**
 * 拒绝电话函数
 */
window.rejectCall = function rejectCall() {
  // 重置状态
  callStateManager.setIdle();

  // 发送拒绝信令
  webSocketManager.sendCallRejected();

  log("已拒绝来电");
}

// 处理对方接受通话
async function handleCallAccepted(answer) {
  try {
    callStateManager.setConnected();
    await webrtcManager.setRemoteDescription(answer);
    log("对方接受了通话，连接建立中...");
  } catch (error) {
    console.error("处理通话接受错误:", error);
    log("处理通话接受失败: " + error);
  }
}

// 处理对方拒绝通话
function handleCallRejected() {
  callStateManager.setIdle();
  webrtcManager.close();
  log("对方拒绝了通话");
}

/**
 * 处理对方取消通话（超时或主动取消）
 * 被呼叫方收到此消息时的处理逻辑
 */
function handleCallCancelled() {
  // 重置状态
  callStateManager.setIdle();

  // 清理资源
  webrtcManager.close();

  log("对方已取消通话");
}

// 处理对方挂断
function handleCallEnded() {
  callStateManager.setIdle();
  webrtcManager.close();
  domManager.clearRemoteVideo();
  log("对方已挂断通话");
}

// 修改挂断函数以发送通知
window.hangupWithNotify = function hangupWithNotify() {
  webSocketManager.sendCallEnded();
  hangup();
}

// ==================== 模块化重构 ====================
// 导入事件管理器、美颜处理器、WebRTC管理器、WebSocket管理器、DOM管理器和通话状态管理器
import { EventManager } from './js/event-manager.js';
import { BeautyProcessor } from './js/beauty-processor.js';
import { WebRTCManager } from './js/webrtc-manager.js';
import { WebSocketManager } from './js/websocket-manager.js';
import { DOMManager } from './js/dom-manager.js';
import { CallStateManager } from './js/call-state-manager.js';

// 创建管理器实例
const domManager = new DOMManager();
const eventManager = new EventManager(domManager);
const webrtcManager = new WebRTCManager();
const webSocketManager = new WebSocketManager();
const callStateManager = new CallStateManager();

// 在页面加载后初始化事件管理器
document.addEventListener('DOMContentLoaded', () => {
  eventManager.init();
  callStateManager.init(domManager, webSocketManager, webrtcManager);
  
  // 设置超时清理回调
  callStateManager.setTimeoutCleanupCallback(() => {
    if (localStream) {
      localStream.getTracks().forEach((track) => track.stop());
      localStream = null;
    }
    // 清理美颜处理器和处理后的轨道
    if (processedVideoTrack) {
      processedVideoTrack.stop();
      processedVideoTrack = null;
    }
    if (beautyProcessor) {
      beautyProcessor.destroy();
      beautyProcessor = null;
    }
  });
  
  connectToSignalingServer(); // 添加信令服务器连接
});

// // 如果页面已经加载完成，立即初始化
// if (document.readyState === 'loading') {
//   // 使用上面的DOMContentLoaded监听器
// } else {
//   // 页面已经加载完成
//   eventManager.init();
//   connectToSignalingServer(); // 添加信令服务器连接
// }

/**
 * ==================== WebRTC通话完整流程总结 ====================
 *
 * 1. 初始化阶段：
 *    - 页面加载 → 自动连接WebSocket信令服务器
 *    - 双方都显示"发起通话"按钮
 *
 * 2. 发起通话（呼叫方）：
 *    - 点击"发起通话" → 获取摄像头权限 → 创建PeerConnection
 *    - 添加本地媒体流 → 创建offer → 通过信令服务器发送来电通知
 *
 * 3. 接收来电（被呼叫方）：
 *    - 收到来电通知 → 显示接听/拒绝弹窗
 *    - 点击"接听" → 获取摄像头权限 → 创建PeerConnection
 *    - 添加本地媒体流 → 设置远程描述 → 创建answer → 发送接受信令
 *
 * 4. 建立连接：
 *    - 呼叫方收到answer → 设置远程描述
 *    - 双方交换ICE候选 → NAT穿透 → 建立P2P连接
 *    - 开始音视频数据传输，不再经过服务器
 *
 * 5. 结束通话：
 *    - 任意一方点击"挂断" → 发送挂断信令 → 清理资源
 *    - 对方收到挂断通知 → 更新UI → 清理资源
 *
 * 关键技术点：
 * - 信令：WebSocket实现offer/answer/ICE候选交换
 * - 媒体：getUserMedia获取摄像头和麦克风
 * - 连接：RTCPeerConnection建立P2P连接
 * - 穿透：STUN服务器辅助NAT穿透
 */

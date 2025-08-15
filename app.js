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

// ==================== DOM元素引用 ====================
const localVideo = document.getElementById("localVideo"); // 本地视频元素
const remoteVideo = document.getElementById("remoteVideo"); // 远程视频元素
const callBtn = document.getElementById("callBtn"); // 发起通话按钮
const hangupBtn = document.getElementById("hangupBtn"); // 挂断按钮
const status = document.getElementById("status"); // 状态显示元素
const incomingCall = document.getElementById("incomingCall"); // 来电弹窗
const acceptBtn = document.getElementById("acceptBtn"); // 接听按钮
const rejectBtn = document.getElementById("rejectBtn"); // 拒绝按钮

// 美颜相关DOM元素
const beautyToggle = document.getElementById("beautyToggle"); // 美颜开关按钮
const beautySettings = document.getElementById("beautySettings"); // 美颜设置按钮
const beautyPanel = document.getElementById("beautyPanel"); // 美颜设置面板
const beautyClose = document.getElementById("beautyClose"); // 关闭设置按钮
const beautyReset = document.getElementById("beautyReset"); // 重置按钮
const smoothnessSlider = document.getElementById("smoothnessSlider"); // 磨皮滑块
const brightnessSlider = document.getElementById("brightnessSlider"); // 美白滑块
const contrastSlider = document.getElementById("contrastSlider"); // 对比度滑块

// ==================== 全局变量 ====================
let localStream; // 本地媒体流（摄像头+麦克风）
let peerConnection; // WebRTC对等连接对象
let socket; // WebSocket连接对象
let callState = "idle"; // 通话状态：idle/calling/incoming/connected
let pendingOffer = null; // 暂存的offer，在用户点击接听后使用
let callTimeout = null; // 通话超时定时器
const CALL_TIMEOUT_DURATION = 10000; // 超时时间：10秒

// 美颜相关变量
let beautyProcessor = null; // 美颜处理器实例（TransformStream方式）
let beautyEnabled = false; // 美颜是否启用
let processedVideoTrack = null; // 处理后的视频轨道

// ==================== WebRTC配置 ====================
/**
 * STUN服务器配置
 * STUN (Session Traversal Utilities for NAT) 服务器用于：
 * 1. 帮助客户端发现自己的公网IP地址
 * 2. 确定客户端是否位于NAT后面
 * 3. 获取NAT映射的公网端口
 *
 * Google提供的免费STUN服务器，生产环境建议使用自己的STUN/TURN服务器
 */
const servers = {
  iceServers: [
    {
      urls: "stun:stun.l.google.com:19302", // Google公共STUN服务器
    },
  ],
};

// ==================== 工具函数 ====================
/**
 * 日志输出函数
 * 同时在控制台和页面状态栏显示消息，便于调试和用户了解当前状态
 * @param {string} message - 要显示的消息
 */
function log(message) {
  console.log(message);
  status.textContent = message;
}

/**
 * 清理通话超时定时器
 * 在通话状态改变时调用，避免内存泄漏
 */
function clearCallTimeout() {
  if (callTimeout) {
    clearTimeout(callTimeout);
    callTimeout = null;
    console.log("已清理超时定时器");
  }
}

/**
 * 处理通话超时
 * 当呼叫方10秒内未收到对方响应时自动取消通话
 */
function handleCallTimeout() {
  console.log("处理通话超时");

  // 发送取消通话信令（可选，让对方知道呼叫已取消）
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(
      JSON.stringify({
        type: "call-cancelled",
      })
    );
  }

  // 清理资源
  if (peerConnection) {
    peerConnection.close();
    peerConnection = null;
  }

  if (localStream) {
    localStream.getTracks().forEach((track) => track.stop());
    localStream = null;
  }

  // 重置UI状态
  localVideo.srcObject = null;
  callState = "idle";
  callBtn.disabled = false;
  hangupBtn.disabled = true;
  clearCallTimeout();

  log("通话超时，已自动取消");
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
window.toggleBeauty = function toggleBeauty() {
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
    beautyToggle.textContent = "🎨 关闭美颜";
    beautyToggle.classList.add("active");
    beautySettings.disabled = false;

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
        localVideo.srcObject = processedStream;

        // 如果在通话中，切换到处理后的视频轨道
        if (peerConnection) {
          const senders = peerConnection.getSenders();
          const videoSender = senders.find(
            (sender) => sender.track && sender.track.kind === "video"
          );

          if (videoSender) {
            videoSender
              .replaceTrack(processedVideoTrack)
              .then(() => console.log("已切换到美颜视频流"))
              .catch((error) => console.error("切换美颜视频流失败:", error));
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

    beautyToggle.textContent = "🎨 开启美颜";
    beautyToggle.classList.remove("active");
    beautySettings.disabled = true;

    // 恢复本地video元素显示原始视频流
    if (localStream) {
      localVideo.srcObject = localStream;
    }

    // 如果在通话中，切换回原始视频流
    if (peerConnection && localStream) {
      const senders = peerConnection.getSenders();
      const videoSender = senders.find(
        (sender) => sender.track && sender.track.kind === "video"
      );

      if (videoSender) {
        const originalVideoTrack = localStream.getVideoTracks()[0];
        if (originalVideoTrack) {
          videoSender
            .replaceTrack(originalVideoTrack)
            .then(() => console.log("已切换回原始视频流"))
            .catch((error) => console.error("切换原始视频流失败:", error));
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

  const params = {
    smoothness: smoothnessSlider.value / 100,
    brightness: brightnessSlider.value / 100,
    contrast: contrastSlider.value / 100,
  };

  beautyProcessor.updateParameters(params);
  console.log("美颜参数已更新:", params);
}

/**
 * 重置美颜参数
 */
window.resetBeautyParameters = function resetBeautyParameters() {
  smoothnessSlider.value = 30;
  brightnessSlider.value = 20;
  contrastSlider.value = 100;

  // 更新显示
  document.querySelectorAll(".slider-value").forEach((elem, index) => {
    const values = ["30%", "20%", "100%"];
    elem.textContent = values[index];
  });

  // 应用参数
  updateBeautyParameters();
}

// ==================== 信令通信函数 ====================
/**
 * 连接到WebSocket信令服务器
 * 建立与信令服务器的连接，用于交换WebRTC信令消息
 */
function connectToSignalingServer() {
  socket = new WebSocket("ws://localhost:8080");

  // 连接建立成功
  socket.onopen = () => {
    log("已连接到信令服务器");
  };

  // 接收到服务器消息
  socket.onmessage = async (event) => {
    try {
      let data = event.data;

      // WebSocket可能发送Blob格式的数据，需要转换为文本
      if (data instanceof Blob) {
        data = await data.text();
      }

      const message = JSON.parse(data);
      console.log("收到信令消息:", message);
      await handleSignalingMessage(message);
    } catch (error) {
      console.error("处理信令消息错误:", error);
      console.error("原始数据:", event.data);
    }
  };

  // 连接断开
  socket.onclose = () => {
    log("与信令服务器断开连接");
  };

  // 连接错误
  socket.onerror = (error) => {
    console.error("WebSocket错误:", error);
    log("信令服务器连接错误: " + error);
  };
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
      clearCallTimeout(); // 清理超时定时器
      await handleCallAccepted(message.answer);
      break;
    case "call-rejected":
      // 对方拒绝了通话，清理资源
      console.log("对方拒绝了通话");
      clearCallTimeout(); // 清理超时定时器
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
      clearCallTimeout(); // 清理超时定时器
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
    if (callState !== "idle") {
      log("当前正在通话中");
      return;
    }

    callState = "calling";
    log("正在获取摄像头权限...");

    // 获取本地媒体流（摄像头+麦克风）
    // 如果之前没有获取过，现在获取；如果已有则复用
    if (!localStream) {
      localStream = await navigator.mediaDevices.getUserMedia({
        video: true, // 启用视频
        audio: true, // 启用音频
      });
      localVideo.srcObject = localStream; // 先设置原始流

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
          localVideo.srcObject = processedStream;
        }
      }

      log("摄像头已启动");
    }

    // 创建WebRTC对等连接
    createPeerConnection();

    // 将本地视频流的所有轨道添加到PeerConnection
    // 如果美颜启用且有处理后的轨道，使用处理后的轨道；否则使用原始轨道
    const audioTracks = localStream.getAudioTracks();
    audioTracks.forEach((track) => {
      peerConnection.addTrack(track, localStream);
    });

    const videoTrack =
      beautyEnabled && processedVideoTrack
        ? processedVideoTrack
        : localStream.getVideoTracks()[0];
    if (videoTrack) {
      // 如果是处理后的轨道，需要创建新的MediaStream
      if (beautyEnabled && processedVideoTrack) {
        const processedStream = new MediaStream([processedVideoTrack]);
        audioTracks.forEach((track) => processedStream.addTrack(track));
        peerConnection.addTrack(processedVideoTrack, processedStream);
      } else {
        peerConnection.addTrack(videoTrack, localStream);
      }
    }

    // 创建offer（SDP描述符）
    // offer包含了本地的媒体能力、编解码器等信息
    const offer = await peerConnection.createOffer();
    // 设置本地描述，这会触发ICE候选收集
    await peerConnection.setLocalDescription(offer);

    // 通过信令服务器发送来电通知（包含offer）
    socket.send(
      JSON.stringify({
        type: "incoming-call",
        offer: offer,
      })
    );

    // 更新UI状态
    callBtn.disabled = true;
    hangupBtn.disabled = false;
    log("正在呼叫对方...");

    // 启动超时定时器：10秒后自动取消通话
    callTimeout = setTimeout(() => {
      if (callState === "calling") {
        console.log("通话超时，自动取消");
        handleCallTimeout();
      }
    }, CALL_TIMEOUT_DURATION);

    console.log(`已设置 ${CALL_TIMEOUT_DURATION / 1000} 秒超时定时器`);
  } catch (error) {
    // 发生错误时恢复状态和清理定时器
    callState = "idle";
    callBtn.disabled = false;
    hangupBtn.disabled = true;
    clearCallTimeout();
    log("发起通话失败: " + error);
  }
}

/**
 * 创建WebRTC对等连接
 * PeerConnection是WebRTC的核心，负责：
 * 1. 媒体流传输
 * 2. ICE候选收集和交换
 * 3. 连接状态管理
 */
function createPeerConnection() {
  console.log("创建PeerConnection");
  // 使用STUN服务器配置创建RTCPeerConnection实例
  peerConnection = new RTCPeerConnection(servers);

  // ICE候选事件处理
  // 当发现新的ICE候选时，需要发送给对方进行NAT穿透
  peerConnection.onicecandidate = (event) => {
    if (event.candidate) {
      console.log("发送ICE候选:", event.candidate);
      // 通过信令服务器发送ICE候选给对方
      socket.send(
        JSON.stringify({
          type: "ice-candidate",
          candidate: event.candidate,
        })
      );
    } else {
      console.log("ICE候选收集完成");
    }
  };

  // 远程媒体流事件处理
  // 当接收到对方的音视频流时触发
  peerConnection.ontrack = (event) => {
    console.log("收到远程轨道:", event);
    // 将远程视频流显示在页面上
    remoteVideo.srcObject = event.streams[0];
    log("接收到远程视频流");
  };

  // 连接状态变化事件
  // 监控WebRTC连接的整体状态
  peerConnection.onconnectionstatechange = () => {
    console.log("连接状态变化:", peerConnection.connectionState);
    log("连接状态: " + peerConnection.connectionState);

    // 根据连接状态处理异常情况
    if (peerConnection.connectionState === "failed") {
      log("连接失败，请重试");
    } else if (peerConnection.connectionState === "connected") {
      log("视频通话已连接");
    }
  };

  // ICE连接状态变化事件
  // 监控NAT穿透和网络连接状态
  peerConnection.oniceconnectionstatechange = () => {
    console.log("ICE连接状态变化:", peerConnection.iceConnectionState);
    log("ICE连接状态: " + peerConnection.iceConnectionState);
  };

  // ICE收集状态变化事件
  // 监控ICE候选收集过程
  peerConnection.onicegatheringstatechange = () => {
    console.log("ICE收集状态变化:", peerConnection.iceGatheringState);
  };
}

async function handleOffer(offer) {
  try {
    console.log("处理收到的offer:", offer);
    createPeerConnection();

    // 添加本地媒体流轨道
    if (localStream) {
      const audioTracks = localStream.getAudioTracks();
      audioTracks.forEach((track) => {
        console.log("添加音频轨道:", track.kind);
        peerConnection.addTrack(track, localStream);
      });

      const videoTrack =
        beautyEnabled && processedVideoTrack
          ? processedVideoTrack
          : localStream.getVideoTracks()[0];
      if (videoTrack) {
        console.log(
          "添加视频轨道:",
          videoTrack.kind,
          beautyEnabled ? "(美颜处理后)" : "(原始)"
        );
        if (beautyEnabled && processedVideoTrack) {
          const processedStream = new MediaStream([processedVideoTrack]);
          audioTracks.forEach((track) => processedStream.addTrack(track));
          peerConnection.addTrack(processedVideoTrack, processedStream);
        } else {
          peerConnection.addTrack(videoTrack, localStream);
        }
      }
    }

    console.log("设置远程描述");
    await peerConnection.setRemoteDescription(offer);

    console.log("创建answer");
    const answer = await peerConnection.createAnswer();

    console.log("设置本地描述");
    await peerConnection.setLocalDescription(answer);

    console.log("发送answer");
    socket.send(
      JSON.stringify({
        type: "answer",
        answer: answer,
      })
    );

    callBtn.disabled = true;
    hangupBtn.disabled = false;
    log("已接受通话");
  } catch (error) {
    console.error("处理offer错误:", error);
    log("处理offer失败: " + error);
  }
}

async function handleAnswer(answer) {
  try {
    console.log("处理收到的answer:", answer);
    await peerConnection.setRemoteDescription(answer);
    log("通话已建立");
  } catch (error) {
    console.error("处理answer错误:", error);
    log("处理answer失败: " + error);
  }
}

async function handleIceCandidate(candidate) {
  try {
    await peerConnection.addIceCandidate(candidate);
  } catch (error) {
    log("添加ICE候选失败: " + error);
  }
}

window.hangup = function hangup() {
  // 清理超时定时器
  clearCallTimeout();

  if (peerConnection) {
    peerConnection.close();
    peerConnection = null;
  }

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

  localVideo.srcObject = null;
  remoteVideo.srcObject = null;

  callState = "idle";

  callBtn.disabled = false;
  hangupBtn.disabled = true;

  log("通话已结束");
}

// ==================== 来电处理函数 ====================
/**
 * 处理收到的来电
 * @param {RTCSessionDescription} offer - 对方发送的offer
 */
function handleIncomingCall(offer) {
  // 只有在空闲状态才能接收来电
  if (callState !== "idle") {
    console.log("当前状态不是空闲，忽略来电");
    return;
  }

  // 更新状态并保存offer
  callState = "incoming";
  pendingOffer = offer;

  // 显示来电弹窗，让用户选择接听或拒绝
  incomingCall.style.display = "flex";
  log("收到来电，请选择接听或拒绝");
}

/**
 * 接听电话函数
 * 流程：获取媒体流 → 创建PeerConnection → 设置远程描述 → 创建answer → 发送信令
 */
window.acceptCall = async function acceptCall() {
  try {
    // 隐藏来电弹窗
    incomingCall.style.display = "none";
    callState = "connected";

    // 清理可能存在的超时定时器（虽然被呼叫方通常没有，但为了保险起见）
    clearCallTimeout();

    log("正在获取摄像头权限...");

    // 获取本地媒体流
    if (!localStream) {
      localStream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true,
      });
      localVideo.srcObject = localStream; // 先设置原始流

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
          localVideo.srcObject = processedStream;
        }
      }

      log("摄像头已启动");
    }

    // 创建PeerConnection并添加本地媒体流
    createPeerConnection();

    // 添加音频轨道
    const audioTracks = localStream.getAudioTracks();
    audioTracks.forEach((track) => {
      console.log("添加音频轨道:", track.kind);
      peerConnection.addTrack(track, localStream);
    });

    // 添加视频轨道（如果美颜启用且有处理后的轨道，使用处理后的轨道）
    const videoTrack =
      beautyEnabled && processedVideoTrack
        ? processedVideoTrack
        : localStream.getVideoTracks()[0];
    if (videoTrack) {
      console.log(
        "添加视频轨道:",
        videoTrack.kind,
        beautyEnabled ? "(美颜处理后)" : "(原始)"
      );
      if (beautyEnabled && processedVideoTrack) {
        const processedStream = new MediaStream([processedVideoTrack]);
        audioTracks.forEach((track) => processedStream.addTrack(track));
        peerConnection.addTrack(processedVideoTrack, processedStream);
      } else {
        peerConnection.addTrack(videoTrack, localStream);
      }
    }

    // 设置远程描述（对方的offer）
    console.log("设置远程描述");
    await peerConnection.setRemoteDescription(pendingOffer);

    // 创建answer回应offer
    console.log("创建answer");
    const answer = await peerConnection.createAnswer();

    // 设置本地描述
    console.log("设置本地描述");
    await peerConnection.setLocalDescription(answer);

    // 发送接受通话的信令（包含answer）
    console.log("发送accept消息");
    socket.send(
      JSON.stringify({
        type: "call-accepted",
        answer: answer,
      })
    );

    // 更新UI状态
    callBtn.disabled = true;
    hangupBtn.disabled = false;
    log("已接听电话");
  } catch (error) {
    console.error("接听电话错误:", error);
    callState = "idle";
    log("接听电话失败: " + error);
  }
}

/**
 * 拒绝电话函数
 */
window.rejectCall = function rejectCall() {
  // 隐藏来电弹窗并重置状态
  incomingCall.style.display = "none";
  callState = "idle";
  pendingOffer = null;

  // 发送拒绝信令
  socket.send(
    JSON.stringify({
      type: "call-rejected",
    })
  );

  log("已拒绝来电");
}

// 处理对方接受通话
async function handleCallAccepted(answer) {
  try {
    callState = "connected";
    await peerConnection.setRemoteDescription(answer);
    log("对方接受了通话，连接建立中...");
  } catch (error) {
    console.error("处理通话接受错误:", error);
    log("处理通话接受失败: " + error);
  }
}

// 处理对方拒绝通话
function handleCallRejected() {
  callState = "idle";
  if (peerConnection) {
    peerConnection.close();
    peerConnection = null;
  }

  callBtn.disabled = false;
  hangupBtn.disabled = true;
  log("对方拒绝了通话");
}

/**
 * 处理对方取消通话（超时或主动取消）
 * 被呼叫方收到此消息时的处理逻辑
 */
function handleCallCancelled() {
  // 如果正在显示来电弹窗，关闭它
  if (callState === "incoming") {
    incomingCall.style.display = "none";
  }

  // 重置状态
  callState = "idle";
  pendingOffer = null;

  // 清理资源
  if (peerConnection) {
    peerConnection.close();
    peerConnection = null;
  }

  // 更新UI
  callBtn.disabled = false;
  hangupBtn.disabled = true;

  log("对方已取消通话");
}

// 处理对方挂断
function handleCallEnded() {
  callState = "idle";
  incomingCall.style.display = "none";

  if (peerConnection) {
    peerConnection.close();
    peerConnection = null;
  }

  remoteVideo.srcObject = null;
  callBtn.disabled = false;
  hangupBtn.disabled = true;
  log("对方已挂断通话");
}

// 修改挂断函数以发送通知
window.hangupWithNotify = function hangupWithNotify() {
  socket.send(
    JSON.stringify({
      type: "call-ended",
    })
  );

  hangup();
}

// ==================== 自动初始化 ====================
// 页面加载时自动连接信令服务器，无需用户手动操作
connectToSignalingServer();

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

// ==================== 模块化重构 ====================
// 导入事件管理器和美颜处理器
import { EventManager } from './js/event-manager.js';
import { BeautyProcessor } from './js/beauty-processor.js';

// 创建事件管理器实例
const eventManager = new EventManager();

// 在页面加载后初始化事件管理器
document.addEventListener('DOMContentLoaded', () => {
  eventManager.init();
});

// 如果页面已经加载完成，立即初始化
if (document.readyState === 'loading') {
  // 使用上面的DOMContentLoaded监听器
} else {
  // 页面已经加载完成
  eventManager.init();
}

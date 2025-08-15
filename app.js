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

// ==================== TransformStream美颜处理器 ====================
/**
 * 基于TransformStream的美颜处理器
 * 使用MediaStreamTrackProcessor和MediaStreamTrackGenerator
 * 配合OffscreenCanvas实现直接视频流处理
 */
class BeautyProcessor {
  constructor() {
    // 检查浏览器支持
    if (
      !("MediaStreamTrackProcessor" in window) ||
      !("MediaStreamTrackGenerator" in window) ||
      !("VideoFrame" in window)
    ) {
      throw new Error("浏览器不支持所需的API");
    }

    // 美颜参数
    this.parameters = {
      smoothness: 0.3, // 磨皮强度 0-1
      brightness: 0.2, // 美白程度 0-1
      contrast: 1.0, // 对比度 0.5-1.5
    };

    this.enabled = false;
    this.processor = null;
    this.generator = null;
    this.transformStream = null;
    this.canvas = null;
    this.gl = null;
    this.program = null;
    this.texture = null;
    this.vertexBuffer = null;
    this.texCoordBuffer = null;

    this.initOffscreenCanvas();
  }

  /**
   * 初始化离屏Canvas和WebGL
   */
  initOffscreenCanvas() {
    // 创建OffscreenCanvas
    this.canvas = new OffscreenCanvas(640, 480);
    this.gl =
      this.canvas.getContext("webgl2") || this.canvas.getContext("webgl");

    if (!this.gl) {
      throw new Error("WebGL不支持");
    }

    this.initShaders();
    this.initBuffers();
    this.initTexture();

    console.log("OffscreenCanvas WebGL初始化完成");
  }

  /**
   * 初始化WebGL着色器程序
   */
  initShaders() {
    // 顶点着色器源码
    const vertexShaderSource = `
          attribute vec2 a_position;
          attribute vec2 a_texCoord;
          varying vec2 v_texCoord;
          
          void main() {
            gl_Position = vec4(a_position, 0.0, 1.0);
            v_texCoord = a_texCoord;
          }
        `;

    // 片段着色器源码 - 实现美颜效果
    const fragmentShaderSource = `
          precision mediump float;
          uniform sampler2D u_texture;
          uniform float u_smoothness;
          uniform float u_brightness;
          uniform float u_contrast;
          uniform vec2 u_resolution;
          varying vec2 v_texCoord;

          // 高斯模糊函数（简化版）
          vec4 gaussianBlur(sampler2D texture, vec2 coord, vec2 resolution) {
            vec2 texelSize = 1.0 / resolution;
            vec4 color = vec4(0.0);
            
            // 5x5高斯核
            float weights[25];
            weights[0] = 0.003765; weights[1] = 0.015019; weights[2] = 0.023792; weights[3] = 0.015019; weights[4] = 0.003765;
            weights[5] = 0.015019; weights[6] = 0.059912; weights[7] = 0.094907; weights[8] = 0.059912; weights[9] = 0.015019;
            weights[10] = 0.023792; weights[11] = 0.094907; weights[12] = 0.150342; weights[13] = 0.094907; weights[14] = 0.023792;
            weights[15] = 0.015019; weights[16] = 0.059912; weights[17] = 0.094907; weights[18] = 0.059912; weights[19] = 0.015019;
            weights[20] = 0.003765; weights[21] = 0.015019; weights[22] = 0.023792; weights[23] = 0.015019; weights[24] = 0.003765;
            
            for(int i = 0; i < 5; i++) {
              for(int j = 0; j < 5; j++) {
                vec2 offset = vec2(float(i-2), float(j-2)) * texelSize;
                color += texture2D(texture, coord + offset) * weights[i*5+j];
              }
            }
            
            return color;
          }

          void main() {
            vec4 originalColor = texture2D(u_texture, v_texCoord);
            
            if (u_smoothness > 0.0) {
              // 应用高斯模糊进行磨皮
              vec4 blurredColor = gaussianBlur(u_texture, v_texCoord, u_resolution);
              
              // 混合原始和模糊图像
              originalColor = mix(originalColor, blurredColor, u_smoothness);
            }
            
            // 调整亮度和对比度
            originalColor.rgb = (originalColor.rgb - 0.5) * u_contrast + 0.5 + u_brightness;
            
            // 确保颜色值在有效范围内
            originalColor.rgb = clamp(originalColor.rgb, 0.0, 1.0);
            
            gl_FragColor = originalColor;
          }
        `;

    // 编译着色器
    const vertexShader = this.compileShader(
      vertexShaderSource,
      this.gl.VERTEX_SHADER
    );
    const fragmentShader = this.compileShader(
      fragmentShaderSource,
      this.gl.FRAGMENT_SHADER
    );

    // 创建着色器程序
    this.program = this.gl.createProgram();
    this.gl.attachShader(this.program, vertexShader);
    this.gl.attachShader(this.program, fragmentShader);
    this.gl.linkProgram(this.program);

    if (!this.gl.getProgramParameter(this.program, this.gl.LINK_STATUS)) {
      throw new Error(
        "着色器程序链接失败: " + this.gl.getProgramInfoLog(this.program)
      );
    }

    // 获取attribute和uniform位置
    this.locations = {
      position: this.gl.getAttribLocation(this.program, "a_position"),
      texCoord: this.gl.getAttribLocation(this.program, "a_texCoord"),
      texture: this.gl.getUniformLocation(this.program, "u_texture"),
      smoothness: this.gl.getUniformLocation(this.program, "u_smoothness"),
      brightness: this.gl.getUniformLocation(this.program, "u_brightness"),
      contrast: this.gl.getUniformLocation(this.program, "u_contrast"),
      resolution: this.gl.getUniformLocation(this.program, "u_resolution"),
    };
  }

  /**
   * 编译着色器
   */
  compileShader(source, type) {
    const shader = this.gl.createShader(type);
    this.gl.shaderSource(shader, source);
    this.gl.compileShader(shader);

    if (!this.gl.getShaderParameter(shader, this.gl.COMPILE_STATUS)) {
      throw new Error("着色器编译失败: " + this.gl.getShaderInfoLog(shader));
    }

    return shader;
  }

  /**
   * 初始化缓冲区
   */
  initBuffers() {
    // 顶点位置（全屏四边形）
    const positions = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);

    // 纹理坐标
    const texCoords = new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]);

    // 创建顶点缓冲区
    this.vertexBuffer = this.gl.createBuffer();
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.vertexBuffer);
    this.gl.bufferData(this.gl.ARRAY_BUFFER, positions, this.gl.STATIC_DRAW);

    // 创建纹理坐标缓冲区
    this.texCoordBuffer = this.gl.createBuffer();
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.texCoordBuffer);
    this.gl.bufferData(this.gl.ARRAY_BUFFER, texCoords, this.gl.STATIC_DRAW);
  }

  /**
   * 初始化纹理
   */
  initTexture() {
    this.texture = this.gl.createTexture();
    this.gl.bindTexture(this.gl.TEXTURE_2D, this.texture);

    // 设置纹理参数
    this.gl.texParameteri(
      this.gl.TEXTURE_2D,
      this.gl.TEXTURE_WRAP_S,
      this.gl.CLAMP_TO_EDGE
    );
    this.gl.texParameteri(
      this.gl.TEXTURE_2D,
      this.gl.TEXTURE_WRAP_T,
      this.gl.CLAMP_TO_EDGE
    );
    this.gl.texParameteri(
      this.gl.TEXTURE_2D,
      this.gl.TEXTURE_MIN_FILTER,
      this.gl.LINEAR
    );
    this.gl.texParameteri(
      this.gl.TEXTURE_2D,
      this.gl.TEXTURE_MAG_FILTER,
      this.gl.LINEAR
    );
  }

  /**
   * 处理视频帧
   */
  processVideoFrame(frame) {
    const { codedWidth, codedHeight } = frame;

    // 设置Canvas尺寸
    if (
      this.canvas.width !== codedWidth ||
      this.canvas.height !== codedHeight
    ) {
      this.canvas.width = codedWidth;
      this.canvas.height = codedHeight;
    }

    const gl = this.gl;

    // 设置WebGL视口
    gl.viewport(0, 0, codedWidth, codedHeight);

    // 清除画布
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    // 使用着色器程序
    gl.useProgram(this.program);

    // 更新纹理数据
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame);

    // 绑定顶点缓冲区
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
    gl.enableVertexAttribArray(this.locations.position);
    gl.vertexAttribPointer(this.locations.position, 2, gl.FLOAT, false, 0, 0);

    // 绑定纹理坐标缓冲区
    gl.bindBuffer(gl.ARRAY_BUFFER, this.texCoordBuffer);
    gl.enableVertexAttribArray(this.locations.texCoord);
    gl.vertexAttribPointer(this.locations.texCoord, 2, gl.FLOAT, false, 0, 0);

    // 设置uniform变量
    gl.uniform1i(this.locations.texture, 0);

    // 根据美颜状态调整参数
    const smoothness = this.enabled ? this.parameters.smoothness : 0;
    const brightness = this.enabled ? this.parameters.brightness : 0;
    const contrast = this.enabled ? this.parameters.contrast : 1.0;

    gl.uniform1f(this.locations.smoothness, smoothness);
    gl.uniform1f(this.locations.brightness, brightness);
    gl.uniform1f(this.locations.contrast, contrast);
    gl.uniform2f(this.locations.resolution, codedWidth, codedHeight);

    // 绘制
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 创建新的VideoFrame
    const processedFrame = new VideoFrame(this.canvas, {
      timestamp: frame.timestamp,
      duration: frame.duration,
    });

    return processedFrame;
  }

  /**
   * 创建处理后的视频轨道
   */
  createProcessedTrack(originalTrack) {
    // 创建MediaStreamTrackProcessor
    this.processor = new MediaStreamTrackProcessor({ track: originalTrack });

    // 创建MediaStreamTrackGenerator
    this.generator = new MediaStreamTrackGenerator({ kind: "video" });

    // 创建TransformStream
    this.transformStream = new TransformStream({
      transform: (frame, controller) => {
        try {
          // 处理帧
          const processedFrame = this.processVideoFrame(frame);

          // 输出处理后的帧
          controller.enqueue(processedFrame);

          // 释放原始帧
          frame.close();
        } catch (error) {
          console.error("处理帧错误:", error);
          // 出错时直接传递原始帧
          controller.enqueue(frame);
        }
      },
    });

    // 连接处理管道
    this.processor.readable
      .pipeThrough(this.transformStream)
      .pipeTo(this.generator.writable)
      .catch((error) => {
        console.error("视频处理管道错误:", error);
      });

    return this.generator;
  }

  /**
   * 启用美颜
   */
  enable() {
    this.enabled = true;
    console.log("美颜已启用");
  }

  /**
   * 禁用美颜
   */
  disable() {
    this.enabled = false;
    console.log("美颜已禁用");
  }

  /**
   * 更新美颜参数
   */
  updateParameters(params) {
    Object.assign(this.parameters, params);
    console.log("美颜参数已更新:", this.parameters);
  }

  /**
   * 销毁资源
   */
  destroy() {
    // 停止处理管道
    if (this.processor) {
      try {
        // 检查stream是否已锁定
        if (!this.processor.readable.locked) {
          this.processor.readable.cancel();
        }
      } catch (error) {
        console.warn("取消readable stream时出错:", error);
      }
    }

    if (this.generator) {
      this.generator.stop();
    }

    // 清理WebGL资源
    if (this.texture) {
      this.gl.deleteTexture(this.texture);
    }
    if (this.vertexBuffer) {
      this.gl.deleteBuffer(this.vertexBuffer);
    }
    if (this.texCoordBuffer) {
      this.gl.deleteBuffer(this.texCoordBuffer);
    }
    if (this.program) {
      this.gl.deleteProgram(this.program);
    }

    console.log("美颜处理器资源已清理");
  }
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
function toggleBeauty() {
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
function updateBeautyParameters() {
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
function resetBeautyParameters() {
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
async function startCall() {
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

function hangup() {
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
async function acceptCall() {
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
function rejectCall() {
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
function hangupWithNotify() {
  socket.send(
    JSON.stringify({
      type: "call-ended",
    })
  );

  hangup();
}

// ==================== 事件监听器注册 ====================
callBtn.addEventListener("click", startCall); // 发起通话按钮
hangupBtn.addEventListener("click", hangupWithNotify); // 挂断按钮
acceptBtn.addEventListener("click", acceptCall); // 接听按钮
rejectBtn.addEventListener("click", rejectCall); // 拒绝按钮

// 美颜相关事件监听
beautyToggle.addEventListener("click", toggleBeauty); // 美颜开关按钮
beautySettings.addEventListener("click", () => {
  // 美颜设置按钮
  beautyPanel.style.display = "flex";
});
beautyClose.addEventListener("click", () => {
  // 关闭设置面板
  beautyPanel.style.display = "none";
});
beautyReset.addEventListener("click", resetBeautyParameters); // 重置按钮

// 美颜参数滑块事件监听
[smoothnessSlider, brightnessSlider, contrastSlider].forEach(
  (slider, index) => {
    slider.addEventListener("input", (e) => {
      // 更新显示值
      const valueSpan = slider.parentElement.querySelector(".slider-value");
      let displayValue = e.target.value;

      // 对比度特殊处理
      if (index === 2) {
        displayValue = e.target.value;
      }

      valueSpan.textContent = displayValue + "%";

      // 更新美颜参数
      updateBeautyParameters();
    });
  }
);

// 点击面板背景关闭设置
beautyPanel.addEventListener("click", (e) => {
  if (e.target === beautyPanel) {
    beautyPanel.style.display = "none";
  }
});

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

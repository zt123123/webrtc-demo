/**
 * WebRTC连接管理器模块
 * 负责WebRTC连接的创建、管理和状态监控
 */

/**
 * WebRTC连接管理器类
 */
export class WebRTCManager {
  constructor() {
    // WebRTC配置
    this.servers = {
      iceServers: [
        {
          urls: "stun:stun.l.google.com:19302", // Google公共STUN服务器
        },
      ],
    };
    
    this.peerConnection = null;
    this.localStream = null;
    this.remoteVideo = null;
    this.webSocketManager = null;
    
    // 事件回调
    this.onRemoteTrack = null;
    this.onConnectionStateChange = null;
    this.onIceCandidate = null;
  }

  /**
   * 初始化WebRTC管理器
   */
  init(webSocketManager, remoteVideo) {
    this.webSocketManager = webSocketManager;
    this.remoteVideo = remoteVideo;
    console.log('WebRTC管理器初始化完成');
  }

  /**
   * 设置事件回调
   */
  setCallbacks(callbacks) {
    this.onRemoteTrack = callbacks.onRemoteTrack;
    this.onConnectionStateChange = callbacks.onConnectionStateChange;
    this.onIceCandidate = callbacks.onIceCandidate;
  }

  /**
   * 创建WebRTC对等连接
   */
  createPeerConnection() {
    console.log("创建PeerConnection");
    // 使用STUN服务器配置创建RTCPeerConnection实例
    this.peerConnection = new RTCPeerConnection(this.servers);

    // ICE候选事件处理
    this.peerConnection.onicecandidate = (event) => {
      if (event.candidate) {
        console.log("发送ICE候选:", event.candidate);
        if (this.onIceCandidate) {
          this.onIceCandidate(event.candidate);
        }
      } else {
        console.log("ICE候选收集完成");
      }
    };

    // 远程媒体流事件处理
    this.peerConnection.ontrack = (event) => {
      console.log("收到远程轨道:", event);
      // 将远程视频流显示在页面上
      if (this.remoteVideo) {
        this.remoteVideo.srcObject = event.streams[0];
      }
      if (this.onRemoteTrack) {
        this.onRemoteTrack(event);
      }
    };

    // 连接状态变化事件
    this.peerConnection.onconnectionstatechange = () => {
      console.log("连接状态变化:", this.peerConnection.connectionState);
      if (this.onConnectionStateChange) {
        this.onConnectionStateChange(this.peerConnection.connectionState);
      }
    };

    // ICE连接状态变化事件
    this.peerConnection.oniceconnectionstatechange = () => {
      console.log("ICE连接状态变化:", this.peerConnection.iceConnectionState);
    };

    // ICE收集状态变化事件
    this.peerConnection.onicegatheringstatechange = () => {
      console.log("ICE收集状态变化:", this.peerConnection.iceGatheringState);
    };

    return this.peerConnection;
  }

  /**
   * 添加本地媒体流到PeerConnection
   */
  addLocalStream(localStream, processedVideoTrack = null) {
    this.localStream = localStream;
    
    if (!this.peerConnection) {
      throw new Error("PeerConnection未创建");
    }

    // 添加音频轨道
    const audioTracks = localStream.getAudioTracks();
    audioTracks.forEach((track) => {
      console.log("添加音频轨道:", track.kind);
      this.peerConnection.addTrack(track, localStream);
    });

    // 添加视频轨道（如果有处理后的轨道，使用处理后的轨道）
    const videoTrack = processedVideoTrack || localStream.getVideoTracks()[0];
    if (videoTrack) {
      console.log(
        "添加视频轨道:",
        videoTrack.kind,
        processedVideoTrack ? "(美颜处理后)" : "(原始)"
      );
      if (processedVideoTrack) {
        // 如果是处理后的轨道，需要创建新的MediaStream
        const processedStream = new MediaStream([processedVideoTrack]);
        audioTracks.forEach((track) => processedStream.addTrack(track));
        this.peerConnection.addTrack(processedVideoTrack, processedStream);
      } else {
        this.peerConnection.addTrack(videoTrack, localStream);
      }
    }
  }

  /**
   * 创建offer
   */
  async createOffer() {
    if (!this.peerConnection) {
      throw new Error("PeerConnection未创建");
    }
    
    const offer = await this.peerConnection.createOffer();
    await this.peerConnection.setLocalDescription(offer);
    console.log("创建并设置本地offer描述");
    return offer;
  }

  /**
   * 创建answer
   */
  async createAnswer() {
    if (!this.peerConnection) {
      throw new Error("PeerConnection未创建");
    }
    
    const answer = await this.peerConnection.createAnswer();
    await this.peerConnection.setLocalDescription(answer);
    console.log("创建并设置本地answer描述");
    return answer;
  }

  /**
   * 设置远程描述
   */
  async setRemoteDescription(description) {
    if (!this.peerConnection) {
      throw new Error("PeerConnection未创建");
    }
    
    console.log("设置远程描述");
    await this.peerConnection.setRemoteDescription(description);
  }

  /**
   * 添加ICE候选
   */
  async addIceCandidate(candidate) {
    if (!this.peerConnection) {
      throw new Error("PeerConnection未创建");
    }
    
    try {
      await this.peerConnection.addIceCandidate(candidate);
      console.log("成功添加ICE候选");
    } catch (error) {
      console.error("添加ICE候选失败:", error);
      throw error;
    }
  }

  /**
   * 替换视频轨道（用于美颜切换）
   */
  async replaceVideoTrack(newTrack) {
    if (!this.peerConnection) {
      console.warn("PeerConnection未创建，无法替换视频轨道");
      return;
    }

    const senders = this.peerConnection.getSenders();
    const videoSender = senders.find(
      (sender) => sender.track && sender.track.kind === "video"
    );

    if (videoSender) {
      try {
        await videoSender.replaceTrack(newTrack);
        console.log("成功替换视频轨道");
      } catch (error) {
        console.error("替换视频轨道失败:", error);
        throw error;
      }
    } else {
      console.warn("未找到视频发送器");
    }
  }

  /**
   * 获取连接状态
   */
  getConnectionState() {
    return this.peerConnection ? this.peerConnection.connectionState : 'closed';
  }

  /**
   * 获取ICE连接状态
   */
  getIceConnectionState() {
    return this.peerConnection ? this.peerConnection.iceConnectionState : 'closed';
  }

  /**
   * 检查PeerConnection是否存在
   */
  hasPeerConnection() {
    return !!this.peerConnection;
  }

  /**
   * 获取发送器列表
   */
  getSenders() {
    return this.peerConnection ? this.peerConnection.getSenders() : [];
  }

  /**
   * 关闭连接
   */
  close() {
    if (this.peerConnection) {
      console.log("关闭PeerConnection");
      this.peerConnection.close();
      this.peerConnection = null;
    }
  }

  /**
   * 清理资源
   */
  cleanup() {
    this.close();
    this.localStream = null;
    this.remoteVideo = null;
    this.webSocketManager = null;
    this.onRemoteTrack = null;
    this.onConnectionStateChange = null;
    this.onIceCandidate = null;
    console.log("WebRTC管理器资源已清理");
  }
}
/**
 * DOM管理器模块
 * 负责所有DOM元素的获取、操作和状态管理
 */

/**
 * DOM管理器类
 */
export class DOMManager {
  constructor() {
    // 视频元素
    this.localVideo = null;
    this.remoteVideo = null;
    
    // 控制按钮
    this.callBtn = null;
    this.hangupBtn = null;
    this.acceptBtn = null;
    this.rejectBtn = null;
    
    // 美颜控件
    this.beautyToggle = null;
    this.beautySettings = null;
    this.beautyPanel = null;
    this.beautyClose = null;
    this.beautyReset = null;
    this.smoothnessSlider = null;
    this.brightnessSlider = null;
    this.contrastSlider = null;
    
    // 状态和弹窗元素
    this.status = null;
    this.incomingCall = null;
    
    this.init();
  }

  /**
   * 初始化DOM元素引用
   */
  init() {
    // 视频元素
    this.localVideo = document.getElementById("localVideo");
    this.remoteVideo = document.getElementById("remoteVideo");
    
    // 控制按钮
    this.callBtn = document.getElementById("callBtn");
    this.hangupBtn = document.getElementById("hangupBtn");
    this.acceptBtn = document.getElementById("acceptBtn");
    this.rejectBtn = document.getElementById("rejectBtn");
    
    // 美颜控件
    this.beautyToggle = document.getElementById("beautyToggle");
    this.beautySettings = document.getElementById("beautySettings");
    this.beautyPanel = document.getElementById("beautyPanel");
    this.beautyClose = document.getElementById("beautyClose");
    this.beautyReset = document.getElementById("beautyReset");
    this.smoothnessSlider = document.getElementById("smoothnessSlider");
    this.brightnessSlider = document.getElementById("brightnessSlider");
    this.contrastSlider = document.getElementById("contrastSlider");
    
    // 状态和弹窗元素
    this.status = document.getElementById("status");
    this.incomingCall = document.getElementById("incomingCall");
    
    console.log('DOM管理器初始化完成');
  }

  /**
   * 获取所有DOM元素的引用（用于向后兼容）
   */
  getElements() {
    return {
      localVideo: this.localVideo,
      remoteVideo: this.remoteVideo,
      callBtn: this.callBtn,
      hangupBtn: this.hangupBtn,
      acceptBtn: this.acceptBtn,
      rejectBtn: this.rejectBtn,
      beautyToggle: this.beautyToggle,
      beautySettings: this.beautySettings,
      beautyPanel: this.beautyPanel,
      beautyClose: this.beautyClose,
      beautyReset: this.beautyReset,
      smoothnessSlider: this.smoothnessSlider,
      brightnessSlider: this.brightnessSlider,
      contrastSlider: this.contrastSlider,
      status: this.status,
      incomingCall: this.incomingCall
    };
  }

  // ==================== 状态显示相关 ====================
  
  /**
   * 显示状态消息
   */
  showStatus(message) {
    if (this.status) {
      this.status.textContent = message;
    }
    console.log(message);
  }

  /**
   * 获取当前状态文本
   */
  getStatusText() {
    return this.status ? this.status.textContent : '';
  }

  // ==================== 按钮状态管理 ====================
  
  /**
   * 设置通话按钮状态
   */
  setCallButtonState(enabled) {
    if (this.callBtn) {
      this.callBtn.disabled = !enabled;
    }
  }

  /**
   * 设置挂断按钮状态
   */
  setHangupButtonState(enabled) {
    if (this.hangupBtn) {
      this.hangupBtn.disabled = !enabled;
    }
  }

  /**
   * 设置通话状态按钮（呼叫中状态）
   */
  setCallingState() {
    this.setCallButtonState(false);
    this.setHangupButtonState(true);
  }

  /**
   * 设置空闲状态按钮
   */
  setIdleState() {
    this.setCallButtonState(true);
    this.setHangupButtonState(false);
  }

  /**
   * 设置连接状态按钮
   */
  setConnectedState() {
    this.setCallButtonState(false);
    this.setHangupButtonState(true);
  }

  // ==================== 视频流管理 ====================
  
  /**
   * 设置本地视频流
   */
  setLocalVideoStream(stream) {
    if (this.localVideo) {
      this.localVideo.srcObject = stream;
    }
  }

  /**
   * 设置远程视频流
   */
  setRemoteVideoStream(stream) {
    if (this.remoteVideo) {
      this.remoteVideo.srcObject = stream;
    }
  }

  /**
   * 清除本地视频流
   */
  clearLocalVideo() {
    if (this.localVideo) {
      this.localVideo.srcObject = null;
    }
  }

  /**
   * 清除远程视频流
   */
  clearRemoteVideo() {
    if (this.remoteVideo) {
      this.remoteVideo.srcObject = null;
    }
  }

  /**
   * 清除所有视频流
   */
  clearAllVideos() {
    this.clearLocalVideo();
    this.clearRemoteVideo();
  }

  // ==================== 来电弹窗管理 ====================
  
  /**
   * 显示来电弹窗
   */
  showIncomingCall() {
    if (this.incomingCall) {
      this.incomingCall.style.display = "flex";
    }
  }

  /**
   * 隐藏来电弹窗
   */
  hideIncomingCall() {
    if (this.incomingCall) {
      this.incomingCall.style.display = "none";
    }
  }

  /**
   * 检查来电弹窗是否显示
   */
  isIncomingCallVisible() {
    return this.incomingCall ? this.incomingCall.style.display === "flex" : false;
  }

  // ==================== 美颜控件管理 ====================
  
  /**
   * 设置美颜开关状态
   */
  setBeautyToggleState(enabled) {
    if (this.beautyToggle) {
      if (enabled) {
        this.beautyToggle.textContent = "🎨 关闭美颜";
        this.beautyToggle.classList.add("active");
      } else {
        this.beautyToggle.textContent = "🎨 开启美颜";
        this.beautyToggle.classList.remove("active");
      }
    }
  }

  /**
   * 设置美颜设置按钮状态
   */
  setBeautySettingsState(enabled) {
    if (this.beautySettings) {
      this.beautySettings.disabled = !enabled;
    }
  }

  /**
   * 显示美颜设置面板
   */
  showBeautyPanel() {
    if (this.beautyPanel) {
      this.beautyPanel.style.display = 'flex';
    }
  }

  /**
   * 隐藏美颜设置面板
   */
  hideBeautyPanel() {
    if (this.beautyPanel) {
      this.beautyPanel.style.display = 'none';
    }
  }

  /**
   * 获取美颜参数值
   */
  getBeautyParameters() {
    return {
      smoothness: this.smoothnessSlider ? parseFloat(this.smoothnessSlider.value) / 100 : 0.3,
      brightness: this.brightnessSlider ? parseFloat(this.brightnessSlider.value) / 100 : 0.2,
      contrast: this.contrastSlider ? parseFloat(this.contrastSlider.value) / 100 : 1.0
    };
  }

  /**
   * 设置美颜参数值
   */
  setBeautyParameters(params) {
    if (this.smoothnessSlider && params.smoothness !== undefined) {
      this.smoothnessSlider.value = params.smoothness * 100;
    }
    if (this.brightnessSlider && params.brightness !== undefined) {
      this.brightnessSlider.value = params.brightness * 100;
    }
    if (this.contrastSlider && params.contrast !== undefined) {
      this.contrastSlider.value = params.contrast * 100;
    }
    this.updateBeautySliderDisplays();
  }

  /**
   * 重置美颜参数到默认值
   */
  resetBeautyParameters() {
    this.setBeautyParameters({
      smoothness: 0.3,
      brightness: 0.2,
      contrast: 1.0
    });
  }

  /**
   * 更新美颜滑块显示值
   */
  updateBeautySliderDisplays() {
    const sliders = [this.smoothnessSlider, this.brightnessSlider, this.contrastSlider];
    sliders.forEach((slider) => {
      if (slider) {
        const valueSpan = slider.parentElement?.querySelector('.slider-value');
        if (valueSpan) {
          valueSpan.textContent = slider.value + '%';
        }
      }
    });
  }

  /**
   * 更新单个滑块的显示值
   */
  updateSliderDisplay(slider) {
    if (slider) {
      const valueSpan = slider.parentElement?.querySelector('.slider-value');
      if (valueSpan) {
        valueSpan.textContent = slider.value + '%';
      }
    }
  }

  // ==================== 元素检查方法 ====================
  
  /**
   * 检查所有关键元素是否存在
   */
  validateElements() {
    const requiredElements = {
      localVideo: this.localVideo,
      remoteVideo: this.remoteVideo,
      callBtn: this.callBtn,
      hangupBtn: this.hangupBtn,
      status: this.status
    };

    const missing = [];
    for (const [name, element] of Object.entries(requiredElements)) {
      if (!element) {
        missing.push(name);
      }
    }

    if (missing.length > 0) {
      console.warn('缺少以下DOM元素:', missing);
      return false;
    }

    return true;
  }

  /**
   * 获取元素状态信息（用于调试）
   */
  getElementsStatus() {
    const elements = this.getElements();
    const status = {};
    
    for (const [name, element] of Object.entries(elements)) {
      status[name] = {
        exists: !!element,
        id: element?.id || null,
        disabled: element?.disabled || false,
        display: element?.style?.display || 'default'
      };
    }

    return status;
  }

  // ==================== 清理方法 ====================
  
  /**
   * 清理所有DOM状态
   */
  cleanup() {
    this.clearAllVideos();
    this.hideIncomingCall();
    this.hideBeautyPanel();
    this.setIdleState();
    this.showStatus("点击\"发起通话\"开始视频通话");
    console.log("DOM管理器已清理");
  }
}
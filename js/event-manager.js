/**
 * 事件管理器模块
 * 负责绑定和管理所有UI事件
 */

/**
 * 事件管理器类
 */
export class EventManager {
  constructor(domManager) {
    this.isInitialized = false;
    this.domManager = domManager;
  }

  /**
   * 设置DOM管理器引用
   */
  setDOMManager(domManager) {
    this.domManager = domManager;
  }

  /**
   * 初始化所有事件监听器
   */
  init() {
    if (this.isInitialized) {
      console.warn('事件管理器已经初始化过了');
      return;
    }

    if (!this.domManager) {
      console.error('DOM管理器未设置，无法绑定事件');
      return;
    }

    this.bindCallControlEvents();
    this.bindBeautyEvents();
    this.bindSliderEvents();
    
    this.isInitialized = true;
    console.log('事件管理器初始化完成');
  }

  /**
   * 绑定通话控制事件
   */
  bindCallControlEvents() {
    const { callBtn, hangupBtn, acceptBtn, rejectBtn } = this.domManager.getElements();

    if (callBtn) {
      callBtn.addEventListener('click', () => {
        if (window.startCall) {
          window.startCall();
        }
      });
    }

    if (hangupBtn) {
      hangupBtn.addEventListener('click', () => {
        if (window.hangupWithNotify) {
          window.hangupWithNotify();
        }
      });
    }

    if (acceptBtn) {
      acceptBtn.addEventListener('click', () => {
        if (window.acceptCall) {
          window.acceptCall();
        }
      });
    }

    if (rejectBtn) {
      rejectBtn.addEventListener('click', () => {
        if (window.rejectCall) {
          window.rejectCall();
        }
      });
    }
  }

  /**
   * 绑定美颜控制事件
   */
  bindBeautyEvents() {
    const { 
      beautyToggle, 
      beautySettings, 
      beautyClose, 
      beautyReset, 
      beautyPanel 
    } = this.domManager.getElements();

    if (beautyToggle) {
      beautyToggle.addEventListener('click', () => {
        if (window.toggleBeauty) {
          window.toggleBeauty();
        }
      });
    }

    if (beautySettings) {
      beautySettings.addEventListener('click', () => {
        this.domManager.showBeautyPanel();
      });
    }

    if (beautyClose) {
      beautyClose.addEventListener('click', () => {
        this.domManager.hideBeautyPanel();
      });
    }

    if (beautyReset) {
      beautyReset.addEventListener('click', () => {
        if (window.resetBeautyParameters) {
          window.resetBeautyParameters();
        }
      });
    }

    // 点击面板背景关闭设置
    if (beautyPanel) {
      beautyPanel.addEventListener('click', (e) => {
        if (e.target === beautyPanel) {
          this.domManager.hideBeautyPanel();
        }
      });
    }
  }

  /**
   * 绑定美颜参数滑块事件
   */
  bindSliderEvents() {
    const { 
      smoothnessSlider, 
      brightnessSlider, 
      contrastSlider 
    } = this.domManager.getElements();
    
    const sliders = [smoothnessSlider, brightnessSlider, contrastSlider].filter(Boolean);
    
    sliders.forEach((slider, index) => {
      if (!slider) return;
      
      slider.addEventListener('input', (e) => {
        // 更新显示值
        this.domManager.updateSliderDisplay(slider);

        // 更新美颜参数
        if (window.updateBeautyParameters) {
          window.updateBeautyParameters();
        }
      });
    });
  }

  /**
   * 销毁事件监听器（如果需要的话）
   */
  destroy() {
    // 这里可以移除事件监听器，但通常不需要
    // 因为当页面卸载时会自动清理
    this.isInitialized = false;
    console.log('事件管理器已销毁');
  }
}
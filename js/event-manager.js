/**
 * 事件管理器模块
 * 负责绑定和管理所有UI事件
 */

/**
 * 事件管理器类
 */
export class EventManager {
  constructor() {
    this.isInitialized = false;
  }

  /**
   * 初始化所有事件监听器
   */
  init() {
    if (this.isInitialized) {
      console.warn('事件管理器已经初始化过了');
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
    const callBtn = document.getElementById('callBtn');
    const hangupBtn = document.getElementById('hangupBtn');
    const acceptBtn = document.getElementById('acceptBtn');
    const rejectBtn = document.getElementById('rejectBtn');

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
    const beautyToggle = document.getElementById('beautyToggle');
    const beautySettings = document.getElementById('beautySettings');
    const beautyClose = document.getElementById('beautyClose');
    const beautyReset = document.getElementById('beautyReset');
    const beautyPanel = document.getElementById('beautyPanel');

    if (beautyToggle) {
      beautyToggle.addEventListener('click', () => {
        if (window.toggleBeauty) {
          window.toggleBeauty();
        }
      });
    }

    if (beautySettings) {
      beautySettings.addEventListener('click', () => {
        if (beautyPanel) {
          beautyPanel.style.display = 'flex';
        }
      });
    }

    if (beautyClose) {
      beautyClose.addEventListener('click', () => {
        if (beautyPanel) {
          beautyPanel.style.display = 'none';
        }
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
          beautyPanel.style.display = 'none';
        }
      });
    }
  }

  /**
   * 绑定美颜参数滑块事件
   */
  bindSliderEvents() {
    const smoothnessSlider = document.getElementById('smoothnessSlider');
    const brightnessSlider = document.getElementById('brightnessSlider');
    const contrastSlider = document.getElementById('contrastSlider');
    
    const sliders = [smoothnessSlider, brightnessSlider, contrastSlider].filter(Boolean);
    
    sliders.forEach((slider, index) => {
      if (!slider) return;
      
      slider.addEventListener('input', (e) => {
        // 更新显示值
        const valueSpan = slider.parentElement.querySelector('.slider-value');
        if (valueSpan) {
          const displayValue = e.target.value;
          valueSpan.textContent = displayValue + '%';
        }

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
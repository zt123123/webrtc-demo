/**
 * 美颜处理器模块
 * 基于TransformStream的美颜处理器
 * 使用MediaStreamTrackProcessor和MediaStreamTrackGenerator
 * 配合OffscreenCanvas实现直接视频流处理
 */

/**
 * 基于TransformStream的美颜处理器
 */
export class BeautyProcessor {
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
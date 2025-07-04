/**
 * 视觉稿 https://mastergo.com/file/141450324045166?page_id=M&shareId=141450324045166
 * @description 绘制是以视觉稿的矩形框的左上角(0,0)为基准(相当于相对定位)，绘制完以后还需要放到整个画布中，需要加上相对于整个画布偏移量(相当于绝对定位)
 */
const minWidth = 134;
const infoBoxPaddingH = 10;
const infoBoxPaddingV = 8;
const reidFontSize = 16;
const tagFontSize = 12;
const maxTagTxtCount = 4; // 标签最多字数
const tagLeft = 64;
const tagTextTop = 10; // 标签文字的顶部位置
const tagTextSpace = 8; // 标签文字之间的间距
const tagSpace = 4; // 标签之间的间距
const maxTagCount = 2; // 最多显示的标签数量

const infoBoxConfig = {
  // left: 0,
  // top: 0,
  // width: canvasWidth,
  height: 40,
  bgColor: "rgba(40, 216, 105, 0.6)",
  borderRadius: 8,
};

const reidTextConfig = {
  text: "5522",
  font: `500 ${reidFontSize}px PingFang SC`,
  color: "#ffffff",
  lineHeight: 24,
  fontSize: reidFontSize,
  // left: infoBoxPaddingH,
  // top: infoBoxPaddingV,
  textBaseline: "top",
};

const tagConfig = {
  width: 60, // 标签宽度
  height: 24, // 标签高度
  borderWidth: 1, // 标签边框宽度
  borderColor: "#ffffff", // 标签边框颜色
  bgColor: "rgba(0, 167, 111, 0.8)", // 标签背景颜色
  // left: tagLeft, // 标签距离左边缘的距离
  // top: infoBoxPaddingV, // 标签距离上边缘的距离
  radius: 7, // 标签圆角
};

const tagTextConfig = {
  // text: '收银员',
  // text: "普通会员普通会员普通会员普通会员",
  // left: 80,
  // top: 12,
  font: `500 ${tagFontSize}px PingFang SC`,
  fontSize: tagFontSize,
  color: "#ffffff",
  lineHeight: 20,
  textBaseline: "top",
};

const boundingBoxConfig = {
  // left: 0,
  // top: 0,
  borderColor: "rgba(40, 216, 105, 0.8)",
  lineWidth: 3,
};

class DrawBox {
  constructor({
    canvasWidth,
    canvasHeight,
    highQuality = false,
    spread = false,
    debug = false,
  }) {
    this.highQuality = highQuality;
    this.spread = spread;
    this.debug = debug;
    const dpr = this.highQuality ? window.devicePixelRatio : 1;
    this.dpr = dpr;
    const canvas = document.createElement("canvas");
    canvas.style.width = canvasWidth + "px";
    canvas.style.height = canvasHeight + "px";
    this.canvasWidth = canvasWidth;
    this.canvasHeight = canvasHeight;
    canvas.width = canvasWidth * dpr;
    canvas.height = canvasHeight * dpr;
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    // this.ctx = canvas.transferControlToOffscreen().getContext('2d');
    this.ctx.scale(dpr, dpr);
    if (this.debug) {
      document.body.appendChild(canvas);
    }
  }
  onResize() {
    if (this.highQuality) {
      this.dpr = window.devicePixelRatio;
      const dpr = this.dpr;
      this.canvas.width = this.canvasWidth * dpr;
      this.canvas.height = this.canvasHeight * dpr;
      this.ctx.scale(dpr, dpr);
    }
  }
  // 绘制reid与tag容器
  drawInfoBox(bounding) {
    const { x, y, w, h } = bounding;
    this.ctx.beginPath();
    this.ctx.fillStyle = infoBoxConfig.bgColor;
    const tagBoxHeight = this.getTagBoxHeight(bounding);
    this.ctx.roundRect(x, y, w, tagBoxHeight, [
      infoBoxConfig.borderRadius,
      infoBoxConfig.borderRadius,
      0,
      0,
    ]); // 左上角和右上角圆角8
    this.ctx.fill();
    this.ctx.closePath();
  }

  // 绘制reid文本
  drawReidText({ x, y }) {
    this.ctx.beginPath();
    this.ctx.font = reidTextConfig.font;
    this.ctx.fillStyle = reidTextConfig.color;
    this.ctx.textBaseline = reidTextConfig.textBaseline;
    // y坐标需加上字体行高减去字体大小除以2
    this.ctx.fillText(
      reidTextConfig.text,
      x + infoBoxPaddingH,
      y +
        infoBoxPaddingV +
        (reidTextConfig.lineHeight - reidTextConfig.fontSize) / 2
    );
    this.ctx.closePath();
  }

  // 绘制标签容器
  drawTagBox(bounding) {
    const { x, y, roles = [] } = bounding;

    // 左64 上8 宽60，高24，圆角7
    roles.forEach((_, index) => {
      // const colors = ["rgba(0, 167, 111, 0.8)", "rgba(255, 153, 0, 0.8)"];
      // const bgColor = colors[index];

      this.ctx.beginPath();
      // this.ctx.fillStyle = bgColor;
      this.ctx.fillStyle = tagConfig.bgColor;
      this.ctx.strokeStyle = tagConfig.borderColor;
      this.ctx.lineWidth = tagConfig.borderWidth;

      this.ctx.roundRect(
        x + tagLeft + tagConfig.borderWidth / 2,
        y +
          infoBoxPaddingV +
          index * tagConfig.height +
          index * tagSpace +
          tagConfig.borderWidth / 2,
        tagConfig.width - tagConfig.borderWidth,
        tagConfig.height - tagConfig.borderWidth,
        tagConfig.radius
      );
      this.ctx.fill();
      this.ctx.stroke();
      this.ctx.closePath();
    });
  }

  // 绘制标签文本
  drawTagText({ x, y, w, h, roles }) {
    this.ctx.beginPath();
    this.ctx.font = tagTextConfig.font;
    this.ctx.fillStyle = tagTextConfig.color;
    this.ctx.textBaseline = tagTextConfig.textBaseline;

    roles.forEach((item, index) => {
      // 左70，y坐标需加上字体行高减去字体大小除以2
      const text = item.substr(0, maxTagTxtCount);
      const textWidth = this.ctx.measureText(text).width;
      this.ctx.fillText(
        text,
        x + tagLeft + (tagConfig.width - textWidth) / 2,
        y +
          tagTextTop +
          (tagTextConfig.lineHeight - tagTextConfig.fontSize) / 2 +
          index * tagTextConfig.lineHeight +
          tagTextSpace * index
      );
    });

    this.ctx.closePath();
  }

  // 绘制人形框
  drawBoundingBox(bounding) {
    const { x, y, w, h } = bounding;
    this.ctx.beginPath();
    this.ctx.strokeStyle = boundingBoxConfig.borderColor;
    this.ctx.lineWidth = boundingBoxConfig.lineWidth;
    // 有点坑，canvas绘制边框向内外各扩展边框一半宽度 https://blog.csdn.net/wuhen_n/article/details/147761052
    // 上40px，宽134，高264
    const tagBoxHeight = this.getTagBoxHeight(bounding);
    this.ctx.strokeRect(
      x + boundingBoxConfig.lineWidth / 2,
      y + tagBoxHeight + boundingBoxConfig.lineWidth / 2,
      w - boundingBoxConfig.lineWidth,
      h - tagBoxHeight - boundingBoxConfig.lineWidth
    );
    this.ctx.closePath();
  }
  getTagCount(bounding) {
    return bounding.roles.slice(0, maxTagCount).length;
  }
  getTagBoxHeight(bounding) {
    const tagCount = this.getTagCount(bounding);
    return (
      tagConfig.height * tagCount +
      tagSpace * (tagCount - 1) +
      infoBoxPaddingV * 2
    );
  }

  draw(bounding) {
    // console.log("bounding:", bounding);
    // 向外扩散矩形需要校正位置
    const originW = bounding.w;
    const tagBoxHeight = this.getTagBoxHeight(bounding);

    if (this.spread) {
      bounding.y = bounding.y - tagBoxHeight;
      bounding.h = bounding.h + tagBoxHeight;
      if (originW < minWidth) {
        bounding.w = minWidth;
        bounding.x = bounding.x - (minWidth - originW) / 2;
      }
    }

    this.drawInfoBox(bounding);
    this.drawReidText(bounding);
    this.drawTagBox(bounding);
    this.drawTagText(bounding);
    this.drawBoundingBox(bounding);
  }
}

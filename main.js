const ws = new WebSocket("ws://127.0.0.1:8099/reid");
const video = document.getElementById("videoInput");
const inputW = 960;
const inputH = 540;
let drawBox;

function startDraw() {
  setInterval(() => {
    if (!drawBox) return;
    // const canvas = new OffscreenCanvas(inputW, inputH);
    const canvas = document.createElement("canvas");
    canvas.width = inputW;
    canvas.height = inputH;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, inputW, inputH);
    // const bitmapOne = canvas.transferToImageBitmap();
    // canvas.convertToBlob().then(blob => {
    //   const url = URL.createObjectURL(blob);
    //   document.querySelector("#img").src = url;
    // });
    // console.log("bitmapOne:", bitmapOne);
    // const one = document.getElementById("one").getContext("bitmaprenderer");

    // one.transferFromImageBitmap(bitmapOne);
    // console.log("canvas:", canvas);

    const frameData = canvas.toDataURL("image/jpeg", 0.3);
    // console.log(frameData);

    if (ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: "send_image", // 传图片type为send_image
          param: {
            shopId: "12345678",
            cameraNo: "111",
            image: frameData, // 图片base64
          },
        })
      );
    }
  }, 1000 / 4);
}

ws.addEventListener("open", (event) => {
  const { offsetWidth, offsetHeight } = video;
  drawBox = new DrawBox({
    canvasWidth: offsetWidth,
    canvasHeight: offsetHeight,
    highQuality: true,
    spread: true,
    // debug: true,
  });
  startDraw();
});
window.addEventListener("resize", () => {
  if (drawBox) {
    drawBox.onResize();
  }
});
ws.addEventListener("message", (event) => {
  const data = JSON.parse(event.data);
  const reids = data.info.reids;
  const detections = reids;

  const { offsetWidth, offsetHeight } = video;
  if (!drawBox) return;
  drawBox.ctx.clearRect(0, 0, drawBox.canvas.width, drawBox.canvas.height);
  // console.log("reids:", reids);
  if (reids.length === 0) {
    return;
  }

  drawBox.ctx.fillStyle = "rgba(0, 0, 0, 0)";
  drawBox.ctx.strokeStyle = "#ff0000";
  drawBox.ctx.fillRect(
    0,
    0,
    drawBox.canvas.style.width,
    drawBox.canvas.style.height
  );
  detections.forEach((detection) => {
    // console.log("detection:", detection);
    const roleList = ["顾客", "普通会员", "收银员"];
    // 从roles中随机取出 1～2 个角色，返回一个数组
    const roles = roleList
      .sort(() => Math.random() - 0.5)
      .slice(0, Math.floor(Math.random() * 2) + 1);

    const { bbox } = detection;
    const [originX, originY, width, height] = [
      bbox[0],
      bbox[1],
      bbox[2] - bbox[0],
      bbox[3] - bbox[1],
    ];
    const dpr = drawBox.highQuality ? drawBox.dpr : 1;
    const canvasW = drawBox.canvas.width;
    const canvasH = drawBox.canvas.height;
    const x = ((originX / inputW) * canvasW) / dpr;
    const y = ((originY / inputH) * canvasH) / dpr;
    const w = ((width / inputW) * canvasW) / dpr;
    const h = ((height / inputH) * canvasH) / dpr;

    drawBox.draw({ x, y, w, h, roles });
  });
  const img = document.querySelector("#img");
  img.style.width = offsetWidth + "px";
  img.style.height = offsetHeight + "px";
  img.src = drawBox.canvas.toDataURL('image/png', 0.1);
});

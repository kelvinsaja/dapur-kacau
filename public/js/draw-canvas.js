export const DRAW_COLORS = [
  "#1E1B18",
  "#64748B",
  "#CBD5E1",
  "#FFFFFF",
  "#E11D48",
  "#EF4444",
  "#F97316",
  "#FACC15",
  "#FDE68A",
  "#B45309",
  "#5C3317",
  "#84CC16",
  "#22C55E",
  "#15803D",
  "#06B6D4",
  "#38BDF8",
  "#2563EB",
  "#7C3AED",
  "#EC4899",
  "#D946EF"
];

function hexToRgba(hex) {
  let raw = String(hex || "#000000").replace("#", "").trim();
  if (raw.length === 3) {
    raw = raw[0] + raw[0] + raw[1] + raw[1] + raw[2] + raw[2];
  }
  const num = parseInt(raw, 16);
  if (Number.isNaN(num)) {
    return [0, 0, 0, 255];
  }
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255, 255];
}

export class DrawCanvas {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.onFill = typeof options.onFill === "function" ? options.onFill : null;
    this.color = DRAW_COLORS[0];
    this.brushSize = 10;
    this.mode = "brush";
    this.isDrawing = false;
    this.lastPoint = null;
    this.undoStack = [];
    this.maxUndo = 20;

    this.canvas.dataset.tool = this.mode;

    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);

    this.canvas.addEventListener("pointerdown", this._onPointerDown);
    this.canvas.addEventListener("pointermove", this._onPointerMove);
    this.canvas.addEventListener("pointerup", this._onPointerUp);
    this.canvas.addEventListener("pointercancel", this._onPointerUp);

    this.reset();
  }

  get tool() {
    return this.mode;
  }

  _getCanvasPoint(event) {
    const rect = this.canvas.getBoundingClientRect();
    const scaleX = this.canvas.width / rect.width;
    const scaleY = this.canvas.height / rect.height;
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY
    };
  }

  _pushUndoSnapshot() {
    const snapshot = this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height);
    this.undoStack.push(snapshot);
    if (this.undoStack.length > this.maxUndo) {
      this.undoStack.shift();
    }
  }

  _onPointerDown(event) {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    event.preventDefault();
    const point = this._getCanvasPoint(event);
    if (this.mode === "fill") {
      this.floodFill(Math.floor(point.x), Math.floor(point.y));
      return;
    }
    this.canvas.setPointerCapture(event.pointerId);
    this._pushUndoSnapshot();
    this.isDrawing = true;
    this.lastPoint = point;
    this._drawSegment(point, point);
  }

  _onPointerMove(event) {
    if (!this.isDrawing) return;
    event.preventDefault();
    const point = this._getCanvasPoint(event);
    this._drawSegment(this.lastPoint, point);
    this.lastPoint = point;
  }

  _onPointerUp(event) {
    if (!this.isDrawing) return;
    this.isDrawing = false;
    this.lastPoint = null;
    if (this.canvas.hasPointerCapture(event.pointerId)) {
      this.canvas.releasePointerCapture(event.pointerId);
    }
  }

  _drawSegment(from, to) {
    const ctx = this.ctx;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = this.brushSize;
    if (this.mode === "eraser") {
      ctx.globalCompositeOperation = "destination-out";
      ctx.strokeStyle = "rgba(0,0,0,1)";
    } else {
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = this.color;
    }
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.restore();
  }

  floodFill(startX, startY) {
    const width = this.canvas.width;
    const height = this.canvas.height;
    if (startX < 0 || startX >= width || startY < 0 || startY >= height) return;

    const [tr, tg, tb, ta] = hexToRgba(this.color);
    const imageData = this.ctx.getImageData(0, 0, width, height);
    const data = imageData.data;
    const startIdx = startY * width + startX;
    const startOffset = startIdx * 4;
    const sr = data[startOffset];
    const sg = data[startOffset + 1];
    const sb = data[startOffset + 2];
    const sa = data[startOffset + 3];

    if (
      Math.abs(sr - tr) <= 12 &&
      Math.abs(sg - tg) <= 12 &&
      Math.abs(sb - tb) <= 12 &&
      Math.abs(sa - ta) <= 12
    ) {
      return;
    }

    this._pushUndoSnapshot();

    const tolerance = 36;
    const visited = new Uint8Array(width * height);
    const stack = new Int32Array(width * height);
    let sp = 0;

    visited[startIdx] = 1;
    stack[sp++] = startIdx;

    while (sp > 0) {
      const idx = stack[--sp];
      const offset = idx * 4;
      data[offset] = tr;
      data[offset + 1] = tg;
      data[offset + 2] = tb;
      data[offset + 3] = ta;

      const x = idx % width;
      const y = (idx - x) / width;

      if (x > 0) {
        const nIdx = idx - 1;
        if (!visited[nIdx]) {
          const nOff = nIdx * 4;
          if (
            Math.abs(data[nOff] - sr) <= tolerance &&
            Math.abs(data[nOff + 1] - sg) <= tolerance &&
            Math.abs(data[nOff + 2] - sb) <= tolerance &&
            Math.abs(data[nOff + 3] - sa) <= tolerance
          ) {
            visited[nIdx] = 1;
            stack[sp++] = nIdx;
          }
        }
      }

      if (x + 1 < width) {
        const nIdx = idx + 1;
        if (!visited[nIdx]) {
          const nOff = nIdx * 4;
          if (
            Math.abs(data[nOff] - sr) <= tolerance &&
            Math.abs(data[nOff + 1] - sg) <= tolerance &&
            Math.abs(data[nOff + 2] - sb) <= tolerance &&
            Math.abs(data[nOff + 3] - sa) <= tolerance
          ) {
            visited[nIdx] = 1;
            stack[sp++] = nIdx;
          }
        }
      }

      if (y > 0) {
        const nIdx = idx - width;
        if (!visited[nIdx]) {
          const nOff = nIdx * 4;
          if (
            Math.abs(data[nOff] - sr) <= tolerance &&
            Math.abs(data[nOff + 1] - sg) <= tolerance &&
            Math.abs(data[nOff + 2] - sb) <= tolerance &&
            Math.abs(data[nOff + 3] - sa) <= tolerance
          ) {
            visited[nIdx] = 1;
            stack[sp++] = nIdx;
          }
        }
      }

      if (y + 1 < height) {
        const nIdx = idx + width;
        if (!visited[nIdx]) {
          const nOff = nIdx * 4;
          if (
            Math.abs(data[nOff] - sr) <= tolerance &&
            Math.abs(data[nOff + 1] - sg) <= tolerance &&
            Math.abs(data[nOff + 2] - sb) <= tolerance &&
            Math.abs(data[nOff + 3] - sa) <= tolerance
          ) {
            visited[nIdx] = 1;
            stack[sp++] = nIdx;
          }
        }
      }
    }

    this.ctx.putImageData(imageData, 0, 0);
    if (this.onFill) {
      this.onFill();
    }
  }

  setColor(color) {
    this.color = color;
    if (this.mode === "eraser") {
      this.setTool("brush");
    }
  }

  setBrushSize(size) {
    this.brushSize = Number(size) || 10;
  }

  setTool(mode) {
    if (mode === "eraser" || mode === "fill" || mode === "brush") {
      this.mode = mode;
    } else {
      this.mode = "brush";
    }
    this.canvas.dataset.tool = this.mode;
  }

  setMode(mode) {
    this.setTool(mode);
  }

  undo() {
    if (this.undoStack.length === 0) return;
    const previous = this.undoStack.pop();
    this.ctx.putImageData(previous, 0, 0);
  }

  clear() {
    this._pushUndoSnapshot();
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  reset() {
    this.undoStack = [];
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  exportDataUrl() {
    return this.canvas.toDataURL("image/png");
  }
}

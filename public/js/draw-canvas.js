export const DRAW_COLORS = [
  "#2A1E17",
  "#E85D3F",
  "#F4B942",
  "#2F8F6B",
  "#2B7DE9",
  "#9B51E0",
  "#F279A6",
  "#FFFFFF"
];

export class DrawCanvas {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.color = DRAW_COLORS[0];
    this.brushSize = 10;
    this.mode = "brush";
    this.isDrawing = false;
    this.lastPoint = null;
    this.undoStack = [];
    this.maxUndo = 20;

    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);

    this.canvas.addEventListener("pointerdown", this._onPointerDown);
    this.canvas.addEventListener("pointermove", this._onPointerMove);
    this.canvas.addEventListener("pointerup", this._onPointerUp);
    this.canvas.addEventListener("pointercancel", this._onPointerUp);

    this.reset();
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
    this.canvas.setPointerCapture(event.pointerId);
    this._pushUndoSnapshot();
    this.isDrawing = true;
    const point = this._getCanvasPoint(event);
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

  setColor(color) {
    this.color = color;
    this.mode = "brush";
  }

  setBrushSize(size) {
    this.brushSize = Number(size) || 10;
  }

  setMode(mode) {
    this.mode = mode === "eraser" ? "eraser" : "brush";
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

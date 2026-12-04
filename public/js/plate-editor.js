function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function applyStickerStyle(el, item) {
  el.style.left = `${(item.x * 100).toFixed(2)}%`;
  el.style.top = `${(item.y * 100).toFixed(2)}%`;
  el.style.zIndex = String(item.zIndex);
  el.style.transform = `translate(-50%, -50%) scale(${item.scale}) rotate(${item.rotation}deg)`;
}

export function renderPlatePreview(container, dish, ingredientMap) {
  container.innerHTML = "";
  container.classList.add("plate-stage", "preview-plate");

  const sorted = [...(dish?.items || [])].sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));
  for (const item of sorted) {
    const ingredient = ingredientMap.get(item.ingredientId);
    if (!ingredient) continue;

    const sticker = document.createElement("div");
    sticker.className = "plate-sticker";
    applyStickerStyle(sticker, item);

    const img = document.createElement("img");
    img.src = ingredient.imageData;
    img.alt = ingredient.prompt;
    img.width = 120;
    img.height = 120;
    sticker.appendChild(img);
    container.appendChild(sticker);
  }
}

export class PlateEditor {
  constructor(stageEl, options = {}) {
    this.stageEl = stageEl;
    this.onSelectionChange = typeof options.onSelectionChange === "function" ? options.onSelectionChange : null;
    this.ingredientMap = new Map();
    this.items = [];
    this.selectedUid = null;
    this.uidCounter = 0;
    this.dragState = null;

    this._onStagePointerDown = this._onStagePointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);

    this.stageEl.addEventListener("pointerdown", this._onStagePointerDown);
    window.addEventListener("pointermove", this._onPointerMove);
    window.addEventListener("pointerup", this._onPointerUp);
    window.addEventListener("pointercancel", this._onPointerUp);
  }

  setIngredients(ingredients) {
    this.ingredientMap = new Map((ingredients || []).map((ing) => [ing.id, ing]));
    this.render();
  }

  reset() {
    this.items = [];
    this.selectedUid = null;
    this.dragState = null;
    this.render();
    this._emitSelection();
  }

  addIngredient(ingredientId) {
    if (!this.ingredientMap.has(ingredientId)) return false;
    if (this.items.length >= 12) return false;

    this.uidCounter += 1;
    const angle = (this.uidCounter - 1) * 2.39996;
    const radius = this.items.length === 0 ? 0 : 0.14;
    const maxZ = this.items.reduce((acc, item) => Math.max(acc, item.zIndex), 0);
    const newItem = {
      uid: `st-${this.uidCounter}`,
      ingredientId,
      x: clamp(0.5 + Math.cos(angle) * radius, 0.18, 0.82),
      y: clamp(0.5 + Math.sin(angle) * radius, 0.18, 0.82),
      scale: 1,
      rotation: 0,
      zIndex: maxZ + 1
    };

    this.items.push(newItem);
    this.selectedUid = newItem.uid;
    this.render();
    this._emitSelection();
    return true;
  }

  getSelectedItem() {
    return this.items.find((item) => item.uid === this.selectedUid) || null;
  }

  adjustScale(delta) {
    const item = this.getSelectedItem();
    if (!item) return;
    item.scale = Number(clamp(item.scale + delta, 0.3, 2.0).toFixed(2));
    this.render();
  }

  adjustRotation(delta) {
    const item = this.getSelectedItem();
    if (!item) return;
    let next = item.rotation + delta;
    if (next > 180) next -= 360;
    if (next < -180) next += 360;
    item.rotation = Math.round(next);
    this.render();
  }

  adjustLayer(direction) {
    const item = this.getSelectedItem();
    if (!item) return;
    if (direction > 0) {
      const maxZ = this.items.reduce((acc, cur) => Math.max(acc, cur.zIndex), 1);
      item.zIndex = Math.min(100, maxZ + 1);
    } else {
      const minZ = this.items.reduce((acc, cur) => Math.min(acc, cur.zIndex), 1);
      item.zIndex = Math.max(1, minZ - 1);
    }
    this.render();
  }

  deleteSelected() {
    if (!this.selectedUid) return;
    this.items = this.items.filter((item) => item.uid !== this.selectedUid);
    this.selectedUid = null;
    this.render();
    this._emitSelection();
  }

  exportItems() {
    return this.items.map((item) => ({
      ingredientId: item.ingredientId,
      x: Number(item.x.toFixed(4)),
      y: Number(item.y.toFixed(4)),
      scale: item.scale,
      rotation: item.rotation,
      zIndex: item.zIndex
    }));
  }

  _emitSelection() {
    if (!this.onSelectionChange) return;
    const item = this.getSelectedItem();
    const ingredient = item ? this.ingredientMap.get(item.ingredientId) : null;
    this.onSelectionChange(item, ingredient);
  }

  _onStagePointerDown(event) {
    const stickerEl = event.target.closest(".plate-sticker");
    if (!stickerEl || !this.stageEl.contains(stickerEl)) {
      this.selectedUid = null;
      this.render();
      this._emitSelection();
      return;
    }

    event.preventDefault();
    const uid = stickerEl.dataset.uid;
    const item = this.items.find((entry) => entry.uid === uid);
    if (!item) return;

    this.selectedUid = uid;
    const rect = this.stageEl.getBoundingClientRect();
    const pointerX = (event.clientX - rect.left) / rect.width;
    const pointerY = (event.clientY - rect.top) / rect.height;

    this.dragState = {
      uid,
      pointerId: event.pointerId,
      offsetX: item.x - pointerX,
      offsetY: item.y - pointerY
    };

    this.render();
    this._emitSelection();
  }

  _onPointerMove(event) {
    if (!this.dragState || event.pointerId !== this.dragState.pointerId) return;
    const item = this.items.find((entry) => entry.uid === this.dragState.uid);
    if (!item) return;

    const rect = this.stageEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const pointerX = (event.clientX - rect.left) / rect.width;
    const pointerY = (event.clientY - rect.top) / rect.height;
    item.x = clamp(pointerX + this.dragState.offsetX, 0.05, 0.95);
    item.y = clamp(pointerY + this.dragState.offsetY, 0.05, 0.95);

    const stickerEl = this.stageEl.querySelector(`[data-uid="${item.uid}"]`);
    if (stickerEl) {
      applyStickerStyle(stickerEl, item);
    }
  }

  _onPointerUp(event) {
    if (!this.dragState || event.pointerId !== this.dragState.pointerId) return;
    this.dragState = null;
  }

  render() {
    this.stageEl.innerHTML = "";
    const sorted = [...this.items].sort((a, b) => a.zIndex - b.zIndex);
    for (const item of sorted) {
      const ingredient = this.ingredientMap.get(item.ingredientId);
      if (!ingredient) continue;

      const sticker = document.createElement("div");
      sticker.className = "plate-sticker";
      if (item.uid === this.selectedUid) {
        sticker.classList.add("selected");
      }
      sticker.dataset.uid = item.uid;
      applyStickerStyle(sticker, item);

      const img = document.createElement("img");
      img.src = ingredient.imageData;
      img.alt = ingredient.prompt;
      img.width = 120;
      img.height = 120;
      sticker.appendChild(img);
      this.stageEl.appendChild(sticker);
    }
  }
}

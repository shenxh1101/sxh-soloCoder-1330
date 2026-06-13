class DrawingCanvas {
  constructor(canvasId) {
    this.canvas = document.getElementById(canvasId);
    this.ctx = this.canvas.getContext('2d');
    this.isDrawing = false;
    this.currentTool = 'brush';
    this.brushSize = 5;
    this.currentColor = '#000000';
    this.lastX = 0;
    this.lastY = 0;
    this.isDrawer = false;
    this.onDrawCallback = null;
    this.onUndoCallback = null;
    this.onClearCallback = null;
    this.strokes = [];
    this.currentStroke = null;

    this.init();
  }

  init() {
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    this.ctx.fillStyle = '#ffffff';
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    this.canvas.addEventListener('mousedown', (e) => this.startDrawing(e));
    this.canvas.addEventListener('mousemove', (e) => this.draw(e));
    this.canvas.addEventListener('mouseup', () => this.stopDrawing());
    this.canvas.addEventListener('mouseout', () => this.stopDrawing());

    this.canvas.addEventListener('touchstart', (e) => {
      e.preventDefault();
      const touch = e.touches[0];
      const mouseEvent = this.touchToMouse(touch);
      this.startDrawing(mouseEvent);
    });

    this.canvas.addEventListener('touchmove', (e) => {
      e.preventDefault();
      const touch = e.touches[0];
      const mouseEvent = this.touchToMouse(touch);
      this.draw(mouseEvent);
    });

    this.canvas.addEventListener('touchend', (e) => {
      e.preventDefault();
      this.stopDrawing();
    });
  }

  touchToMouse(touch) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      clientX: touch.clientX,
      clientY: touch.clientY,
      offsetX: touch.clientX - rect.left,
      offsetY: touch.clientY - rect.top
    };
  }

  setIsDrawer(isDrawer) {
    this.isDrawer = isDrawer;
    this.canvas.style.cursor = isDrawer ? 'crosshair' : 'default';
  }

  setTool(tool) {
    this.currentTool = tool;
  }

  setBrushSize(size) {
    this.brushSize = parseInt(size);
  }

  setColor(color) {
    this.currentColor = color;
  }

  startDrawing(e) {
    if (!this.isDrawer) return;
    
    this.isDrawing = true;
    const coords = this.getCanvasCoords(e);
    this.lastX = coords.x;
    this.lastY = coords.y;

    this.currentStroke = {
      tool: this.currentTool,
      color: this.currentTool === 'eraser' ? '#ffffff' : this.currentColor,
      size: this.brushSize,
      points: [{ x: this.lastX, y: this.lastY }]
    };
  }

  draw(e) {
    if (!this.isDrawing || !this.isDrawer) return;

    const coords = this.getCanvasCoords(e);
    const currentX = coords.x;
    const currentY = coords.y;

    this.ctx.beginPath();
    this.ctx.moveTo(this.lastX, this.lastY);
    this.ctx.lineTo(currentX, currentY);
    this.ctx.strokeStyle = this.currentTool === 'eraser' ? '#ffffff' : this.currentColor;
    this.ctx.lineWidth = this.brushSize;
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    this.ctx.stroke();

    if (this.currentStroke) {
      this.currentStroke.points.push({ x: currentX, y: currentY });
    }

    if (this.onDrawCallback) {
      this.onDrawCallback({
        type: 'draw_segment',
        tool: this.currentTool,
        color: this.currentTool === 'eraser' ? '#ffffff' : this.currentColor,
        size: this.brushSize,
        fromX: this.lastX,
        fromY: this.lastY,
        toX: currentX,
        toY: currentY
      });
    }

    this.lastX = currentX;
    this.lastY = currentY;
  }

  stopDrawing() {
    if (this.isDrawing && this.currentStroke) {
      this.strokes.push(this.currentStroke);
      
      if (this.onDrawCallback) {
        this.onDrawCallback({
          type: 'stroke_complete',
          stroke: this.currentStroke
        });
      }
    }
    
    this.isDrawing = false;
    this.currentStroke = null;
  }

  getCanvasCoords(e) {
    const rect = this.canvas.getBoundingClientRect();
    const scaleX = this.canvas.width / rect.width;
    const scaleY = this.canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY
    };
  }

  drawSegment(data) {
    this.ctx.beginPath();
    this.ctx.moveTo(data.fromX, data.fromY);
    this.ctx.lineTo(data.toX, data.toY);
    this.ctx.strokeStyle = data.color;
    this.ctx.lineWidth = data.size;
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    this.ctx.stroke();
  }

  drawStroke(stroke) {
    if (!stroke.points || stroke.points.length < 2) return;
    
    this.ctx.beginPath();
    this.ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
    
    for (let i = 1; i < stroke.points.length; i++) {
      this.ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
    }
    
    this.ctx.strokeStyle = stroke.color;
    this.ctx.lineWidth = stroke.size;
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    this.ctx.stroke();
  }

  undo() {
    if (this.strokes.length === 0) return false;
    
    this.strokes.pop();
    this.redraw();
    
    if (this.onUndoCallback) {
      this.onUndoCallback();
    }
    
    return true;
  }

  clear() {
    this.strokes = [];
    this.ctx.fillStyle = '#ffffff';
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    
    if (this.onClearCallback) {
      this.onClearCallback();
    }
  }

  redraw() {
    this.ctx.fillStyle = '#ffffff';
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    
    for (const stroke of this.strokes) {
      this.drawStroke(stroke);
    }
  }

  loadDrawings(drawings) {
    this.strokes = [];
    this.ctx.fillStyle = '#ffffff';
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    
    for (const data of drawings) {
      if (data.type === 'stroke_complete') {
        this.strokes.push(data.stroke);
        this.drawStroke(data.stroke);
      } else if (data.type === 'draw_segment') {
        this.drawSegment(data);
      } else if (data.stroke) {
        this.strokes.push(data.stroke);
        this.drawStroke(data.stroke);
      }
    }
  }

  setOnDrawCallback(callback) {
    this.onDrawCallback = callback;
  }

  setOnUndoCallback(callback) {
    this.onUndoCallback = callback;
  }

  setOnClearCallback(callback) {
    this.onClearCallback = callback;
  }
}

import { useEffect, useMemo, useRef, useState } from "react";

type UploadResponse = {
  id: string;
  contentType: string;
  storedPath: string;
  imageUrl?: string;
  srcUrl?: string;
  dataUrl?: string;
};

type StoredImage = {
  id: string;
  originalFileName: string;
  contentType: string;
  uploadedAtUtc: string;
  srcUrl: string;
  dataUrl: string;
};

type DisplaySize = {
  width: number;
  height: number;
};

type Crop = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type CropDisplay = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type Resize = {
  width: number;
  height: number;
  lockAspect: boolean;
};

type DragState = {
  mode: "move" | "resize";
  handle?: "nw" | "ne" | "sw" | "se";
  startX: number;
  startY: number;
  startCrop: CropDisplay;
};

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:5201";

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [imageElement, setImageElement] = useState<HTMLImageElement | null>(null);
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [rotation, setRotation] = useState(0);
  const [crop, setCrop] = useState<Crop>({ x: 0, y: 0, width: 0, height: 0 });
  const [cropDisplay, setCropDisplay] = useState<CropDisplay>({
    x: 0,
    y: 0,
    width: 0,
    height: 0
  });
  const [displaySize, setDisplaySize] = useState<DisplaySize>({
    width: 0,
    height: 0
  });
  const [resize, setResize] = useState<Resize>({ width: 0, height: 0, lockAspect: true });
  const [quality, setQuality] = useState(0.82);
  const [path, setPath] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [uploadResult, setUploadResult] = useState<UploadResponse | null>(null);
  const [storedImages, setStoredImages] = useState<StoredImage[]>([]);
  const [isLoadingStoredImages, setIsLoadingStoredImages] = useState(false);
  const [fetchId, setFetchId] = useState("");
  const [fetchedImage, setFetchedImage] = useState<string | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const prevDisplayRef = useRef<DisplaySize | null>(null);
  const [shape, setShape] = useState<"rect" | "circle">("rect");
  const [activeTool, setActiveTool] = useState<"crop" | "resize" | "rotate">("crop");

  const canUpload = Boolean(imageElement);
  const hasImage = Boolean(imageElement);
  const query = new URLSearchParams(window.location.search);
  const retrieveByIdParam = query.get("retrieveById") === "true";
  const idParam = query.get("id") ?? query.get("ids");
  const [retrieveByIdConfig, setRetrieveByIdConfig] = useState(false);
  const showRetrieveBar = (retrieveByIdParam || retrieveByIdConfig) && !idParam;

  const loadStoredImages = async (folder: string) => {
    setIsLoadingStoredImages(true);
    try {
      const params = new URLSearchParams();
      if (folder.trim()) {
        params.append("path", folder.trim());
      }
      const response = await fetch(
        `${API_BASE}/api/images${params.toString() ? `?${params.toString()}` : ""}`
      );
      if (!response.ok) {
        setStoredImages([]);
        return;
      }
      const data = (await response.json()) as StoredImage[];
      setStoredImages(Array.isArray(data) ? data : []);
    } catch {
      setStoredImages([]);
    } finally {
      setIsLoadingStoredImages(false);
    }
  };

  useEffect(() => {
    if (!imageElement) {
      return;
    }

    const fullCrop = {
      x: 0,
      y: 0,
      width: imageElement.naturalWidth,
      height: imageElement.naturalHeight
    };

    setCrop(fullCrop);
    setResize({
      width: imageElement.naturalWidth,
      height: imageElement.naturalHeight,
      lockAspect: true
    });
  }, [imageElement]);

  useEffect(() => {
    if (!imageElement || displaySize.width === 0 || displaySize.height === 0) {
      return;
    }
    if (shape !== "circle") {
      return;
    }

    const size = Math.min(
      cropDisplay.width || displaySize.width,
      cropDisplay.height || displaySize.height
    );
    const clampedSize = Math.max(20, Math.min(size, displaySize.width, displaySize.height));
    const nextX = clamp(cropDisplay.x, 0, displaySize.width - clampedSize);
    const nextY = clamp(cropDisplay.y, 0, displaySize.height - clampedSize);
    setCropDisplay({
      x: nextX,
      y: nextY,
      width: clampedSize,
      height: clampedSize
    });
  }, [shape, imageElement, displaySize, cropDisplay.x, cropDisplay.y, cropDisplay.width, cropDisplay.height]);

  useEffect(() => {
    if (!resize.lockAspect || crop.width <= 0 || crop.height <= 0) {
      return;
    }

    const aspect = crop.width / crop.height;
    setResize((prev) => ({
      ...prev,
      height: Math.max(1, Math.round(prev.width / aspect))
    }));
  }, [crop.width, crop.height, resize.lockAspect]);



  useEffect(() => {
    if (!imageElement || displaySize.width === 0 || displaySize.height === 0) {
      return;
    }

    const scaleX = imageElement.naturalWidth / displaySize.width;
    const scaleY = imageElement.naturalHeight / displaySize.height;

    setCrop({
      x: Math.round(cropDisplay.x * scaleX),
      y: Math.round(cropDisplay.y * scaleY),
      width: Math.round(cropDisplay.width * scaleX),
      height: Math.round(cropDisplay.height * scaleY)
    });
  }, [cropDisplay, displaySize, imageElement]);

  const drawPreviewCanvas = () => {
    if (!imageElement || !canvasRef.current) {
      return;
    }

    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }

    const cropMaxX = imageElement.naturalWidth;
    const cropMaxY = imageElement.naturalHeight;
    const safeCrop = {
      x: clamp(crop.x, 0, cropMaxX - 1),
      y: clamp(crop.y, 0, cropMaxY - 1),
      width: clamp(crop.width, 1, cropMaxX - crop.x),
      height: clamp(crop.height, 1, cropMaxY - crop.y)
    };

    const outputWidth = Math.max(1, Math.round(resize.width));
    const outputHeight = Math.max(1, Math.round(resize.height));

    const angle = ((rotation % 360) + 360) % 360;
    const rad = (angle * Math.PI) / 180;
    const canvasWidth = angle % 180 === 0 ? outputWidth : outputHeight;
    const canvasHeight = angle % 180 === 0 ? outputHeight : outputWidth;

    canvas.width = canvasWidth;
    canvas.height = canvasHeight;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    if (shape === "circle") {
      ctx.beginPath();
      ctx.ellipse(0, 0, outputWidth / 2, outputHeight / 2, 0, 0, Math.PI * 2);
      ctx.clip();
    }
    ctx.rotate(rad);
    ctx.drawImage(
      imageElement,
      safeCrop.x,
      safeCrop.y,
      safeCrop.width,
      safeCrop.height,
      -outputWidth / 2,
      -outputHeight / 2,
      outputWidth,
      outputHeight
    );
    ctx.restore();
  };

  useEffect(() => {
    if (!imageElement) {
      return;
    }
    requestAnimationFrame(drawPreviewCanvas);
  }, [imageElement]);


  useEffect(() => {
    let cancelled = false;
    const loadConfig = async () => {
      try {
        const response = await fetch(`${API_BASE}/api/config`);
        if (!response.ok) {
          return;
        }
        const data = (await response.json()) as { retrieveById?: boolean };
        if (!cancelled) {
          setRetrieveByIdConfig(Boolean(data.retrieveById));
        }
      } catch {
        // Ignore: config is optional.
      }
    };

    loadConfig();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (hasImage) {
      return;
    }
    const timer = window.setTimeout(() => {
      loadStoredImages(path);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [path, hasImage]);

  useEffect(() => {
    if (!imageElement) {
      return;
    }
    requestAnimationFrame(drawPreviewCanvas);
  }, [rotation]);

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    handleSelectedFile(file);
  };

  const handleSelectedFile = (file: File | null) => {
    setSelectedFile(file);
    setUploadResult(null);
    setFetchedImage(null);
    setStatus(null);
    

    if (!file) {
      setImageElement(null);
      setImageSrc(null);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      setImageSrc(result);
      const img = new Image();
      img.onload = () => {
        setImageElement(img);
        setRotation(0);
        requestAnimationFrame(drawPreviewCanvas);
      };
      img.src = result;
    };
    reader.readAsDataURL(file);
  };

  const resetToLoad = () => {
    setSelectedFile(null);
    setImageElement(null);
    setImageSrc(null);
    setRotation(0);
    setStatus(null);
    setUploadResult(null);
    setFetchedImage(null);
    setFetchId("");
  };

  const updateResize = (partial: Partial<Resize>) => {
    if (!imageElement) {
      return;
    }

    setResize((prev) => {
      const next = { ...prev, ...partial };
      const aspect = crop.width > 0 ? crop.width / crop.height : 1;

      if (shape === "circle") {
        next.lockAspect = true;
        if (partial.width !== undefined) {
          next.height = Math.max(1, Math.round(partial.width));
        } else if (partial.height !== undefined) {
          next.width = Math.max(1, Math.round(partial.height));
        }
        next.width = Math.max(1, Math.round(next.width));
        next.height = Math.max(1, Math.round(next.width));
      } else if (next.lockAspect) {
        if (partial.width !== undefined) {
          next.height = Math.max(1, Math.round(next.width / aspect));
        } else if (partial.height !== undefined) {
          next.width = Math.max(1, Math.round(next.height * aspect));
        }
      }

      return {
        width: Math.max(1, Math.round(next.width)),
        height: Math.max(1, Math.round(next.height)),
        lockAspect: next.lockAspect
      };
    });
  };

  const applyEdits = () => {
    requestAnimationFrame(drawPreviewCanvas);
  };

  const resetCrop = () => {
    if (!imageElement || displaySize.width === 0 || displaySize.height === 0) {
      return;
    }
    
    setCropDisplay({
      x: 0,
      y: 0,
      width: displaySize.width,
      height: displaySize.height
    });
  };

  const centerSquareCrop = () => {
    if (!imageElement || displaySize.width === 0 || displaySize.height === 0) {
      return;
    }
    const size = Math.min(displaySize.width, displaySize.height);
    const x = Math.round((displaySize.width - size) / 2);
    const y = Math.round((displaySize.height - size) / 2);
    
    setCropDisplay({ x, y, width: size, height: size });
  };

  const updateDisplaySize = () => {
    if (!imgRef.current || !imageElement) {
      return;
    }

    const rect = imgRef.current.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    const previous = prevDisplayRef.current;
    prevDisplayRef.current = { width, height };
    setDisplaySize({ width, height });

    setCropDisplay((prev) => {
      if (!previous || prev.width === 0 || prev.height === 0) {
        return { x: 0, y: 0, width, height };
      }
      const scaleX = width / previous.width;
      const scaleY = height / previous.height;
      const nextWidth = Math.max(1, Math.round(prev.width * scaleX));
      const nextHeight = Math.max(1, Math.round(prev.height * scaleY));
      const nextX = clamp(Math.round(prev.x * scaleX), 0, width - nextWidth);
      const nextY = clamp(Math.round(prev.y * scaleY), 0, height - nextHeight);
      return {
        x: nextX,
        y: nextY,
        width: nextWidth,
        height: nextHeight
      };
    });
  };

  const handleImageLoad = () => {
    requestAnimationFrame(updateDisplaySize);
  };

  useEffect(() => {
    const onResize = () => updateDisplaySize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [imageElement]);

  useEffect(() => {
    if (!imgRef.current) {
      return;
    }

    const observer = new ResizeObserver(() => updateDisplaySize());
    observer.observe(imgRef.current);
    return () => observer.disconnect();
  }, [imageElement]);

  const startDrag = (
    event: React.PointerEvent<HTMLDivElement>,
    mode: "move" | "resize",
    handle?: "nw" | "ne" | "sw" | "se"
  ) => {
    if (!displaySize.width || !displaySize.height) {
      return;
    }
    event.preventDefault();
    
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      mode,
      handle,
      startX: event.clientX,
      startY: event.clientY,
      startCrop: { ...cropDisplay }
    };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state) {
      return;
    }

    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    const minSize = 20;

    if (state.mode === "move") {
      const nextX = clamp(
        state.startCrop.x + dx,
        0,
        displaySize.width - state.startCrop.width
      );
      const nextY = clamp(
        state.startCrop.y + dy,
        0,
        displaySize.height - state.startCrop.height
      );
      setCropDisplay((prev) => ({ ...prev, x: nextX, y: nextY }));
      return;
    }

    const handle = state.handle ?? "se";
    let nextX = state.startCrop.x;
    let nextY = state.startCrop.y;
    let nextWidth = state.startCrop.width;
    let nextHeight = state.startCrop.height;

    if (handle.includes("e")) {
      nextWidth = state.startCrop.width + dx;
    }
    if (handle.includes("s")) {
      nextHeight = state.startCrop.height + dy;
    }
    if (handle.includes("w")) {
      nextWidth = state.startCrop.width - dx;
      nextX = state.startCrop.x + dx;
    }
    if (handle.includes("n")) {
      nextHeight = state.startCrop.height - dy;
      nextY = state.startCrop.y + dy;
    }

    if (shape === "circle") {
      const size = Math.max(nextWidth, nextHeight);
      nextWidth = size;
      nextHeight = size;
    }

    nextWidth = clamp(nextWidth, minSize, displaySize.width);
    nextHeight = clamp(nextHeight, minSize, displaySize.height);

    nextX = clamp(nextX, 0, displaySize.width - nextWidth);
    nextY = clamp(nextY, 0, displaySize.height - nextHeight);

    setCropDisplay({
      x: nextX,
      y: nextY,
      width: nextWidth,
      height: nextHeight
    });
  };

  const stopDrag = () => {
    dragRef.current = null;
  };

  const handleUpload = async () => {
    if (!canvasRef.current) {
      return;
    }

    setStatus("Uploading...");
    setUploadResult(null);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvasRef.current?.toBlob(
        (created) => {
          if (created) {
            resolve(created);
          } else {
            reject(new Error("Failed to create image blob."));
          }
        },
        "image/webp",
        quality
      );
    });

    const filename = selectedFile?.name?.replace(/\.[^/.]+$/, "") ?? "edited";
    const editedFile = new File([blob], `${filename}.webp`, { type: blob.type });

    const formData = new FormData();
    formData.append("file", editedFile);
    if (path.trim()) {
      formData.append("path", path.trim());
    }

    try {
      const response = await fetch(`${API_BASE}/api/images`, {
        method: "POST",
        body: formData
      });

      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || "Upload failed");
      }

      const payload = (await response.json()) as UploadResponse;
      setUploadResult(payload);
      setFetchId(payload.id);
      setStatus("Upload complete.");
      void loadStoredImages(path);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Upload failed.");
    }
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragOver(false);
    const file = event.dataTransfer.files?.[0] ?? null;
    handleSelectedFile(file);
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleFetch = async () => {
    if (!fetchId.trim()) {
      setStatus("Enter an image ID first.");
      return;
    }

    setStatus("Fetching image...");
    setFetchedImage(null);

    const params = new URLSearchParams();
    if (path.trim()) {
      params.append("path", path.trim());
    }

    const url = `${API_BASE}/api/images/${fetchId.trim()}${
      params.toString() ? `?${params.toString()}` : ""
    }`;

    try {
      const response = await fetch(url);
      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || "Fetch failed");
      }

      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      setFetchedImage(objectUrl);
      setStatus("Image loaded.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Fetch failed.");
    }
  };

  const editSummary = useMemo(() => {
    if (!selectedFile) {
      return "No file selected.";
    }

    return `${selectedFile.name} · crop ${crop.width}x${crop.height} @ (${crop.x},${crop.y}) · resize ${resize.width}x${resize.height} · rotate ${rotation}° · webp q=${quality.toFixed(2)}`;
  }, [selectedFile, crop, resize, rotation, quality]);

  const editorInner = imageSrc ? (
    <>
      <img ref={imgRef} src={imageSrc} onLoad={handleImageLoad} alt="Editable" />
      <div className="crop-overlay">
        <div
          className={`crop-box ${shape === "circle" ? "crop-circle" : ""}`}
          style={{
            left: cropDisplay.x,
            top: cropDisplay.y,
            width: cropDisplay.width,
            height: cropDisplay.height
          }}
          onPointerDown={(event) => startDrag(event, "move")}
          onPointerMove={handlePointerMove}
          onPointerUp={stopDrag}
          onPointerLeave={stopDrag}
        >
          <div
            className="crop-handle handle-nw"
            onPointerDown={(event) => {
              event.stopPropagation();
              startDrag(event, "resize", "nw");
            }}
          />
          <div
            className="crop-handle handle-ne"
            onPointerDown={(event) => {
              event.stopPropagation();
              startDrag(event, "resize", "ne");
            }}
          />
          <div
            className="crop-handle handle-sw"
            onPointerDown={(event) => {
              event.stopPropagation();
              startDrag(event, "resize", "sw");
            }}
          />
          <div
            className="crop-handle handle-se"
            onPointerDown={(event) => {
              event.stopPropagation();
              startDrag(event, "resize", "se");
            }}
          />
        </div>
        <div className="crop-mask top" style={{ height: cropDisplay.y }} />
        <div
          className="crop-mask left"
          style={{
            top: cropDisplay.y,
            height: cropDisplay.height,
            width: cropDisplay.x
          }}
        />
        <div
          className="crop-mask right"
          style={{
            top: cropDisplay.y,
            height: cropDisplay.height,
            left: cropDisplay.x + cropDisplay.width,
            right: 0
          }}
        />
        <div
          className="crop-mask bottom"
          style={{
            top: cropDisplay.y + cropDisplay.height
          }}
        />
      </div>
    </>
  ) : (
    <div className="status">Select an image to enable cropping.</div>
  );

  const cropButtons = (
    <>
      <h2>Crop (Drag to Move, Handle to Resize)</h2>
      <div className="actions toolbar">
        <button
          type="button"
          className={shape === "rect" ? "" : "secondary"}
          onClick={() => {
            setShape("rect");
          }}
          disabled={!imageElement}
        >
          Rectangle
        </button>
        <button
          type="button"
          className={shape === "circle" ? "" : "secondary"}
          onClick={() => {
            setShape("circle");
            if (displaySize.width > 0 && displaySize.height > 0) {
              const size = Math.min(displaySize.width, displaySize.height);
              const x = Math.round((displaySize.width - size) / 2);
              const y = Math.round((displaySize.height - size) / 2);
              setCropDisplay({ x, y, width: size, height: size });
            }
          }}
          disabled={!imageElement}
        >
          Circle
        </button>
        <button
          type="button"
          className="secondary"
          onClick={resetCrop}
          disabled={!imageElement}
        >
          Reset Crop
        </button>
        <button
          type="button"
          className="secondary"
          onClick={centerSquareCrop}
          disabled={!imageElement}
        >
          Center Square
        </button>
      </div>
    </>
  );

  const resizeControls = (
    <>
      <h2>Resize</h2>
      <div className="field-row">
        <div className="field">
          <label>Output Width</label>
          <input
            type="number"
            min={1}
            value={resize.width}
            onChange={(event) => updateResize({ width: Number(event.target.value) })}
            disabled={!imageElement}
          />
        </div>
        <div className="field">
          <label>Output Height</label>
          <input
            type="number"
            min={1}
            value={resize.height}
            onChange={(event) => updateResize({ height: Number(event.target.value) })}
            disabled={!imageElement}
          />
        </div>
      </div>
      <div className="field">
        <label>
          <input
            type="checkbox"
            checked={resize.lockAspect}
            onChange={(event) => updateResize({ lockAspect: event.target.checked })}
            disabled={!imageElement || shape === "circle"}
          />{" "}
          Lock aspect ratio
        </label>
      </div>
      <div className="actions toolbar">
        <button type="button" className="secondary" onClick={applyEdits} disabled={!imageElement}>
          Apply Resize
        </button>
      </div>
    </>
  );

  const rotateControls = (
    <>
      <h2>Rotate</h2>
      <div className="actions toolbar">
        <button
          type="button"
          className="secondary"
          onClick={() => setRotation((prev) => prev - 90)}
          disabled={!imageElement}
        >
          Rotate Left
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() => setRotation((prev) => prev + 90)}
          disabled={!imageElement}
        >
          Rotate Right
        </button>
      </div>
    </>
  );

  return (
    <div className="app">
      <div className="shell">
        <div className="header">
          <h1>Upload File</h1>
          <span>Crop, rotate, resize, compress, and fetch by ID</span>
        </div>

        {!hasImage ? (
          <div className="panel">
            <h2>1. Load Image</h2>
            <div
              className={`dropzone ${isDragOver ? "drag-over" : ""}`}
              onDrop={handleDrop}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
            >
              <div className="dropzone-icon">📁</div>
              <div className="dropzone-text">
                Drag and drop a file here, or{" "}
                <label className="dropzone-link" htmlFor="file">
                  click to browse
                </label>
              </div>
              <div className="dropzone-subtext">
                Supported: jpg, jpeg, png, gif, bmp, webp · Max size: 5MB
              </div>
              <input id="file" type="file" accept="image/*" onChange={handleFileChange} />
            </div>
            <div className="field" style={{ marginTop: 14 }}>
              <label htmlFor="storagePath">Storage subfolder (optional)</label>
              <input
                id="storagePath"
                type="text"
                value={path}
                onChange={(event) => setPath(event.target.value)}
                placeholder="e.g. user-3/images"
              />
            </div>
            {showRetrieveBar && (
              <div className="panel" style={{ marginTop: 16 }}>
                <h2>Retrieve By ID</h2>
                <div className="field">
                  <label htmlFor="imageId">Image ID</label>
                  <input
                    id="imageId"
                    type="text"
                    value={fetchId}
                    onChange={(event) => setFetchId(event.target.value)}
                  />
                </div>
                <div className="actions toolbar">
                  <button type="button" className="secondary" onClick={handleFetch}>
                    Load Image
                  </button>
                </div>
                {fetchedImage && (
                  <div className="preview">
                    <img src={fetchedImage} alt="Fetched" />
                  </div>
                )}
              </div>
            )}
            <div className="panel" style={{ marginTop: 16 }}>
              <h2>Storage Preview</h2>
              {isLoadingStoredImages ? (
                <div className="status">Loading images from storage...</div>
              ) : storedImages.length === 0 ? (
                <div className="status">No images found in this folder.</div>
              ) : (
                <div className="thumbnail-grid">
                  {storedImages.map((image) => (
                    <div key={image.id} className="thumbnail-card">
                      <img src={image.srcUrl} alt={image.originalFileName || image.id} />
                      <div className="thumbnail-id">{image.originalFileName || image.id}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="panel">
            <div className="editor-header">
              <div>
                <h2>Edit Image</h2>
                <div className="status">{editSummary}</div>
              </div>
              <div className="actions toolbar">
                <button type="button" className="secondary" onClick={resetToLoad}>
                  Back To Load
                </button>
                <label className="button-like secondary">
                  Load New Image
                  <input id="file" type="file" accept="image/*" onChange={handleFileChange} />
                </label>
              </div>
            </div>

            <div className="actions toolbar">
              <button
                type="button"
                className={activeTool === "crop" ? "" : "secondary"}
                onClick={() => {
                  setActiveTool("crop");
                  requestAnimationFrame(drawPreviewCanvas);
                }}
                disabled={!imageElement}
              >
                Crop
              </button>
              <button
                type="button"
                className={activeTool === "resize" ? "" : "secondary"}
                onClick={() => {
                  setActiveTool("resize");
                  requestAnimationFrame(drawPreviewCanvas);
                }}
                disabled={!imageElement}
              >
                Resize
              </button>
              <button
                type="button"
                className={activeTool === "rotate" ? "" : "secondary"}
                onClick={() => {
                  setActiveTool("rotate");
                  requestAnimationFrame(drawPreviewCanvas);
                }}
                disabled={!imageElement}
              >
                Rotate
              </button>
              <button type="button" onClick={handleUpload} disabled={!canUpload}>
                Upload Edited Image
              </button>
            </div>

            {activeTool === "crop" && cropButtons}
            {activeTool === "resize" && resizeControls}
            {activeTool === "rotate" && rotateControls}

            {/* Compression is applied on upload (WebP quality), no UI in single-window mode */}

            <div className="status">{editSummary}</div>

            <div className="canvas-wrap">
              <div className="editor-stage">
                <div className="editor-frame">
                  {activeTool === "crop" ? (
                    editorInner
                  ) : (
                    <canvas ref={canvasRef} className="preview-canvas" />
                  )}
                </div>
              </div>
            </div>

            {status && <div className="status">{status}</div>}
            {uploadResult && (
              <div className="status">
                Saved as ID: <strong>{uploadResult.id}</strong>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

import { useState, useCallback, useRef } from 'react';
import Cropper from 'react-easy-crop';
import { getCroppedImg } from '../../lib/cropImage';
import { Modal } from '.';

interface ImageCropperProps {
  imageSrc: string;
  onCropComplete: (croppedImageBase64: string) => void;
  onCancel: () => void;
  aspectRatio?: number;
  title?: string;
}

// The titles callers have always passed, written the way the rest of the panel writes headings.
const HEADINGS: Record<string, string> = {
  "Crop Logo": "Crop logo",
  "Crop Background": "Crop background",
};

/** A dialog for choosing which part of a picture to keep. */
export function ImageCropper({ imageSrc, onCropComplete, onCancel, aspectRatio = 1, title = "Crop Logo" }: ImageCropperProps) {
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [currentAspect, setCurrentAspect] = useState<number>(aspectRatio);
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<any>(null);

  const handleCropComplete = useCallback((_croppedArea: any, croppedAreaPixels: any) => {
    setCroppedAreaPixels(croppedAreaPixels);
  }, []);

  const showCroppedImage = useCallback(async () => {
    try {
      const croppedImage = await getCroppedImg(imageSrc, croppedAreaPixels);
      if (croppedImage) {
        onCropComplete(croppedImage);
      }
    } catch (e) {
      console.error(e);
    }
  }, [imageSrc, croppedAreaPixels, onCropComplete]);

  // The dialog takes the keyboard focus again whenever its onClose changes, and callers pass a
  // new function on every render. One that never changes keeps the focus where the person put it.
  const latestCancel = useRef(onCancel);
  latestCancel.current = onCancel;
  const close = useCallback(() => latestCancel.current(), []);

  return (
    <Modal
      open
      onClose={close}
      title={HEADINGS[title] ?? title}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={close}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={showCroppedImage}>Use image</button>
        </>
      }
    >
      <div className="thumb relative h-72 w-full">
        <Cropper
          image={imageSrc}
          crop={crop}
          zoom={zoom}
          aspect={currentAspect}
          onCropChange={setCrop}
          onCropComplete={handleCropComplete}
          onZoomChange={setZoom}
        />
      </div>
      <p className="field-hint">Drag the picture to move it. The part inside the frame is kept.</p>

      {title === "Crop Background" && (
        <div className="mt-4">
          <span className="field-label" id="crop-shape-label">Shape</span>
          <div className="segmented" role="group" aria-labelledby="crop-shape-label">
            <button type="button" aria-pressed={currentAspect === 16 / 9} onClick={() => setCurrentAspect(16 / 9)}>
              Computer (16:9)
            </button>
            <button type="button" aria-pressed={currentAspect === 9 / 16} onClick={() => setCurrentAspect(9 / 16)}>
              Phone (9:16)
            </button>
          </div>
        </div>
      )}

      <div className="mt-4">
        <label className="field-label" htmlFor="crop-zoom">Zoom</label>
        <input
          id="crop-zoom"
          type="range"
          value={zoom}
          min={1}
          max={3}
          step={0.1}
          onChange={(e) => setZoom(Number(e.target.value))}
          className="w-full"
        />
      </div>
    </Modal>
  );
}

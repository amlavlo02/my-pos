import { useEffect, useRef, useState } from 'react';
import { Camera, Keyboard, X } from 'lucide-react';

interface BarcodeDetectorResult {
  rawValue: string;
}

interface BarcodeDetectorInstance {
  detect(source: HTMLVideoElement): Promise<BarcodeDetectorResult[]>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (opts?: { formats?: string[] }) => BarcodeDetectorInstance;
  }
}

interface CameraScannerModalProps {
  onDetected: (barcode: string) => void;
  onClose: () => void;
}

export function CameraScannerModal({ onDetected, onClose }: CameraScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [cameraStatus, setCameraStatus] = useState<'initializing' | 'active' | 'unavailable'>('initializing');
  const [statusMessage, setStatusMessage] = useState('Requesting device camera access...');
  const [manualCode, setManualCode] = useState('');

  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;
    let rafId = 0;

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraStatus('unavailable');
        setStatusMessage('Camera API is unavailable in this browser. Use manual entry or a USB scanner.');
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraStatus('active');

        if (!window.BarcodeDetector) {
          setStatusMessage('Camera preview active. Native BarcodeDetector not supported in this browser—type or paste barcode below.');
          return;
        }

        setStatusMessage('Point camera at a product barcode (EAN-13, Code 128, UPC, QR).');
        const detector = new window.BarcodeDetector({
          formats: ['ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e', 'qr_code'],
        });

        let lastScan = 0;
        const scanLoop = async () => {
          if (!active || !videoRef.current) return;
          const now = Date.now();
          if (now - lastScan > 250 && videoRef.current.readyState >= 2) {
            lastScan = now;
            try {
              const results = await detector.detect(videoRef.current);
              if (results.length > 0 && results[0].rawValue) {
                onDetected(results[0].rawValue.trim());
                onClose();
                return;
              }
            } catch {
              // Ignore single-frame detection errors
            }
          }
          rafId = requestAnimationFrame(() => {
            void scanLoop();
          });
        };
        rafId = requestAnimationFrame(() => {
          void scanLoop();
        });
      } catch (err) {
        if (!active) return;
        setCameraStatus('unavailable');
        setStatusMessage(
          err instanceof Error
            ? `Camera unavailable (${err.message}). Enter barcode manually or use your USB scanner.`
            : 'Camera unavailable. Enter barcode manually or use your USB scanner.',
        );
      }
    }

    void startCamera();

    return () => {
      active = false;
      if (rafId) cancelAnimationFrame(rafId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [onDetected, onClose]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    onDetected(manualCode.trim());
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <Camera className="w-4 h-4 text-emerald-700" />
            <h3 className="text-base font-semibold text-slate-900">Camera Barcode Scanner</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close camera scanner"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="relative bg-slate-950 rounded-lg overflow-hidden aspect-video flex items-center justify-center">
            <video
              ref={videoRef}
              muted
              playsInline
              className={`w-full h-full object-cover ${cameraStatus === 'active' ? 'block' : 'hidden'}`}
            />
            {cameraStatus === 'active' && (
              <div className="pointer-events-none absolute inset-6 border-2 border-emerald-400/70 rounded-lg" />
            )}
            {cameraStatus !== 'active' && (
              <div className="text-center px-6 space-y-2">
                <Camera className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-xs text-slate-300">
                  {cameraStatus === 'initializing'
                    ? 'Initializing device camera...'
                    : 'Camera preview offline — manual barcode lookup active'}
                </p>
              </div>
            )}
          </div>

          <p className="text-xs text-slate-600">{statusMessage}</p>

          <form onSubmit={handleManualSubmit} className="pt-2 border-t border-slate-200 space-y-2">
            <label htmlFor="manual-camera-barcode" className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
              <Keyboard className="w-3.5 h-3.5 text-slate-500" />
              Direct Barcode Input / Test Lookup
            </label>
            <div className="flex gap-2">
              <input
                id="manual-camera-barcode"
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="e.g. 8941100100011 or PRD-1001"
                className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 font-mono-num"
              />
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 whitespace-nowrap shrink-0"
              >
                Add Item
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

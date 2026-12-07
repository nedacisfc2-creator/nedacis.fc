import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { Camera, CameraOff, CheckCircle2, Keyboard, Upload } from 'lucide-react';

interface QrDisplayProps {
  value: string;
  size?: number;
}

export const QrDisplay: React.FC<QrDisplayProps> = ({ value, size = 200 }) => {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      width: size,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className="rounded-xl bg-slate-100 animate-pulse flex items-center justify-center text-xs text-slate-400"
      >
        Memuat QR...
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      alt="Kode QR Absensi"
      width={size}
      height={size}
      className="rounded-lg border border-slate-200"
    />
  );
};

interface QrCameraScannerProps {
  onScan: (decodedText: string) => void;
  placeholder?: string;
  submitLabel?: string;
  tall?: boolean;
}

export const QrCameraScanner: React.FC<QrCameraScannerProps> = ({
  onScan,
  placeholder = 'Masukkan kode sesi (mis. NDC-XXXXXX) atau NISN',
  submitLabel = 'Kirim Kode',
  tall = false,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastScannedRef = useRef<string>('');

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [scanSuccess, setScanSuccess] = useState<string | null>(null);

  const stopCamera = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const handleDetected = (text: string) => {
    if (!text || text === lastScannedRef.current) return;
    lastScannedRef.current = text;
    setScanSuccess('Barcode berhasil dipindai!');
    onScan(text);
    setTimeout(() => {
      lastScannedRef.current = '';
      setScanSuccess(null);
    }, 2200);
  };

  const startCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Browser atau perangkat tidak mendukung akses kamera langsung. Gunakan unggah gambar QR atau input kode manual.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);

      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
          const tick = () => {
            const video = videoRef.current;
            const canvas = canvasRef.current;
            if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const code = jsQR(imgData.data, imgData.width, imgData.height);
                if (code?.data) {
                  handleDetected(code.data);
                }
              }
            }
            if (streamRef.current) {
              rafRef.current = requestAnimationFrame(tick);
            }
          };
          rafRef.current = requestAnimationFrame(tick);
        }
      }, 100);
    } catch {
      setCameraError('Izin kamera ditolak atau kamera sedang digunakan aplikasi lain. Gunakan unggah gambar QR atau input kode.');
      stopCamera();
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imgData.data, imgData.width, imgData.height);
        if (code?.data) {
          handleDetected(code.data);
        } else {
          setCameraError('QR Code tidak terbaca pada gambar tersebut. Pastikan gambar jelas.');
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {!cameraActive ? (
          <button
            type="button"
            onClick={startCamera}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold flex items-center gap-2 transition-colors"
          >
            <Camera className="w-4 h-4" />
            <span>Buka Kamera Scan Barcode</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={stopCamera}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-sm font-semibold flex items-center gap-2 transition-colors"
          >
            <CameraOff className="w-4 h-4" />
            <span>Matikan Kamera</span>
          </button>
        )}

        <label className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium flex items-center gap-2 cursor-pointer transition-colors">
          <Upload className="w-4 h-4" />
          <span>Scan dari Gambar</span>
          <input type="file" accept="image/*" onChange={handleImageUpload} className="hidden" />
        </label>
      </div>

      {cameraError && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
          {cameraError}
        </div>
      )}

      {scanSuccess && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{scanSuccess}</span>
        </div>
      )}

      {cameraActive && (
        <div
          className={`relative rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 w-full flex items-center justify-center ${
            tall ? 'h-[430px] sm:h-[500px]' : 'h-[340px] sm:h-[380px]'
          }`}
        >
          <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
          <canvas ref={canvasRef} className="hidden" />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div
              className={`${
                tall ? 'w-60 h-60 sm:w-64 sm:h-64' : 'w-52 h-52'
              } border-2 border-emerald-400 rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.4)]`}
            />
          </div>
          <div className="pointer-events-none absolute bottom-3 left-3 right-3 text-center">
            <span className="inline-block px-3 py-1 rounded-lg bg-slate-950/75 text-white text-[11px] font-medium">
              Arahkan QR Code ke dalam kotak hijau
            </span>
          </div>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (manualCode.trim()) {
            onScan(manualCode.trim());
            setManualCode('');
          }
        }}
        className="flex flex-col sm:flex-row gap-2"
      >
        <div className="relative flex-1">
          <Keyboard className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder={placeholder}
            className="w-full min-h-[44px] pl-10 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>
        <button
          type="submit"
          className="min-h-[44px] px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold whitespace-nowrap shrink-0 transition-colors"
        >
          {submitLabel}
        </button>
      </form>
    </div>
  );
};

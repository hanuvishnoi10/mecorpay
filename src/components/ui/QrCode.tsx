import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export const QrCode: React.FC<{ value: string; size?: number }> = ({ value, size = 180 }) => {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    if (!value) {
      setDataUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 1,
      color: {
        dark: '#003366',
        light: '#FFFFFF',
      },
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
        className="flex items-center justify-center rounded-xl bg-gray-50 border border-dashed border-gray-200 text-xs text-gray-400 text-center p-4"
        style={{ width: size, height: size }}
      >
        No address configured
      </div>
    );
  }

  return (
    <div className="p-2.5 bg-white rounded-md border border-[#D9DFE6] shadow-none inline-flex">
      <img src={dataUrl} alt="USDT Deposit QR Code" width={size} height={size} className="rounded-lg block" />
    </div>
  );
};

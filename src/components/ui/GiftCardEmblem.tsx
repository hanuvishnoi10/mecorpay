import React from 'react';

/** Crisp authentic Indian gift-card brand badges (used when admin has not uploaded a custom logo). */
export const GiftCardEmblem: React.FC<{
  name: string;
  brandColor: string;
  brandAccent: string;
  logoUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
}> = ({ name, brandColor, brandAccent, logoUrl, size = 'md' }) => {
  const dim =
    size === 'sm'
      ? 'w-11 h-11 rounded-xl'
      : size === 'lg'
        ? 'w-16 h-16 rounded-2xl'
        : 'w-13 h-13 rounded-2xl';

  if (logoUrl) {
    return (
      <div className={`${dim} bg-white border border-[#D9DFE6] overflow-hidden flex items-center justify-center shrink-0 p-1`}>
        <img src={logoUrl} alt={name} className="w-full h-full object-contain rounded-lg" />
      </div>
    );
  }

  const key = name.toLowerCase();

  if (key.includes('zepto')) {
    return (
      <div className={`${dim} bg-[#3C006B] flex items-center justify-center shrink-0 shadow-none`}>
        <span className="text-[13px] font-extrabold italic tracking-tight text-white">zepto</span>
      </div>
    );
  }

  if (key.includes('blinkit')) {
    return (
      <div className={`${dim} bg-[#F8CB46] flex items-center justify-center shrink-0 shadow-none`}>
        <span className="text-[12px] font-black tracking-tight text-[#111827]">
          blink<span className="text-[#0C831F]">it</span>
        </span>
      </div>
    );
  }

  if (key.includes('instamart')) {
    return (
      <div className={`${dim} bg-[#FF5200] flex flex-col items-center justify-center shrink-0 shadow-none leading-none`}>
        <span className="text-[8px] font-semibold text-white/85 uppercase tracking-wider">swiggy</span>
        <span className="text-[10px] font-black text-white mt-0.5">insta</span>
      </div>
    );
  }

  if (key.includes('flipkart')) {
    return (
      <div className={`${dim} bg-[#2874F0] flex flex-col items-center justify-center shrink-0 shadow-none leading-none`}>
        <span className="text-[15px] font-black italic text-[#FFE500]">F</span>
        <span className="text-[7px] font-bold text-white uppercase tracking-wider">mins</span>
      </div>
    );
  }

  if (key.includes('google play')) {
    return (
      <div className={`${dim} bg-[#111827] flex items-center justify-center shrink-0 shadow-none`}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M4 3.2v17.6c0 .5.5.8.9.5L19.5 12.6a.7.7 0 0 0 0-1.2L4.9 2.7a.6.6 0 0 0-.9.5Z" fill="#00D2FF" />
          <path d="M4 3.2 14.5 12 4 20.8V3.2Z" fill="#00F076" />
          <path d="M14.5 12 4 20.8l11.2-6.5-2.7-2.3Z" fill="#FF3A44" />
          <path d="M14.5 12 4 3.2l11.2 6.5-2.7 2.3Z" fill="#FFC900" />
        </svg>
      </div>
    );
  }

  if (key.includes('zomato')) {
    return (
      <div className={`${dim} bg-[#E23744] flex items-center justify-center shrink-0 shadow-none`}>
        <span className="text-[11px] font-black italic tracking-tight text-white">zomato</span>
      </div>
    );
  }

  if (key.includes('swiggy')) {
    return (
      <div className={`${dim} bg-[#FC8019] flex items-center justify-center shrink-0 shadow-none`}>
        <span className="text-[11px] font-black tracking-tight text-white">Swiggy</span>
      </div>
    );
  }

  if (key.includes('amazon')) {
    return (
      <div className={`${dim} bg-[#131921] flex flex-col items-center justify-center shrink-0 shadow-none`}>
        <span className="text-[10px] font-extrabold text-white tracking-tight leading-none">amazon</span>
        <svg width="28" height="8" viewBox="0 0 36 10" fill="none" className="mt-0.5" aria-hidden="true">
          <path d="M2 3c8 6 22 6 30 0" stroke="#FF9900" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M28 2.2l4.5.5-1.5 4.2" stroke="#FF9900" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    );
  }

  if (key.includes('jiffy')) {
    return (
      <div className={`${dim} bg-[#0E7490] flex items-center justify-center shrink-0 shadow-none`}>
        <span className="text-[12px] font-black tracking-tight text-white">Jiffy</span>
      </div>
    );
  }

  if (key.includes('bistro')) {
    return (
      <div className={`${dim} bg-[#B45309] flex items-center justify-center shrink-0 shadow-none`}>
        <span className="text-[11px] font-black tracking-tight text-white">Bistro</span>
      </div>
    );
  }

  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div
      className={`${dim} flex items-center justify-center font-extrabold text-sm tracking-tight shadow-none shrink-0 text-white`}
      style={{ background: `linear-gradient(135deg, ${brandColor}, ${brandAccent})` }}
    >
      {initials}
    </div>
  );
};

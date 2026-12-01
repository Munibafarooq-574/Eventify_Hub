'use client';

import Image from 'next/image';
import { useState } from 'react';

function imageUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

function PortfolioPhoto({ url, number }: { url: string | null; number: number }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) {
    return <p className="flex aspect-[4/3] items-center justify-center bg-slate-50 p-3 text-center text-sm text-slate-600">Photo {number} unavailable</p>;
  }

  return (
    <a href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
      className="relative block aspect-[4/3] bg-slate-50 focus-visible:outline-2 focus-visible:outline-indigo-600"
      aria-label={`Open portfolio photo ${number}`}>
      <Image src={url} alt={`Vendor portfolio photo ${number}`} fill unoptimized
        sizes="(min-width: 1280px) 25vw, (min-width: 768px) 33vw, 50vw"
        referrerPolicy="no-referrer" className="object-contain" onError={() => setFailed(true)} />
    </a>
  );
}

export default function VendorPortfolio({ images }: { images: string[] }) {
  return (
    <section aria-labelledby="vendor-portfolio" className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
        <h2 id="vendor-portfolio" className="text-lg font-bold">Portfolio images</h2>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">{images.length}</span>
      </header>
      {images.length ? (
        <ul className="grid grid-cols-2 gap-3 p-5 md:grid-cols-3 xl:grid-cols-4">
          {images.map((image, index) => (
            <li key={`${index}-${image}`} className="overflow-hidden rounded-lg border border-slate-200">
              <PortfolioPhoto url={imageUrl(image)} number={index + 1} />
            </li>
          ))}
        </ul>
      ) : <p className="p-5 text-sm text-slate-600">No portfolio images uploaded.</p>}
    </section>
  );
}
